import { env } from "@handeck/env/server";
import { Effect } from "effect";
import { v4 } from "uuid";

import { Database } from "../../services/database";
import {
  DeckStorage,
  getSentenceAudioObjectKey,
  getWordAudioObjectKey,
} from "../../services/deck-storage";
import { InvariantViolation, NotFoundError, ProviderError } from "../../services/errors";
import { Pinyin } from "../../services/pinyin";
import { SentenceGenerator } from "../../services/sentence-generator";
import { SpeechSynthesizer } from "../../services/speech-synthesizer";
import { debitKuais } from "../billing/billing-use-cases";
import { WordRepo } from "../words/word-repo";
import { getWord } from "../words/word-use-cases";
import { getDeckGenerationCost, SENTENCE_BATCH_SIZE } from "./deck-generation-cost";
import { DeckGenerationRepo } from "./deck-generation-repo";
import { writeDeckPackage } from "./deck-package";

const invariantViolation = (message: string) => Effect.die(new InvariantViolation({ message }));

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Unknown deck generation error";

export const getDeckStatus = Effect.fn("getDeckStatus")(function* (deckId: string) {
  const generation = yield* DeckGenerationRepo;
  const status = yield* generation.findStatus(deckId);

  if (!status) return yield* new NotFoundError({ resource: "Deck", id: deckId });
  return status;
});

export const getDeckGenerationProgress = Effect.fn("getDeckGenerationProgress")(function* (
  deckId: string,
) {
  const generation = yield* DeckGenerationRepo;
  const job = yield* generation.findJob(deckId);

  if (!job) return yield* new NotFoundError({ resource: "Deck generation job", id: deckId });
  return job;
});

export const markDeckGenerationStarted = Effect.fn("markDeckGenerationStarted")(function* (
  deckId: string,
) {
  const generation = yield* DeckGenerationRepo;
  yield* generation.markStarted(deckId, new Date());
});

export const markDeckGenerationFailed = Effect.fn("markDeckGenerationFailed")(function* (
  deckId: string,
  error: unknown,
) {
  const generation = yield* DeckGenerationRepo;
  yield* generation.markFailed(deckId, errorMessage(error), new Date());
});

/** Finds the first stage with work left and decides what to do with its current window. */
export const getNextDeckGenerationAction = Effect.fn("getNextDeckGenerationAction")(function* (
  deckId: string,
) {
  const generation = yield* DeckGenerationRepo;

  const status = yield* getDeckStatus(deckId);
  if (status === "completed" || status === "failed") return { type: "noop" as const };

  const job = yield* getDeckGenerationProgress(deckId);
  if (yield* generation.hasFailedItems(deckId)) return { type: "fail" as const };

  const stages = [
    {
      type: "dispatch-sentence-window" as const,
      completed: job.sentenceBatchCompleted,
      total: job.sentenceBatchTotal,
      windowSize: env.DECK_SENTENCE_BATCH_WINDOW_SIZE,
      getSettlement: generation.getSentenceBatchSettlement,
    },
    {
      type: "dispatch-sentence-audio-window" as const,
      completed: job.sentenceAudioCompleted,
      total: job.sentenceAudioTotal,
      windowSize: env.DECK_SENTENCE_AUDIO_WINDOW_SIZE,
      getSettlement: generation.getSentenceAudioSettlement,
    },
    {
      type: "dispatch-word-audio-window" as const,
      completed: job.wordAudioCompleted,
      total: job.wordAudioTotal,
      windowSize: env.DECK_WORD_AUDIO_WINDOW_SIZE,
      getSettlement: generation.getWordAudioSettlement,
    },
  ];
  const stage = stages.find(({ completed, total }) => completed < total);
  if (!stage) return { type: "finalize" as const };

  const windowStart = Math.floor(stage.completed / stage.windowSize) * stage.windowSize;
  const windowEnd = Math.min(windowStart + stage.windowSize, stage.total);
  const settlement = yield* stage.getSettlement({ deckId, start: windowStart, end: windowEnd });

  if (settlement.failed) return { type: "fail" as const };
  if (settlement.completedCount > 0 && !settlement.settled) return { type: "wait" as const };

  return { type: stage.type, windowStart, windowEnd };
});

