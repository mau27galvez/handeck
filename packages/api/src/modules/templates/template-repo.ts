import { templatesTable, templateWordsTable, wordsTable } from "@handeck/db/schema";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";

import { Database } from "../../services/database";
import type { DatabaseError } from "../../services/errors";
import type { Word } from "../words/word-repo";

type Template = typeof templatesTable.$inferSelect;
type TemplateSummary = Pick<Template, "id" | "name" | "updatedAt"> & { wordCount: number };
type TemplateMembership = { templateId: string; name: string; included: boolean };

export class TemplateRepo extends Context.Service<
  TemplateRepo,
  {
    readonly findOwned: (
      templateId: string,
      userId: string,
    ) => Effect.Effect<Template | undefined, DatabaseError>;
    readonly listForUser: (userId: string) => Effect.Effect<TemplateSummary[], DatabaseError>;
    readonly listMembership: (
      wordId: string,
      userId: string,
    ) => Effect.Effect<TemplateMembership[], DatabaseError>;
    readonly listWords: (templateId: string) => Effect.Effect<Word[], DatabaseError>;
    readonly create: (template: Template) => Effect.Effect<void, DatabaseError>;
    readonly touch: (templateId: string, now: Date) => Effect.Effect<void, DatabaseError>;
    readonly delete: (templateId: string) => Effect.Effect<void, DatabaseError>;
    /** Skips words the template already has. Returns how many it added. */
    readonly addWords: (
      templateId: string,
      wordIds: string[],
      now: Date,
    ) => Effect.Effect<number, DatabaseError>;
    /** Returns how many words it removed. */
    readonly removeWords: (
      templateId: string,
      wordIds: string[],
    ) => Effect.Effect<number, DatabaseError>;
    readonly removeAllWords: (templateId: string) => Effect.Effect<void, DatabaseError>;
  }
>()("@handeck/api/TemplateRepo") {
  static readonly layer = Layer.effect(
    TemplateRepo,
    Effect.gen(function* () {
      const { query } = yield* Database;

      return TemplateRepo.of({
        findOwned: (templateId, userId) =>
          query("TemplateRepo.findOwned", (db) =>
            db.query.templatesTable.findFirst({
              where: and(eq(templatesTable.id, templateId), eq(templatesTable.userId, userId)),
            }),
          ),

        listForUser: (userId) =>
          query("TemplateRepo.listForUser", (db) =>
            db
              .select({
                id: templatesTable.id,
                name: templatesTable.name,
                updatedAt: templatesTable.updatedAt,
                wordCount: count(templateWordsTable.wordId),
              })
              .from(templatesTable)
              .leftJoin(templateWordsTable, eq(templateWordsTable.templateId, templatesTable.id))
              .where(eq(templatesTable.userId, userId))
              .groupBy(templatesTable.id)
              .orderBy(desc(templatesTable.updatedAt)),
          ),

        listMembership: (wordId, userId) =>
          query("TemplateRepo.listMembership", (db) =>
            db
              .select({
                templateId: templatesTable.id,
                name: templatesTable.name,
                includedWordId: templateWordsTable.wordId,
              })
              .from(templatesTable)
              .innerJoin(wordsTable, eq(wordsTable.id, wordId))
              .leftJoin(
                templateWordsTable,
                and(
                  eq(templateWordsTable.templateId, templatesTable.id),
                  eq(templateWordsTable.wordId, wordsTable.id),
                ),
              )
              .where(eq(templatesTable.userId, userId))
              .orderBy(desc(templatesTable.createdAt)),
          ).pipe(
            Effect.map((rows) =>
              rows.map(({ includedWordId, ...template }) => ({
                ...template,
                included: includedWordId != null,
              })),
            ),
          ),

        listWords: (templateId) =>
          query("TemplateRepo.listWords", (db) =>
            db.query.templateWordsTable.findMany({
              where: eq(templateWordsTable.templateId, templateId),
              with: { word: true },
            }),
          ).pipe(Effect.map((rows) => rows.map((row) => row.word))),

        create: (template) =>
          query("TemplateRepo.create", (db) => db.insert(templatesTable).values(template)).pipe(
            Effect.asVoid,
          ),

        touch: (templateId, now) =>
          query("TemplateRepo.touch", (db) =>
            db
              .update(templatesTable)
              .set({ updatedAt: now })
              .where(eq(templatesTable.id, templateId)),
          ).pipe(Effect.asVoid),

        delete: (templateId) =>
          query("TemplateRepo.delete", (db) =>
            db.delete(templatesTable).where(eq(templatesTable.id, templateId)),
          ).pipe(Effect.asVoid),

        addWords: (templateId, wordIds, now) =>
          query("TemplateRepo.addWords", async (db) => {
            const added = await db
              .insert(templateWordsTable)
              .values(wordIds.map((wordId) => ({ templateId, wordId, createdAt: now })))
              .onConflictDoNothing()
              .returning({ wordId: templateWordsTable.wordId });

            return added.length;
          }),

        removeWords: (templateId, wordIds) =>
          query("TemplateRepo.removeWords", async (db) => {
            const removed = await db
              .delete(templateWordsTable)
              .where(
                and(
                  eq(templateWordsTable.templateId, templateId),
                  inArray(templateWordsTable.wordId, wordIds),
                ),
              )
              .returning({ wordId: templateWordsTable.wordId });

            return removed.length;
          }),

        removeAllWords: (templateId) =>
          query("TemplateRepo.removeAllWords", (db) =>
            db.delete(templateWordsTable).where(eq(templateWordsTable.templateId, templateId)),
          ).pipe(Effect.asVoid),
      });
    }),
  );
}
