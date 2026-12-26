import { Effect } from "effect";
import { v4 } from "uuid";

import { DeckEvents } from "../../services/deck-events";
import { ValidationError } from "../../services/errors";
import { assertEnoughKuais } from "../billing/billing-use-cases";
import { TemplateRepo } from "../templates/template-repo";
import { getOwnedTemplate } from "../templates/template-use-cases";
import { getDeckGenerationCost, SENTENCE_BATCH_SIZE } from "./deck-generation-cost";
import { DeckGenerationRepo } from "./deck-generation-repo";

export const requestDeckGeneration = Effect.fn("requestDeckGeneration")(function* (input: {
  deckId: string;
  templateId: string;
  user: { id: string; email: string; name: string };
}) {
  const { deckId, templateId, user } = input;
  yield* getOwnedTemplate({ templateId, userId: user.id });

  const templates = yield* TemplateRepo;
  const words = yield* templates.listWords(templateId);
  if (words.length === 0) {
    return yield* new ValidationError({
      field: "templateId",
      message: "Add words before generating a deck",
    });
  }

  const wordIdsWithoutAudio = words.filter((word) => word.audioUrl == null).map((word) => word.id);
  const cost = getDeckGenerationCost({
    sentenceCount: words.length,
    sentenceAudioCount: words.length,
    wordAudioCount: wordIdsWithoutAudio.length,
  });
  yield* assertEnoughKuais({ amount: cost.total, user });

  const generation = yield* DeckGenerationRepo;
  yield* generation.create({
    deckId,
    userId: user.id,
    templateId,
    notes: words.map((word) => ({ id: v4(), wordId: word.id })),
    sentenceBatchTotal: Math.ceil(words.length / SENTENCE_BATCH_SIZE),
    wordIdsWithoutAudio,
    now: new Date(),
  });

  const events = yield* DeckEvents;
  yield* events
    .requestGeneration({ deckId, templateId, userId: user.id })
    .pipe(Effect.onError(() => Effect.orDie(generation.delete(deckId))));
});
