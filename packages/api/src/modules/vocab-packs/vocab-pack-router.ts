import z from "zod";

import { protectedProcedure, publicProcedure } from "../../index";
import { runApi } from "../../services/runtime";
import {
  createVocabPack,
  getVocabPackWords,
  importVocabPacksToTemplate,
  listVocabPacks,
} from "./vocab-pack-use-cases";

const MAX_VOCAB_PACK_IMPORT_BATCH_SIZE = 20;

const importVocabPacksInputSchema = z.object({
  templateId: z.uuid(),
  vocabPackIds: z.array(z.uuid()).min(1).max(MAX_VOCAB_PACK_IMPORT_BATCH_SIZE),
});

const createVocabPackInputSchema = z.object({
  importToken: z.string(),
  name: z.string().trim().min(1),
  description: z.string().trim().min(1).optional(),
  words: z
    .array(
      z.object({
        simplifiedHanzi: z.string().trim().min(1),
        numberedPinyinSearch: z.string().trim().min(1),
        matchSelector: z
          .object({
            meaningStartsWith: z.string().trim().min(1).optional(),
            meaningIncludes: z.string().trim().min(1).optional(),
          })
          .optional(),
      }),
    )
    .min(1),
  replaceExisting: z
    .boolean()
    .optional()
    .describe(
      "When true, replaces the existing vocab pack with the same name. Vocab pack names are unique.",
    ),
});

export const vocabPackRouter = {
  list: publicProcedure.handler(() => runApi(listVocabPacks)),

  create: publicProcedure
    .input(createVocabPackInputSchema)
    .handler(({ input }) => runApi(createVocabPack(input))),

  getWords: protectedProcedure
    .input(z.object({ vocabPackId: z.uuid() }))
    .handler(({ input }) => runApi(getVocabPackWords(input.vocabPackId))),

  importToTemplate: protectedProcedure
    .input(importVocabPacksInputSchema)
    .handler(({ input, context }) =>
      runApi(importVocabPacksToTemplate({ ...input, userId: context.session.user.id })),
    ),
};
