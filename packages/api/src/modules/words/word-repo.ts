import { wordsTable } from "@handeck/db/schema";
import { and, eq, gte, ilike, inArray, lt, sql } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";

import type { PinyinSearch } from "../../dictionarySearch";
import { Database } from "../../services/database";
import type { DatabaseError } from "../../services/errors";
import { NON_VARIANT_MEANING_LIKE_PATTERN } from "../vocab-packs/vocab-pack-word-matching";

export type Word = typeof wordsTable.$inferSelect;
type NewWord = typeof wordsTable.$inferInsert;
type MatchCandidate = Pick<Word, "id" | "simplifiedHanzi" | "numberedPinyinSearch" | "meaning">;

export class WordRepo extends Context.Service<
  WordRepo,
  {
    readonly findById: (wordId: string) => Effect.Effect<Word | undefined, DatabaseError>;
    readonly countByIds: (wordIds: string[]) => Effect.Effect<number, DatabaseError>;
    readonly findBySimplifiedPrefix: (
      prefix: string,
      limit: number,
    ) => Effect.Effect<Word[], DatabaseError>;
    readonly findByPinyinPrefix: (
      pinyin: PinyinSearch,
      limit: number,
    ) => Effect.Effect<Word[], DatabaseError>;
    readonly findByMeaning: (text: string, limit: number) => Effect.Effect<Word[], DatabaseError>;
    readonly findMatchCandidates: (
      simplifiedHanzi: string[],
    ) => Effect.Effect<MatchCandidate[], DatabaseError>;
    readonly insertMany: (words: NewWord[]) => Effect.Effect<void, DatabaseError>;
    readonly setAudio: (
      wordId: string,
      audioUrl: string,
      now: Date,
    ) => Effect.Effect<void, DatabaseError>;
    readonly deleteSome: (limit: number) => Effect.Effect<number, DatabaseError>;
  }
>()("@handeck/api/WordRepo") {
  static readonly layer = Layer.effect(
    WordRepo,
    Effect.gen(function* () {
      const { query } = yield* Database;

      return WordRepo.of({
        findById: (wordId) =>
          query("WordRepo.findById", (db) =>
            db.query.wordsTable.findFirst({ where: eq(wordsTable.id, wordId) }),
          ),

        countByIds: (wordIds) =>
          query("WordRepo.countByIds", (db) =>
            db.$count(wordsTable, inArray(wordsTable.id, wordIds)),
          ),

        findBySimplifiedPrefix: (prefix, limit) =>
          query("WordRepo.findBySimplifiedPrefix", (db) =>
            db
              .select()
              .from(wordsTable)
              .where(
                and(
                  gte(wordsTable.simplifiedHanzi, prefix),
                  lt(wordsTable.simplifiedHanzi, `${prefix}\uffff`),
                ),
              )
              .limit(limit),
          ),

        findByPinyinPrefix: (pinyin, limit) => {
          const [column, prefix] = pinyin.hasToneNumbers
            ? [wordsTable.numberedPinyinSearch, pinyin.numberedPinyinSearch]
            : [wordsTable.normalizedPinyin, pinyin.normalizedPinyin];

          return query("WordRepo.findByPinyinPrefix", (db) =>
            db
              .select()
              .from(wordsTable)
              .where(and(gte(column, prefix), lt(column, `${prefix}\uffff`)))
              .limit(limit),
          );
        },

        findByMeaning: (text, limit) =>
          query("WordRepo.findByMeaning", (db) =>
            db
              .select()
              .from(wordsTable)
              .where(ilike(wordsTable.meaning, `%${text}%`))
              .limit(limit),
          ),

        findMatchCandidates: (simplifiedHanzi) =>
          query("WordRepo.findMatchCandidates", (db) =>
            db
              .select({
                id: wordsTable.id,
                simplifiedHanzi: wordsTable.simplifiedHanzi,
                numberedPinyinSearch: wordsTable.numberedPinyinSearch,
                meaning: wordsTable.meaning,
              })
              .from(wordsTable)
              .where(
                and(
                  inArray(wordsTable.simplifiedHanzi, simplifiedHanzi),
                  sql`lower(trim(${wordsTable.meaning})) not like ${NON_VARIANT_MEANING_LIKE_PATTERN}`,
                ),
              ),
          ),

        insertMany: (words) =>
          query("WordRepo.insertMany", (db) => db.insert(wordsTable).values(words)).pipe(
            Effect.asVoid,
          ),

        setAudio: (wordId, audioUrl, now) =>
          query("WordRepo.setAudio", (db) =>
            db
              .update(wordsTable)
              .set({ audioUrl, updatedAt: now })
              .where(eq(wordsTable.id, wordId)),
          ).pipe(Effect.asVoid),

        deleteSome: (limit) =>
          query("WordRepo.deleteSome", async (db) => {
            const deleted = await db
              .delete(wordsTable)
              .where(
                inArray(
                  wordsTable.id,
                  db.select({ id: wordsTable.id }).from(wordsTable).limit(limit),
                ),
              )
              .returning({ id: wordsTable.id });

            return deleted.length;
          }),
      });
    }),
  );
}