type DeckWindow = { deckId: string; windowStart: number; windowEnd: number };

const toRepoWindow = ({ deckId, windowStart, windowEnd }: DeckWindow) => ({
  deckId,
  start: windowStart,
  end: windowEnd,
});

export const listSentenceBatches = Effect.fn("listSentenceBatches")(function* (window: DeckWindow) {
  const generation = yield* DeckGenerationRepo;
  return yield* generation.listSentenceBatches(toRepoWindow(window));
});

export const listSentenceAudios = Effect.fn("listSentenceAudios")(function* (window: DeckWindow) {
  const generation = yield* DeckGenerationRepo;
  return yield* generation.listSentenceAudios(toRepoWindow(window));
});

export const listWordAudios = Effect.fn("listWordAudios")(function* (window: DeckWindow) {
  const generation = yield* DeckGenerationRepo;
  return yield* generation.listWordAudios(toRepoWindow(window));
});

const generateSentenceBatchItems = Effect.fn("generateSentenceBatchItems")(function* (batch: {
  deckId: string;
  batchIndex: number;
}) {
  const generation = yield* DeckGenerationRepo;

  const status = yield* generation.findSentenceBatchStatus(batch);
  if (!status) return yield* invariantViolation("Sentence batch not found");
  if (status === "completed") return;

  // This is not polyphonic aware.
  const notes = yield* generation.listSentenceBatchNotes({
    ...batch,
    batchSize: SENTENCE_BATCH_SIZE,
  });
  if (notes.length === 0) return yield* invariantViolation("Sentence batch is empty");

  const generator = yield* SentenceGenerator;
  const generatedSentences = yield* generator.generate([
    ...new Set(notes.map((note) => note.simplifiedHanzi)),
  ]);

  // What if there are polyphonic characters? Shouldn't we use id?
  const drafts = yield* Effect.forEach(notes, ({ noteId, simplifiedHanzi }) => {
    const generated = generatedSentences.get(simplifiedHanzi);

    return generated
      ? Effect.succeed({ noteId, ...generated })
      : Effect.fail(
          new ProviderError({
            provider: "openrouter",
            operation: "generate",
            message: `No sentence generated for ${simplifiedHanzi}`,
          }),
        );
  });
  const pinyin = yield* Pinyin;
  const diacriticPinyin = yield* pinyin.annotate(drafts.map((draft) => draft.sentence));
  const sentences = drafts.map((draft, index) => ({
    id: v4(),
    noteId: draft.noteId,
    noteLinkId: v4(),
    simplifiedHanzi: draft.sentence,
    diacriticPinyin: diacriticPinyin[index]!,
    translation: draft.translation,
  }));

  const { withTransaction } = yield* Database;
  yield* withTransaction(
    Effect.gen(function* () {
      /**
       * We checked this above and check it again inside the transaction to avoid race conditions.
       * I am not sure if Inngest will allow this function to run multiple times.
       *
       * If it is the case that we have to protect against race conditions,
       * we can implement a claim system with a database table as a better solution.
       */
      const latestStatus = yield* generation.findSentenceBatchStatus(batch);
      if (latestStatus === "completed") return;

      const now = new Date();
      const noteIdsWithSentence = yield* generation.listNoteIdsWithSentence(
        notes.map((note) => note.noteId),
      );
      const newSentences = sentences.filter(({ noteId }) => !noteIdsWithSentence.has(noteId));

      if (newSentences.length > 0) {
        yield* generation.createSentences(batch.deckId, newSentences, now);
      }
      yield* generation.completeSentenceBatch(batch, newSentences.length, now);
    }),
  );
});

