import { env } from "@handeck/env/server";
import { Effect } from "effect";
import { v4 } from "uuid";

import {
  ImportTokenError,
  InvariantViolation,
  NotFoundError,
  ValidationError,
} from "../../services/errors";
import { type Word, WordRepo } from "./word-repo";

export const MAX_IMPORT_BATCH_SIZE = 500;
const DEFAULT_CLEAR_BATCH_SIZE = 200;

type ImportedWord = Omit<Word, "id" | "audioUrl" | "createdAt" | "updatedAt">;

export const getWord = Effect.fn("getWord")(function* (wordId: string) {
  const words = yield* WordRepo;
  const word = yield* words.findById(wordId);

  if (!word) return yield* new NotFoundError({ resource: "Word", id: wordId });
  return word;
});

export const ensureWordsExist = Effect.fn("ensureWordsExist")(function* (uniqueWordIds: string[]) {
  const words = yield* WordRepo;
  const found = yield* words.countByIds(uniqueWordIds);

  if (found !== uniqueWordIds.length) {
    return yield* new NotFoundError({ resource: "Word", id: uniqueWordIds.join(",") });
  }
});

export const validateImportToken = Effect.fnUntraced(function* (importToken: string) {
  const expectedToken = env.CEDICT_IMPORT_TOKEN;

  if (!expectedToken) {
    return yield* Effect.die(
      new InvariantViolation({ message: "Set CEDICT_IMPORT_TOKEN before importing CEDICT." }),
    );
  }

  if (importToken !== expectedToken) {
    return yield* new ImportTokenError({ message: "Invalid CEDICT import token." });
  }
});

export const importWords = Effect.fn("importWords")(function* (input: {
  importToken: string;
  entries: ImportedWord[];
}) {
  yield* validateImportToken(input.importToken);

  if (input.entries.length > MAX_IMPORT_BATCH_SIZE) {
    return yield* new ValidationError({
      field: "entries",
      message: `Import batches cannot contain more than ${MAX_IMPORT_BATCH_SIZE} entries.`,
    });
  }

  if (input.entries.length > 0) {
    const now = new Date();
    const words = yield* WordRepo;
    yield* words.insertMany(
      input.entries.map((entry) => ({
        id: v4(),
        ...entry,
        audioUrl: null,
        createdAt: now,
        updatedAt: now,
      })),
    );
  }

  return { inserted: input.entries.length };
});

export const clearWords = Effect.fn("clearWords")(function* (input: {
  importToken: string;
  limit?: number;
}) {
  yield* validateImportToken(input.importToken);

  const limit = Math.min(
    Math.max(Math.trunc(input.limit ?? DEFAULT_CLEAR_BATCH_SIZE), 1),
    MAX_IMPORT_BATCH_SIZE,
  );
  const words = yield* WordRepo;
  const deleted = yield* words.deleteSome(limit);

  return { deleted, isDone: deleted < limit };
});
