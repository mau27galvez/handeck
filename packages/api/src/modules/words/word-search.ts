import { Effect } from "effect";

import {
  type MixedSearchToken,
  parseDictionarySearchQuery,
  type PinyinSearch,
} from "../../dictionarySearch";
import { type Word, WordRepo } from "./word-repo";

const MAX_SEARCH_RESULTS = 50;
const MAX_MIXED_SEARCH_CANDIDATES = 250;

type WordSearchResult = Word & {
  searchMatchType: "english" | "mixed" | "pinyin" | "simplified";
};

export const searchWords = Effect.fn("searchWords")(function* (input: {
  query: string;
  limit?: number;
}) {
  const limit = Math.min(
    Math.max(Math.trunc(input.limit ?? MAX_SEARCH_RESULTS), 1),
    MAX_SEARCH_RESULTS,
  );
  const parsedQuery = parseDictionarySearchQuery(input.query);

  switch (parsedQuery.kind) {
    case "unsupported":
      return [];
    case "simplified":
      return yield* searchSimplified(parsedQuery.value, limit);
    case "latin":
      return yield* searchLatin(parsedQuery.pinyin, parsedQuery.englishQuery, limit);
    case "mixed":
      return yield* searchMixed(parsedQuery.tokens, limit);
  }
});

const searchSimplified = Effect.fnUntraced(function* (simplifiedPrefix: string, limit: number) {
  const words = yield* WordRepo;

  return withSearchMatch(
    yield* words.findBySimplifiedPrefix(simplifiedPrefix, limit),
    "simplified",
  );
});

const searchLatin = Effect.fnUntraced(function* (
  pinyin: PinyinSearch | null,
  englishQuery: string,
  limit: number,
) {
  const words = yield* WordRepo;
  const results: WordSearchResult[] = [];

  if (pinyin) {
    const pinyinResults = yield* words.findByPinyinPrefix(pinyin, limit);
    appendUnique(results, withSearchMatch(pinyinResults, "pinyin"), limit);
  }

  if (results.length < limit) {
    const englishResults = yield* words.findByMeaning(englishQuery, limit);
    appendUnique(results, withSearchMatch(englishResults, "english"), limit);
  }

  return results;
});

const searchMixed = Effect.fnUntraced(function* (tokens: MixedSearchToken[], limit: number) {
  const firstToken = tokens[0];
  if (!firstToken) return [];

  const words = yield* WordRepo;
  const candidates =
    firstToken.kind === "han"
      ? yield* words.findBySimplifiedPrefix(firstHanPrefix(tokens), MAX_MIXED_SEARCH_CANDIDATES)
      : yield* words.findByPinyinPrefix(firstToken.value, MAX_MIXED_SEARCH_CANDIDATES);

  return withSearchMatch(
    candidates.filter((entry) => matchesMixedSearch(entry, tokens)).slice(0, limit),
    "mixed",
  );
});

function firstHanPrefix(tokens: MixedSearchToken[]) {
  const firstNonHanIndex = tokens.findIndex((token) => token.kind !== "han");
  const endIndex = firstNonHanIndex === -1 ? tokens.length : firstNonHanIndex;
  return tokens
    .slice(0, endIndex)
    .filter((token): token is Extract<MixedSearchToken, { kind: "han" }> => token.kind === "han")
    .map((token) => token.value)
    .join("");
}

function matchesMixedSearch(entry: Word, tokens: MixedSearchToken[]) {
  const hanzi = Array.from(entry.simplifiedHanzi);
  return matchesMixedSearchFrom(entry, tokens, hanzi, 0, 0);
}

function matchesMixedSearchFrom(
  entry: Word,
  tokens: MixedSearchToken[],
  hanzi: string[],
  tokenIndex: number,
  syllableIndex: number,
): boolean {
  const token = tokens[tokenIndex];
  if (!token) {
    return true;
  }

  if (token.kind === "han") {
    return (
      hanzi[syllableIndex] === token.value &&
      matchesMixedSearchFrom(entry, tokens, hanzi, tokenIndex + 1, syllableIndex + 1)
    );
  }

  const syllables = token.value.hasToneNumbers
    ? entry.numberedPinyinSyllables
    : entry.pinyinSyllables;
  for (let endIndex = syllableIndex + 1; endIndex <= syllables.length; endIndex += 1) {
    const segment = syllables.slice(syllableIndex, endIndex).join("");
    if (
      segment.startsWith(
        token.value.hasToneNumbers
          ? token.value.numberedPinyinSearch
          : token.value.normalizedPinyin,
      ) &&
      matchesMixedSearchFrom(entry, tokens, hanzi, tokenIndex + 1, endIndex)
    ) {
      return true;
    }
  }

  return false;
}

function appendUnique(results: WordSearchResult[], additions: WordSearchResult[], limit: number) {
  const seen = new Set(results.map((entry) => entry.id));
  for (const entry of additions) {
    if (seen.has(entry.id)) {
      continue;
    }
    results.push(entry);
    seen.add(entry.id);
    if (results.length >= limit) {
      return;
    }
  }
}

function withSearchMatch(entries: Word[], searchMatchType: WordSearchResult["searchMatchType"]) {
  return entries.map((entry) => ({ ...entry, searchMatchType }));
}