const ensureSentenceAudioExists = Effect.fn("ensureSentenceAudioExists")(function* (audio: {
  deckId: string;
  sentenceId: string;
}) {
  const generation = yield* DeckGenerationRepo;

  const status = yield* generation.findSentenceAudioStatus(audio);
  if (!status) return yield* invariantViolation("Sentence audio job not found");
  if (status === "completed") return;

  const sentence = yield* generation.findSentence(audio.sentenceId);
  if (!sentence) return yield* new NotFoundError({ resource: "Sentence", id: audio.sentenceId });

  if (sentence.audioUrl) return yield* generation.completeSentenceAudio(audio, new Date());

  const speech = yield* SpeechSynthesizer;
  const storage = yield* DeckStorage;
  const objectKey = getSentenceAudioObjectKey(sentence.id);
  yield* storage.uploadAudio(objectKey, yield* speech.speakSentence(sentence.simplifiedHanzi));

  const { withTransaction } = yield* Database;
  yield* withTransaction(
    Effect.gen(function* () {
      const now = new Date();
      yield* generation.setSentenceAudio(sentence.id, objectKey, now);
      yield* generation.completeSentenceAudio(audio, now);
    }),
  );
});

/**
 * Gemini + S3 run before the DB transaction inside one Inngest step.
 * On retry after a successful upload, the whole step re-runs (extra Gemini cost).
 *
 * If retries or transaction errors become frequent, split generate/upload and persist into separate step.run calls
 * so the expensive work is memoized and only the DB step retries (+1 execution per word on success).
 *
 * We are not expecting this to happen often, so we keep one step for now.
 * It is cheaper on the happy path because Inngest bills by step/execution.
 */
const ensureWordAudioExists = Effect.fn("ensureWordAudioExists")(function* (audio: {
  deckId: string;
  wordId: string;
}) {
  const generation = yield* DeckGenerationRepo;

  const status = yield* generation.findWordAudioStatus(audio);
  if (!status) return yield* invariantViolation("Word audio job not found");
  if (status === "completed") return;

  const word = yield* getWord(audio.wordId);
  if (word.audioUrl) return yield* generation.completeWordAudio(audio, new Date());

  const speech = yield* SpeechSynthesizer;
  const storage = yield* DeckStorage;
  const objectKey = getWordAudioObjectKey(word.id);
  yield* storage.uploadAudio(
    objectKey,
    yield* speech.speakWord({ hanzi: word.simplifiedHanzi, numberedPinyin: word.numberedPinyin }),
  );

  const { withTransaction } = yield* Database;
  const words = yield* WordRepo;
  yield* withTransaction(
    Effect.gen(function* () {
      const now = new Date();
      yield* words.setAudio(word.id, objectKey, now);
      yield* generation.completeWordAudio(audio, now);
    }),
  );
});

export const processSentenceBatch = Effect.fn("processSentenceBatch")(function* (
  batch: DeckWindow & { batchIndex: number },
) {
  yield* generateSentenceBatchItems(batch);

  const generation = yield* DeckGenerationRepo;
  const progress = yield* getDeckGenerationProgress(batch.deckId);
  const settlement = yield* generation.getSentenceBatchSettlement(toRepoWindow(batch));
  return { progress, settlement };
});

export const processSentenceAudio = Effect.fn("processSentenceAudio")(function* (
  audio: DeckWindow & { sentenceId: string },
) {
  yield* ensureSentenceAudioExists(audio);

  const generation = yield* DeckGenerationRepo;
  const progress = yield* getDeckGenerationProgress(audio.deckId);
  const settlement = yield* generation.getSentenceAudioSettlement(toRepoWindow(audio));
  return { progress, settlement };
});

export const processWordAudio = Effect.fn("processWordAudio")(function* (
  audio: DeckWindow & { wordId: string },
) {
  yield* ensureWordAudioExists(audio);

  const generation = yield* DeckGenerationRepo;
  const progress = yield* getDeckGenerationProgress(audio.deckId);
  const settlement = yield* generation.getWordAudioSettlement(toRepoWindow(audio));
  return { progress, settlement };
});

