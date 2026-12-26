import {
  deckGenerationJobsTable,
  deckGenerationSentenceAudiosTable,
  deckGenerationSentenceBatchesTable,
  deckGenerationWordAudiosTable,
  decksTable,
  notesTable,
  sentenceNotesTable,
  sentencesTable,
  wordsTable,
} from "@handeck/db/schema";
import { and, asc, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { Effect, Context, Layer } from "effect";

import { Database } from "../../services/database";

type DeckWindow = { deckId: string; start: number; end: number };
type SentenceBatchKey = { deckId: string; batchIndex: number };
type SentenceAudioKey = { deckId: string; sentenceId: string };
type WordAudioKey = { deckId: string; wordId: string };
type WindowCounts = { total: number; completedCount: number; failedCount: number };

const settlement = (rows: WindowCounts[]) => {
  const { total, completedCount, failedCount } = rows[0] ?? {
    total: 0,
    completedCount: 0,
    failedCount: 0,
  };
  const failed = failedCount > 0;

  return {
    completedCount,
    failedCount,
    total,
    failed,
    settled: total === 0 || failed || completedCount === total,
  };
};

const make = Effect.gen(function* () {
  const { query, withTransaction } = yield* Database;

  const updateJob = (
    deckId: string,
    values: Partial<{
      [Column in keyof typeof deckGenerationJobsTable.$inferSelect]:
        | (typeof deckGenerationJobsTable.$inferSelect)[Column]
        | ReturnType<typeof sql>;
    }>,
  ) =>
    query("DeckGenerationRepo.updateJob", (db) =>
      db
        .update(deckGenerationJobsTable)
        .set(values)
        .where(eq(deckGenerationJobsTable.deckId, deckId)),
    );

  return {
    findStatus: (deckId: string) =>
      query("DeckGenerationRepo.findStatus", (db) =>
        db.query.decksTable.findFirst({
          where: eq(decksTable.id, deckId),
          columns: { status: true },
        }),
      ).pipe(Effect.map((deck) => deck?.status)),

    findDeck: (deckId: string) =>
      query("DeckGenerationRepo.findDeck", (db) =>
        db.query.decksTable.findFirst({
          where: eq(decksTable.id, deckId),
          with: { template: true, user: true, generationJob: true },
        }),
      ),

    findJob: (deckId: string) =>
      query("DeckGenerationRepo.findJob", (db) =>
        db.query.deckGenerationJobsTable.findFirst({
          where: eq(deckGenerationJobsTable.deckId, deckId),
        }),
      ),

    hasFailedItems: (deckId: string) =>
      Effect.all(
        [
          query("DeckGenerationRepo.countFailedSentenceBatches", (db) =>
            db.$count(
              deckGenerationSentenceBatchesTable,
              and(
                eq(deckGenerationSentenceBatchesTable.deckId, deckId),
                eq(deckGenerationSentenceBatchesTable.status, "failed"),
              ),
            ),
          ),
          query("DeckGenerationRepo.countFailedSentenceAudios", (db) =>
            db.$count(
              deckGenerationSentenceAudiosTable,
              and(
                eq(deckGenerationSentenceAudiosTable.deckId, deckId),
                eq(deckGenerationSentenceAudiosTable.status, "failed"),
              ),
            ),
          ),
          query("DeckGenerationRepo.countFailedWordAudios", (db) =>
            db.$count(
              deckGenerationWordAudiosTable,
              and(
                eq(deckGenerationWordAudiosTable.deckId, deckId),
                eq(deckGenerationWordAudiosTable.status, "failed"),
              ),
            ),
          ),
        ],
        { concurrency: "unbounded" },
      ).pipe(Effect.map((counts) => counts.some((count) => count > 0))),

    create: (input: {
      deckId: string;
      userId: string;
      templateId: string;
      notes: { id: string; wordId: string }[];
      sentenceBatchTotal: number;
      wordIdsWithoutAudio: string[];
      now: Date;
    }) =>
      withTransaction(
        query("DeckGenerationRepo.create", async (db) => {
          const { deckId, now } = input;

          await db.insert(decksTable).values({
            id: deckId,
            userId: input.userId,
            templateId: input.templateId,
            status: "queued",
            createdAt: now,
          });
          await db
            .insert(notesTable)
            .values(input.notes.map((note) => ({ ...note, deckId, createdAt: now })));
          await db.insert(deckGenerationJobsTable).values({
            deckId,
            status: "queued",
            sentenceBatchTotal: input.sentenceBatchTotal,
            wordAudioTotal: input.wordIdsWithoutAudio.length,
            createdAt: now,
          });
          await db.insert(deckGenerationSentenceBatchesTable).values(
            Array.from({ length: input.sentenceBatchTotal }, (_, batchIndex) => ({
              deckId,
              batchIndex,
              createdAt: now,
            })),
          );
          if (input.wordIdsWithoutAudio.length > 0) {
            await db
              .insert(deckGenerationWordAudiosTable)
              .values(
                input.wordIdsWithoutAudio.map((wordId) => ({ deckId, wordId, createdAt: now })),
              );
          }
        }),
      ),

    /** Removes a deck whose generation never started. */
    delete: (deckId: string) =>
      withTransaction(
        query("DeckGenerationRepo.delete", async (db) => {
          await db
            .delete(deckGenerationSentenceBatchesTable)
            .where(eq(deckGenerationSentenceBatchesTable.deckId, deckId));
          await db
            .delete(deckGenerationSentenceAudiosTable)
            .where(eq(deckGenerationSentenceAudiosTable.deckId, deckId));
          await db
            .delete(deckGenerationWordAudiosTable)
            .where(eq(deckGenerationWordAudiosTable.deckId, deckId));
          await db
            .delete(deckGenerationJobsTable)
            .where(eq(deckGenerationJobsTable.deckId, deckId));
          await db.delete(notesTable).where(eq(notesTable.deckId, deckId));
          await db.delete(decksTable).where(eq(decksTable.id, deckId));
        }),
      ),

    markStarted: (deckId: string, now: Date) =>
      withTransaction(
        query("DeckGenerationRepo.markStarted", async (db) => {
          const values = { status: "generating" as const, startedAt: now, updatedAt: now };
          await db.update(decksTable).set(values).where(eq(decksTable.id, deckId));
          await db
            .update(deckGenerationJobsTable)
            .set(values)
            .where(eq(deckGenerationJobsTable.deckId, deckId));
        }),
      ),

    markCompleted: (deckId: string, now: Date) =>
      withTransaction(
        query("DeckGenerationRepo.markCompleted", async (db) => {
          const values = {
            status: "completed" as const,
            completedAt: now,
            error: null,
            updatedAt: now,
          };
          await db.update(decksTable).set(values).where(eq(decksTable.id, deckId));
          await db
            .update(deckGenerationJobsTable)
            .set(values)
            .where(eq(deckGenerationJobsTable.deckId, deckId));
        }),
      ),

    /** Leaves a completed deck as it is. */
    markFailed: (deckId: string, error: string, now: Date) =>
      withTransaction(
        query("DeckGenerationRepo.markFailed", async (db) => {
          const values = { status: "failed" as const, error, failedAt: now, updatedAt: now };
          await db
            .update(decksTable)
            .set(values)
            .where(and(eq(decksTable.id, deckId), ne(decksTable.status, "completed")));
          await db
            .update(deckGenerationJobsTable)
            .set(values)
            .where(
              and(
                eq(deckGenerationJobsTable.deckId, deckId),
                ne(deckGenerationJobsTable.status, "completed"),
              ),
            );
        }),
      ),

    // Sentence batches

    listSentenceBatches: ({ deckId, start, end }: DeckWindow) =>
      query("DeckGenerationRepo.listSentenceBatches", (db) =>
        db
          .select({ batchIndex: deckGenerationSentenceBatchesTable.batchIndex })
          .from(deckGenerationSentenceBatchesTable)
          .where(eq(deckGenerationSentenceBatchesTable.deckId, deckId))
          .orderBy(asc(deckGenerationSentenceBatchesTable.batchIndex))
          .limit(end - start)
          .offset(start),
      ),

    getSentenceBatchSettlement: ({ deckId, start, end }: DeckWindow) =>
      query("DeckGenerationRepo.getSentenceBatchSettlement", (db) =>
        db
          .select({
            total: sql<number>`count(*)::int`,
            completedCount: sql<number>`count(*) filter (where ${deckGenerationSentenceBatchesTable.status} = 'completed')::int`,
            failedCount: sql<number>`count(*) filter (where ${deckGenerationSentenceBatchesTable.status} = 'failed')::int`,
          })
          .from(deckGenerationSentenceBatchesTable)
          .where(
            and(
              eq(deckGenerationSentenceBatchesTable.deckId, deckId),
              gte(deckGenerationSentenceBatchesTable.batchIndex, start),
              lt(deckGenerationSentenceBatchesTable.batchIndex, end),
            ),
          ),
      ).pipe(Effect.map(settlement)),

    findSentenceBatchStatus: ({ deckId, batchIndex }: SentenceBatchKey) =>
      query("DeckGenerationRepo.findSentenceBatchStatus", (db) =>
        db.query.deckGenerationSentenceBatchesTable.findFirst({
          where: and(
            eq(deckGenerationSentenceBatchesTable.deckId, deckId),
            eq(deckGenerationSentenceBatchesTable.batchIndex, batchIndex),
          ),
          columns: { status: true },
        }),
      ).pipe(Effect.map((batch) => batch?.status)),

    listSentenceBatchNotes: ({
      deckId,
      batchIndex,
      batchSize,
    }: SentenceBatchKey & { batchSize: number }) =>
      query("DeckGenerationRepo.listSentenceBatchNotes", (db) =>
        db
          .select({ noteId: notesTable.id, simplifiedHanzi: wordsTable.simplifiedHanzi })
          .from(notesTable)
          .innerJoin(wordsTable, eq(notesTable.wordId, wordsTable.id))
          .where(eq(notesTable.deckId, deckId))
          .orderBy(asc(wordsTable.simplifiedHanzi), asc(wordsTable.id))
          .limit(batchSize)
          .offset(batchIndex * batchSize),
      ),

    listNoteIdsWithSentence: (noteIds: string[]) =>
      query("DeckGenerationRepo.listNoteIdsWithSentence", (db) =>
        db
          .select({ noteId: sentenceNotesTable.noteId })
          .from(sentenceNotesTable)
          .where(inArray(sentenceNotesTable.noteId, noteIds)),
      ).pipe(Effect.map((rows) => new Set(rows.map((row) => row.noteId)))),

    /** Saves each sentence, links it to its note and queues its audio. */
    createSentences: (
      deckId: string,
      sentences: {
        id: string;
        noteId: string;
        noteLinkId: string;
        simplifiedHanzi: string;
        diacriticPinyin: string;
        translation: string;
      }[],
      now: Date,
    ) =>
      withTransaction(
        query("DeckGenerationRepo.createSentences", async (db) => {
          await db.insert(sentencesTable).values(
            sentences.map((sentence) => ({
              id: sentence.id,
              simplifiedHanzi: sentence.simplifiedHanzi,
              diacriticPinyin: sentence.diacriticPinyin,
              translation: sentence.translation,
              createdAt: now,
              updatedAt: now,
            })),
          );
          await db.insert(sentenceNotesTable).values(
            sentences.map((sentence) => ({
              id: sentence.noteLinkId,
              sentenceId: sentence.id,
              noteId: sentence.noteId,
            })),
          );
          await db
            .insert(deckGenerationSentenceAudiosTable)
            .values(
              sentences.map((sentence) => ({ deckId, sentenceId: sentence.id, createdAt: now })),
            );
        }),
      ),

    /** Counts the batch once, even if two runs complete it. */
    completeSentenceBatch: (
      { deckId, batchIndex }: SentenceBatchKey,
      createdSentenceAudios: number,
      now: Date,
    ) =>
      withTransaction(
        Effect.gen(function* () {
          const completed = yield* query("DeckGenerationRepo.completeSentenceBatch", (db) =>
            db
              .update(deckGenerationSentenceBatchesTable)
              .set({ status: "completed", error: null, updatedAt: now })
              .where(
                and(
                  eq(deckGenerationSentenceBatchesTable.deckId, deckId),
                  eq(deckGenerationSentenceBatchesTable.batchIndex, batchIndex),
                  ne(deckGenerationSentenceBatchesTable.status, "completed"),
                ),
              )
              .returning({ batchIndex: deckGenerationSentenceBatchesTable.batchIndex }),
          );
          if (completed.length === 0) return;

          yield* updateJob(deckId, {
            sentenceBatchCompleted: sql`${deckGenerationJobsTable.sentenceBatchCompleted} + 1`,
            sentenceAudioTotal: sql`${deckGenerationJobsTable.sentenceAudioTotal} + ${createdSentenceAudios}`,
            updatedAt: now,
          });
        }),
      ),

    failSentenceBatch: ({ deckId, batchIndex }: SentenceBatchKey, error: string, now: Date) =>
      query("DeckGenerationRepo.failSentenceBatch", (db) =>
        db
          .update(deckGenerationSentenceBatchesTable)
          .set({ status: "failed", error, updatedAt: now })
          .where(
            and(
              eq(deckGenerationSentenceBatchesTable.deckId, deckId),
              eq(deckGenerationSentenceBatchesTable.batchIndex, batchIndex),
              ne(deckGenerationSentenceBatchesTable.status, "completed"),
            ),
          ),
      ).pipe(Effect.asVoid),

    // Sentence audios

    listSentenceAudios: ({ deckId, start, end }: DeckWindow) =>
      query("DeckGenerationRepo.listSentenceAudios", (db) =>
        db
          .select({ sentenceId: deckGenerationSentenceAudiosTable.sentenceId })
          .from(deckGenerationSentenceAudiosTable)
          .where(eq(deckGenerationSentenceAudiosTable.deckId, deckId))
          .orderBy(asc(deckGenerationSentenceAudiosTable.sentenceId))
          .limit(end - start)
          .offset(start),
      ),

    getSentenceAudioSettlement: ({ deckId, start, end }: DeckWindow) =>
      query("DeckGenerationRepo.getSentenceAudioSettlement", (db) => {
        const audios = db
          .select({ status: deckGenerationSentenceAudiosTable.status })
          .from(deckGenerationSentenceAudiosTable)
          .where(eq(deckGenerationSentenceAudiosTable.deckId, deckId))
          .orderBy(asc(deckGenerationSentenceAudiosTable.sentenceId))
          .limit(end - start)
          .offset(start)
          .as("window_sentence_audios");

        return db
          .select({
            total: sql<number>`count(*)::int`,
            completedCount: sql<number>`count(*) filter (where ${audios.status} = 'completed')::int`,
            failedCount: sql<number>`count(*) filter (where ${audios.status} = 'failed')::int`,
          })
          .from(audios);
      }).pipe(Effect.map(settlement)),

    findSentenceAudioStatus: ({ deckId, sentenceId }: SentenceAudioKey) =>
      query("DeckGenerationRepo.findSentenceAudioStatus", (db) =>
        db.query.deckGenerationSentenceAudiosTable.findFirst({
          where: and(
            eq(deckGenerationSentenceAudiosTable.deckId, deckId),
            eq(deckGenerationSentenceAudiosTable.sentenceId, sentenceId),
          ),
          columns: { status: true },
        }),
      ).pipe(Effect.map((audio) => audio?.status)),

    findSentence: (sentenceId: string) =>
      query("DeckGenerationRepo.findSentence", (db) =>
        db.query.sentencesTable.findFirst({ where: eq(sentencesTable.id, sentenceId) }),
      ),

    setSentenceAudio: (sentenceId: string, audioUrl: string, now: Date) =>
      query("DeckGenerationRepo.setSentenceAudio", (db) =>
        db
          .update(sentencesTable)
          .set({ audioUrl, updatedAt: now })
          .where(eq(sentencesTable.id, sentenceId)),
      ).pipe(Effect.asVoid),

    /** Counts the audio once, even if two runs complete it. */
    completeSentenceAudio: ({ deckId, sentenceId }: SentenceAudioKey, now: Date) =>
      withTransaction(
        Effect.gen(function* () {
          const completed = yield* query("DeckGenerationRepo.completeSentenceAudio", (db) =>
            db
              .update(deckGenerationSentenceAudiosTable)
              .set({ status: "completed", error: null, updatedAt: now })
              .where(
                and(
                  eq(deckGenerationSentenceAudiosTable.deckId, deckId),
                  eq(deckGenerationSentenceAudiosTable.sentenceId, sentenceId),
                  ne(deckGenerationSentenceAudiosTable.status, "completed"),
                ),
              )
              .returning({ sentenceId: deckGenerationSentenceAudiosTable.sentenceId }),
          );
          if (completed.length === 0) return;

          yield* updateJob(deckId, {
            sentenceAudioCompleted: sql`${deckGenerationJobsTable.sentenceAudioCompleted} + 1`,
            updatedAt: now,
          });
        }),
      ),

    failSentenceAudio: ({ deckId, sentenceId }: SentenceAudioKey, error: string, now: Date) =>
      query("DeckGenerationRepo.failSentenceAudio", (db) =>
        db
          .update(deckGenerationSentenceAudiosTable)
          .set({ status: "failed", error, updatedAt: now })
          .where(
            and(
              eq(deckGenerationSentenceAudiosTable.deckId, deckId),
              eq(deckGenerationSentenceAudiosTable.sentenceId, sentenceId),
              ne(deckGenerationSentenceAudiosTable.status, "completed"),
            ),
          ),
      ).pipe(Effect.asVoid),

    // Word audios

    listWordAudios: ({ deckId, start, end }: DeckWindow) =>
      query("DeckGenerationRepo.listWordAudios", (db) =>
        db
          .select({ wordId: deckGenerationWordAudiosTable.wordId })
          .from(deckGenerationWordAudiosTable)
          .where(eq(deckGenerationWordAudiosTable.deckId, deckId))
          .orderBy(asc(deckGenerationWordAudiosTable.wordId))
          .limit(end - start)
          .offset(start),
      ),

    getWordAudioSettlement: ({ deckId, start, end }: DeckWindow) =>
      query("DeckGenerationRepo.getWordAudioSettlement", (db) => {
        const audios = db
          .select({ status: deckGenerationWordAudiosTable.status })
          .from(deckGenerationWordAudiosTable)
          .where(eq(deckGenerationWordAudiosTable.deckId, deckId))
          .orderBy(asc(deckGenerationWordAudiosTable.wordId))
          .limit(end - start)
          .offset(start)
          .as("window_word_audios");

        return db
          .select({
            total: sql<number>`count(*)::int`,
            completedCount: sql<number>`count(*) filter (where ${audios.status} = 'completed')::int`,
            failedCount: sql<number>`count(*) filter (where ${audios.status} = 'failed')::int`,
          })
          .from(audios);
      }).pipe(Effect.map(settlement)),

    findWordAudioStatus: ({ deckId, wordId }: WordAudioKey) =>
      query("DeckGenerationRepo.findWordAudioStatus", (db) =>
        db.query.deckGenerationWordAudiosTable.findFirst({
          where: and(
            eq(deckGenerationWordAudiosTable.deckId, deckId),
            eq(deckGenerationWordAudiosTable.wordId, wordId),
          ),
          columns: { status: true },
        }),
      ).pipe(Effect.map((audio) => audio?.status)),

    /** Counts the audio once, even if two runs complete it. */
    completeWordAudio: ({ deckId, wordId }: WordAudioKey, now: Date) =>
      withTransaction(
        Effect.gen(function* () {
          const completed = yield* query("DeckGenerationRepo.completeWordAudio", (db) =>
            db
              .update(deckGenerationWordAudiosTable)
              .set({ status: "completed", error: null, updatedAt: now })
              .where(
                and(
                  eq(deckGenerationWordAudiosTable.deckId, deckId),
                  eq(deckGenerationWordAudiosTable.wordId, wordId),
                  ne(deckGenerationWordAudiosTable.status, "completed"),
                ),
              )
              .returning({ wordId: deckGenerationWordAudiosTable.wordId }),
          );
          if (completed.length === 0) return;

          yield* updateJob(deckId, {
            wordAudioCompleted: sql`${deckGenerationJobsTable.wordAudioCompleted} + 1`,
            updatedAt: now,
          });
        }),
      ),

    failWordAudio: ({ deckId, wordId }: WordAudioKey, error: string, now: Date) =>
      query("DeckGenerationRepo.failWordAudio", (db) =>
        db
          .update(deckGenerationWordAudiosTable)
          .set({ status: "failed", error, updatedAt: now })
          .where(
            and(
              eq(deckGenerationWordAudiosTable.deckId, deckId),
              eq(deckGenerationWordAudiosTable.wordId, wordId),
              ne(deckGenerationWordAudiosTable.status, "completed"),
            ),
          ),
      ).pipe(Effect.asVoid),

    // Packaging

    countNotes: (deckId: string) =>
      query("DeckGenerationRepo.countNotes", (db) =>
        db.$count(notesTable, eq(notesTable.deckId, deckId)),
      ),

    /** A note without a sentence is missing from the result. */
    listPackageNotes: (deckId: string) =>
      query("DeckGenerationRepo.listPackageNotes", (db) =>
        db
          .select({
            id: notesTable.id,
            wordId: wordsTable.id,
            sentenceId: sentencesTable.id,
            simplifiedHanzi: wordsTable.simplifiedHanzi,
            diacriticPinyin: wordsTable.diacriticPinyin,
            meaning: wordsTable.meaning,
            sentence: sentencesTable.simplifiedHanzi,
            sentencePinyin: sentencesTable.diacriticPinyin,
            sentenceTranslation: sentencesTable.translation,
            wordAudioUrl: wordsTable.audioUrl,
            sentenceAudioUrl: sentencesTable.audioUrl,
          })
          .from(notesTable)
          .innerJoin(wordsTable, eq(notesTable.wordId, wordsTable.id))
          .innerJoin(sentenceNotesTable, eq(sentenceNotesTable.noteId, notesTable.id))
          .innerJoin(sentencesTable, eq(sentenceNotesTable.sentenceId, sentencesTable.id))
          .where(eq(notesTable.deckId, deckId))
          .orderBy(asc(wordsTable.simplifiedHanzi), asc(wordsTable.id)),
      ),
  };
});

export class DeckGenerationRepo extends Context.Service<
  DeckGenerationRepo,
  Effect.Success<typeof make>
>()("@handeck/api/DeckGenerationRepo") {
  static readonly layer = Layer.effect(DeckGenerationRepo, make);
}
