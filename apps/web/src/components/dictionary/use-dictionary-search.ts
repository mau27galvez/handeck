import { DICTIONARY_SEARCH_DEBOUNCE_MS } from "@/lib/dictionary-search";
import { useDeferredValue, useRef, useState } from "react";

/**
 * `search` is the input's text. `searchQuery` follows it once the user pauses and the new results
 * have loaded, so the previous results stay on screen until then. `isStale` is true in between.
 */
export function useDictionarySearch() {
  const [search, setSearchText] = useState("");
  const [query, setQuery] = useState("");
  const searchQuery = useDeferredValue(query);
  const debounceTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  function setSearch(value: string) {
    setSearchText(value);
    clearTimeout(debounceTimer.current);

    const nextQuery = value.trim();
    if (nextQuery) {
      debounceTimer.current = setTimeout(() => setQuery(nextQuery), DICTIONARY_SEARCH_DEBOUNCE_MS);
    } else {
      setQuery("");
    }
  }

  return {
    search,
    setSearch,
    clearSearch: () => setSearch(""),
    searchQuery,
    isStale: search.trim() !== searchQuery,
  };
}
