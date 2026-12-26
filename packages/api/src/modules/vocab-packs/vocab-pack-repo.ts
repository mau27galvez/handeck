import { vocabPacksTable, vocabPackWordsTable } from "@handeck/db/schema";
import { count, desc, eq, inArray } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";

import { Database } from "../../services/database";
import type { DatabaseError } from "../../services/errors";
import type { Word } from "../words/word-repo";

type NewVocabPack = typeof vocabPacksTable.$inferInsert;
type VocabPackSummary = {
  id: string;
  name: string;
  description: string | undefined;
  wordCount: number;
};

export class VocabPackRepo extends Context.Service<
  VocabPackRepo,
  {
    readonly list: Effect.Effect<VocabPackSummary[], DatabaseError>;
    /** Undefined when the pack does not exist. */
    readonly findWords: (vocabPackId: string) => Effect.Effect<Word[] | undefined, DatabaseError>;
    readonly findWordIds: (
      vocabPackIds: string[],
    ) => Effect.Effect<{ id: string; wordIds: string[] }[], DatabaseError>;
    readonly findIdsByName: (name: string) => Effect.Effect<string[], DatabaseError>;
    readonly create: (
      pack: NewVocabPack,
      wordIds: string[],
      now: Date,
    ) => Effect.Effect<void, DatabaseError>;
    readonly deleteMany: (vocabPackIds: string[]) => Effect.Effect<void, DatabaseError>;
  }
>()("@handeck/api/VocabPackRepo") {
  static readonly layer = Layer.effect(
    VocabPackRepo,
    Effect.gen(function* () {
      const { query, withTransaction } = yield* Database;

      return VocabPackRepo.of({
        list: query("VocabPackRepo.list", (db) =>
          db
            .select({
              id: vocabPacksTable.id,
              name: vocabPacksTable.name,
              description: vocabPacksTable.description,
              wordCount: count(vocabPackWordsTable.wordId),
            })
            .from(vocabPacksTable)
            .leftJoin(vocabPackWordsTable, eq(vocabPackWordsTable.vocabPackId, vocabPacksTable.id))
            .groupBy(vocabPacksTable.id)
            .orderBy(desc(vocabPacksTable.name)),
        ).pipe(
          Effect.map((packs) =>
            packs.map((pack) => ({ ...pack, description: pack.description ?? undefined })),
          ),
        ),

        findWords: (vocabPackId) =>
          query("VocabPackRepo.findWords", (db) =>
            db.query.vocabPacksTable.findFirst({
              where: eq(vocabPacksTable.id, vocabPackId),
              with: { vocabPackWords: { with: { word: true } } },
            }),
          ).pipe(Effect.map((pack) => pack?.vocabPackWords.map((row) => row.word))),

        findWordIds: (vocabPackIds) =>
          query("VocabPackRepo.findWordIds", (db) =>
            db.query.vocabPacksTable.findMany({
              where: inArray(vocabPacksTable.id, vocabPackIds),
              columns: { id: true },
              with: { vocabPackWords: { columns: { wordId: true } } },
            }),
          ).pipe(
            Effect.map((packs) =>
              packs.map((pack) => ({
                id: pack.id,
                wordIds: pack.vocabPackWords.map((row) => row.wordId),
              })),
            ),
          ),

        findIdsByName: (name) =>
          query("VocabPackRepo.findIdsByName", (db) =>
            db
              .select({ id: vocabPacksTable.id })
              .from(vocabPacksTable)
              .where(eq(vocabPacksTable.name, name)),
          ).pipe(Effect.map((packs) => packs.map((pack) => pack.id))),

        create: (pack, wordIds, now) =>
          withTransaction(
            Effect.gen(function* () {
              yield* query("VocabPackRepo.create", (db) => db.insert(vocabPacksTable).values(pack));
              if (wordIds.length === 0) return;

              yield* query("VocabPackRepo.createWords", (db) =>
                db.insert(vocabPackWordsTable).values(
                  wordIds.map((wordId) => ({
                    vocabPackId: pack.id,
                    wordId,
                    createdAt: now,
                    updatedAt: now,
                  })),
                ),
              );
            }),
          ),

        deleteMany: (vocabPackIds) =>
          withTransaction(
            Effect.gen(function* () {
              yield* query("VocabPackRepo.deleteWords", (db) =>
                db
                  .delete(vocabPackWordsTable)
                  .where(inArray(vocabPackWordsTable.vocabPackId, vocabPackIds)),
              );
              yield* query("VocabPackRepo.delete", (db) =>
                db.delete(vocabPacksTable).where(inArray(vocabPacksTable.id, vocabPackIds)),
              );
            }),
          ),
      });
    }),
  );
}
