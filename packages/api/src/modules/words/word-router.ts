import { z } from "zod";

import { publicProcedure } from "../../index";
import { runApi } from "../../services/runtime";
import { searchWords } from "./word-search";
import { clearWords, importWords } from "./word-use-cases";

const wordFieldsSchema = z.object({
  simplifiedHanzi: z.string(),
  numberedPinyin: z.string(),
  diacriticPinyin: z.string(),
  normalizedPinyin: z.string(),
  numberedPinyinSearch: z.string(),
  pinyinSyllables: z.array(z.string()),
  numberedPinyinSyllables: z.array(z.string()),
  meaning: z.string(),
});

export const wordRouter = {
  search: publicProcedure
    .input(
      z.object({
        query: z.string(),
        limit: z.number().optional(),
      }),
    )
    .handler(({ input }) => runApi(searchWords(input))),

  insertBatch: publicProcedure
    .input(
      z.object({
        importToken: z.string(),
        entries: z.array(wordFieldsSchema),
      }),
    )
    .handler(({ input }) => runApi(importWords(input))),

  clearBatch: publicProcedure
    .input(
      z.object({
        importToken: z.string(),
        limit: z.number().optional(),
      }),
    )
    .handler(({ input }) => runApi(clearWords(input))),
};
