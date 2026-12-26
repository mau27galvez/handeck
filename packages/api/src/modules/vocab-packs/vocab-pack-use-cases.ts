import { Effect } from "effect";
import { v4 } from "uuid";

import { Database } from "../../services/database";
import { ConflictError, NotFoundError } from "../../services/errors";
import { addWordsToOwnedTemplate, getOwnedTemplate } from "../templates/template-use-cases";
import { WordRepo } from "../words/word-repo";
import { validateImportToken } from "../words/word-use-cases";
import { VocabPackRepo } from "./vocab-pack-repo";
import {
  resolveReferencesToDictionaryWords,
  wordReferenceDedupeKey,
  type VocabPackWordReference,
} from "./vocab-pack-word-matching";

type CreateVocabPackInput = {
  importToken: string;
  name: string;
  description?: string;
  words: VocabPackWordReference[];
  replaceExisting?: boolean;
};

export const listVocabPacks = Effect.gen(function* () {
  const packs = yield* VocabPackRepo;
  return yield* packs.list;
});

export const getVocabPackWords = Effect.fn("getVocabPackWords")(function* (vocabPackId: string) {
  const packs = yield* VocabPackRepo;
  const words = yield* packs.findWords(vocabPackId);

  if (!words) return yield* new NotFoundError({ resource: "Vocab pack", id: vocabPackId });
  return words;
});

export const importVocabPacksToTemplate = Effect.fn("importVocabPacksToTemplate")(
  function* (input: { templateId: string; userId: string; vocabPackIds: string[] }) {
    yield* getOwnedTemplate(input);

    const uniquePackIds = [...new Set(input.vocabPackIds)];
    const packRepo = yield* VocabPackRepo;
    const packs = yield* packRepo.findWordIds(uniquePackIds);

    if (packs.length !== uniquePackIds.length) {
      return yield* new NotFoundError({ resource: "Vocab pack", id: uniquePackIds.join(",") });
    }

    return yield* addWordsToOwnedTemplate(
      input.templateId,
      packs.flatMap((pack) => pack.wordIds),
    );
  },
);

export const createVocabPack = Effect.fn("createVocabPack")(function* (
  input: CreateVocabPackInput,
) {
  yield* validateImportToken(input.importToken);

  const { withTransaction } = yield* Database;
  const packs = yield* VocabPackRepo;
  const words = yield* WordRepo;

  const wordReferences = dedupeWordReferences(input.words);
  const candidates = yield* words.findMatchCandidates([
    ...new Set(wordReferences.map((reference) => reference.simplifiedHanzi)),
  ]);
  const { matchingWords, missingWords } = resolveReferencesToDictionaryWords(
    candidates,
    wordReferences,
  );
  const now = new Date();
  const vocabPackId = v4();

  yield* withTransaction(
    Effect.gen(function* () {
      const existingPackIds = yield* packs.findIdsByName(input.name);

      if (existingPackIds.length > 0) {
        if (!input.replaceExisting) {
          return yield* new ConflictError({
            message: `A vocab pack named "${input.name}" already exists. Set replaceExisting to true to replace it.`,
          });
        }
        yield* packs.deleteMany(existingPackIds);
      }

      yield* packs.create(
        {
          id: vocabPackId,
          name: input.name,
          description: input.description ?? null,
          createdAt: now,
          updatedAt: now,
        },
        matchingWords.map((word) => word.id),
        now,
      );
    }),
  );

  return {
    id: vocabPackId,
    name: input.name,
    description: input.description,
    requestedCount: wordReferences.length,
    matchedCount: wordReferences.length - missingWords.length,
    missingCount: missingWords.length,
    insertedWordCount: matchingWords.length,
    missingWords,
  };
});

function dedupeWordReferences(words: VocabPackWordReference[]) {
  const seen = new Set<string>();
  const deduped: VocabPackWordReference[] = [];

  for (const word of words) {
    const key = wordReferenceDedupeKey(word);
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    deduped.push(word);
  }

  return deduped;
}
