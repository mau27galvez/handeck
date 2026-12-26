import { QueryBoundary } from "@/components/query-boundary";
import { DICTIONARY_SEARCH_LIMIT } from "@/lib/dictionary-search";
import { orpc } from "@/utils/orpc";
import { cn } from "@handeck/ui/lib/utils";
import { useSuspenseQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import type { DictionaryEntry } from "./dictionary-entry-row";

type DictionarySearchResultsProps = {
  searchQuery: string;
  isStale: boolean;
  renderEntry: (entry: DictionaryEntry) => ReactNode;
  className?: string;
};

export function DictionarySearchResults({
  searchQuery,
  isStale,
  renderEntry,
  className,
}: DictionarySearchResultsProps) {
  if (!searchQuery) {
    return <SearchMessage>Start typing to search the dictionary...</SearchMessage>;
  }

  return (
    <QueryBoundary
      resetKey={searchQuery}
      fallback={<SearchMessage>Searching dictionary...</SearchMessage>}
    >
      <div aria-busy={isStale} className={cn("transition-opacity", isStale && "opacity-60")}>
        <Entries searchQuery={searchQuery} renderEntry={renderEntry} className={className} />
      </div>
    </QueryBoundary>
  );
}

function Entries({
  searchQuery,
  renderEntry,
  className,
}: Omit<DictionarySearchResultsProps, "isStale">) {
  const { data: entries } = useSuspenseQuery(
    orpc.word.search.queryOptions({
      input: { query: searchQuery, limit: DICTIONARY_SEARCH_LIMIT },
    }),
  );

  if (entries.length === 0) {
    return <SearchMessage>No entries match your search.</SearchMessage>;
  }

  return (
    <div className={cn("rounded-lg border border-border bg-card", className)}>
      {entries.map(renderEntry)}
    </div>
  );
}

function SearchMessage({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-muted-foreground sm:text-base">{children}</p>;
}