export const markSentenceBatchFailed = Effect.fn("markSentenceBatchFailed")(function* (
  batch: { deckId: string; batchIndex: number },
  error: unknown,
) {
  const generation = yield* DeckGenerationRepo;
  yield* generation.failSentenceBatch(batch, errorMessage(error), new Date());
});

export const markSentenceAudioFailed = Effect.fn("markSentenceAudioFailed")(function* (
  audio: { deckId: string; sentenceId: string },
  error: unknown,
) {
  const generation = yield* DeckGenerationRepo;
  yield* generation.failSentenceAudio(audio, errorMessage(error), new Date());
});

export const markWordAudioFailed = Effect.fn("markWordAudioFailed")(function* (
  audio: { deckId: string; wordId: string },
  error: unknown,
) {
  const generation = yield* DeckGenerationRepo;
  yield* generation.failWordAudio(audio, errorMessage(error), new Date());
});

const getGeneratedDeck = Effect.fnUntraced(function* (deckId: string) {
  const generation = yield* DeckGenerationRepo;
  const deck = yield* generation.findDeck(deckId);

  if (!deck) return yield* new NotFoundError({ resource: "Deck", id: deckId });
  if (!deck.generationJob) {
    return yield* new NotFoundError({ resource: "Deck generation job", id: deckId });
  }
  return { ...deck, generationJob: deck.generationJob };
});

const getPackageNotes = Effect.fnUntraced(function* (deckId: string) {
  const generation = yield* DeckGenerationRepo;
  const rows = yield* generation.listPackageNotes(deckId);

  if (rows.length !== (yield* generation.countNotes(deckId))) {
    return yield* invariantViolation("Deck has incomplete sentence generation");
  }

  return yield* Effect.forEach(rows, ({ wordAudioUrl, sentenceAudioUrl, ...note }) => {
    if (wordAudioUrl == null) {
      return invariantViolation("Deck has incomplete word audio generation");
    }
    if (sentenceAudioUrl == null) {
      return invariantViolation("Deck has incomplete sentence audio generation");
    }
    return Effect.succeed({ ...note, wordAudioUrl, sentenceAudioUrl });
  });
});

/** Uploads the package and returns what the deck costs. */
export const packageDeck = Effect.fn("packageDeck")(function* (deckId: string) {
  const deck = yield* getGeneratedDeck(deckId);
  const notes = yield* getPackageNotes(deckId);

  yield* writeDeckPackage({
    deckId,
    userId: deck.userId,
    templateName: deck.template.name,
    notes,
  });

  return getDeckGenerationCost({
    sentenceCount: notes.length,
    sentenceAudioCount: deck.generationJob.sentenceAudioCompleted,
    wordAudioCount: deck.generationJob.wordAudioCompleted,
  });
});

// Since we only assert enough Kuais before starting the generation,
// we may encounter a race condition where another generation
// debited before and now the user does not have enough Kuais.
// I can't be bothered to deal with that right now 😪
export const debitDeckGeneration = Effect.fn("debitDeckGeneration")(function* (
  deckId: string,
  cost: ReturnType<typeof getDeckGenerationCost>,
) {
  const deck = yield* getGeneratedDeck(deckId);

  yield* debitKuais({
    amount: cost.total,
    idempotencyKey: `deck:${deckId}:generation`,
    reason: `Deck generation (${cost.wordAudioCount} word audios, ${cost.sentenceCount} sentences, ${cost.sentenceAudioCount} sentence audios)`,
    user: deck.user,
  });
});

export const markDeckGenerationCompleted = Effect.fn("markDeckGenerationCompleted")(function* (
  deckId: string,
) {
  const generation = yield* DeckGenerationRepo;
  yield* generation.markCompleted(deckId, new Date());
});
