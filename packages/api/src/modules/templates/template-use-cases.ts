import { Effect } from "effect";

import { Database } from "../../services/database";
import { NotFoundError, ValidationError } from "../../services/errors";
import { ensureWordsExist, getWord } from "../words/word-use-cases";
import { TemplateRepo } from "./template-repo";

type OwnedTemplate = { templateId: string; userId: string };

export const getOwnedTemplate = Effect.fn("getOwnedTemplate")(function* ({
  templateId,
  userId,
}: OwnedTemplate) {
  const templates = yield* TemplateRepo;
  const template = yield* templates.findOwned(templateId, userId);

  if (!template) return yield* new NotFoundError({ resource: "Template", id: templateId });
  return template;
});

export const findOwnedTemplate = Effect.fn("findOwnedTemplate")(function* ({
  templateId,
  userId,
}: OwnedTemplate) {
  const templates = yield* TemplateRepo;
  return (yield* templates.findOwned(templateId, userId)) ?? null;
});

export const listTemplates = Effect.fn("listTemplates")(function* (userId: string) {
  const templates = yield* TemplateRepo;
  return yield* templates.listForUser(userId);
});

export const listTemplateMembership = Effect.fn("listTemplateMembership")(function* (input: {
  wordId: string;
  userId: string;
}) {
  const templates = yield* TemplateRepo;
  return yield* templates.listMembership(input.wordId, input.userId);
});

export const createTemplate = Effect.fn("createTemplate")(function* (input: {
  id: string;
  name: string;
  userId: string;
}) {
  const name = input.name.trim();
  if (!name) return yield* new ValidationError({ field: "name", message: "Name is required" });

  const now = new Date();
  const templates = yield* TemplateRepo;
  yield* templates.create({
    id: input.id,
    userId: input.userId,
    name,
    createdAt: now,
    updatedAt: now,
  });
});

export const removeTemplate = Effect.fn("removeTemplate")(function* (input: OwnedTemplate) {
  yield* getOwnedTemplate(input);

  const { withTransaction } = yield* Database;
  const templates = yield* TemplateRepo;
  yield* withTransaction(
    Effect.gen(function* () {
      yield* templates.removeAllWords(input.templateId);
      yield* templates.delete(input.templateId);
    }),
  );
});

export const getTemplateWords = Effect.fn("getTemplateWords")(function* (input: OwnedTemplate) {
  yield* getOwnedTemplate(input);

  const templates = yield* TemplateRepo;
  return yield* templates.listWords(input.templateId);
});

/** The caller checks that the user owns the template and that the words exist. */
export const addWordsToOwnedTemplate = Effect.fn("addWordsToOwnedTemplate")(function* (
  templateId: string,
  wordIds: string[],
) {
  const uniqueWordIds = [...new Set(wordIds)];
  const requestedInsertsCount = uniqueWordIds.length;
  if (requestedInsertsCount === 0) return { added: 0, skipped: 0, requestedInsertsCount };

  const { withTransaction } = yield* Database;
  const templates = yield* TemplateRepo;
  const added = yield* withTransaction(
    Effect.gen(function* () {
      const now = new Date();
      const addedCount = yield* templates.addWords(templateId, uniqueWordIds, now);
      if (addedCount > 0) yield* templates.touch(templateId, now);
      return addedCount;
    }),
  );

  return { added, skipped: requestedInsertsCount - added, requestedInsertsCount };
});

export const addWordsToTemplate = Effect.fn("addWordsToTemplate")(function* (
  input: OwnedTemplate & { wordIds: string[] },
) {
  yield* getOwnedTemplate(input);
  yield* ensureWordsExist([...new Set(input.wordIds)]);

  return yield* addWordsToOwnedTemplate(input.templateId, input.wordIds);
});

export const removeWordsFromTemplate = Effect.fn("removeWordsFromTemplate")(function* (
  input: OwnedTemplate & { wordIds: string[] },
) {
  yield* getOwnedTemplate(input);

  const uniqueWordIds = [...new Set(input.wordIds)];
  const { withTransaction } = yield* Database;
  const templates = yield* TemplateRepo;
  const removed = yield* withTransaction(
    Effect.gen(function* () {
      const removedCount = yield* templates.removeWords(input.templateId, uniqueWordIds);
      if (removedCount > 0) yield* templates.touch(input.templateId, new Date());
      return removedCount;
    }),
  );

  return {
    removed,
    skipped: uniqueWordIds.length - removed,
    requestedRemovalsCount: uniqueWordIds.length,
  };
});

export const toggleWordInTemplate = Effect.fn("toggleWordInTemplate")(function* (
  input: OwnedTemplate & { wordId: string },
) {
  yield* getOwnedTemplate(input);
  yield* getWord(input.wordId);

  const { withTransaction } = yield* Database;
  const templates = yield* TemplateRepo;
  yield* withTransaction(
    Effect.gen(function* () {
      const now = new Date();
      const removed = yield* templates.removeWords(input.templateId, [input.wordId]);
      if (removed === 0) yield* templates.addWords(input.templateId, [input.wordId], now);
      yield* templates.touch(input.templateId, now);
    }),
  );
});
