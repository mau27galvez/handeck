import {
  DictionaryEntryRow,
  type DictionaryEntry,
} from "@/components/dictionary/dictionary-entry-row";
import { DictionarySearchInput } from "@/components/dictionary/dictionary-search-input";
import { DictionarySearchResults } from "@/components/dictionary/dictionary-search-results";
import { useDictionarySearch } from "@/components/dictionary/use-dictionary-search";
import { wordIdentityKey } from "@/lib/dictionary-search";
import { client, orpc } from "@/utils/orpc";
import { Button } from "@handeck/ui/components/button";
import { Checkbox } from "@handeck/ui/components/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@handeck/ui/components/dialog";
import { cn } from "@handeck/ui/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { useState, useTransition } from "react";
import { toast } from "sonner";

type AddWordsFromDictionaryDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templateId: string;
  existingWordKeys: Set<string>;
};

function SelectableDictionaryEntryRow({
  entry,
  searchQuery,
  selected,
  disabled,
  onToggle,
}: {
  entry: DictionaryEntry;
  searchQuery: string;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      className={cn(
        "flex items-center gap-3 border-b border-border px-4 last:border-b-0",
        disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-muted/40",
        selected && !disabled && "bg-muted/30",
      )}
      onClick={() => {
        if (!disabled) onToggle();
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggle();
        }
      }}
    >
      <div className="min-w-0 flex-1">
        <DictionaryEntryRow entry={entry} searchQuery={searchQuery} showAddToTemplate={false} />
      </div>
      <div className="flex shrink-0 items-center" onClick={(e) => e.stopPropagation()}>
        <Checkbox
          checked={disabled || selected}
          disabled={disabled}
          aria-label={`Select ${entry.simplifiedHanzi}`}
          onCheckedChange={() => {
            if (!disabled) onToggle();
          }}
        />
      </div>
    </div>
  );
}

function showAddedToast(added: number) {
  if (added === 0) {
    toast.info("Selected words are already in this template");
    return;
  }
  toast.success(`Added ${added === 1 ? "1 word" : `${added} words`} to template`);
}

export default function AddWordsFromDictionaryDialog({
  open,
  onOpenChange,
  templateId,
  existingWordKeys,
}: AddWordsFromDictionaryDialogProps) {
  const { search, setSearch, clearSearch, searchQuery, isStale } = useDictionarySearch();
  const queryClient = useQueryClient();
  const [pending, startTransition] = useTransition();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  function resetAfterClose(isOpen: boolean) {
    if (isOpen) return;
    setSelectedIds(new Set());
    clearSearch();
  }

  function toggleSelection(wordId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(wordId)) {
        next.delete(wordId);
      } else {
        next.add(wordId);
      }
      return next;
    });
  }

  function handleAddWords() {
    startTransition(async () => {
      try {
        const { added } = await client.template.addWordsToTemplate({
          templateId,
          wordIds: [...selectedIds],
        });

        void queryClient.invalidateQueries({ queryKey: orpc.template.key() });
        showAddedToast(added);
        onOpenChange(false);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to add words");
      }
    });
  }

  const selectedCount = selectedIds.size;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} onOpenChangeComplete={resetAfterClose}>
      <DialogContent
        className="flex max-h-[min(85vh,900px)] w-full max-w-[min(960px,calc(100%-2rem))] flex-col gap-0 overflow-hidden p-0 max-lg:h-[min(90vh,900px)] sm:max-w-[min(960px,calc(100%-2rem))]"
        showCloseButton={!pending}
      >
        <DialogHeader className="shrink-0 border-b px-6 py-5 text-left">
          <DialogTitle className="text-base font-semibold">Add words from dictionary</DialogTitle>
          <DialogDescription>
            Search the dictionary and select words to include in this template.
          </DialogDescription>
        </DialogHeader>

        <div className="shrink-0 border-b px-6 py-4">
          <DictionarySearchInput
            autoFocus
            value={search}
            onChange={setSearch}
            onClear={clearSearch}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <DictionarySearchResults
            searchQuery={searchQuery}
            isStale={isStale}
            renderEntry={(entry) => (
              <SelectableDictionaryEntryRow
                key={entry.id}
                entry={entry}
                searchQuery={searchQuery}
                selected={selectedIds.has(entry.id)}
                disabled={existingWordKeys.has(
                  wordIdentityKey(entry.simplifiedHanzi, entry.normalizedPinyin),
                )}
                onToggle={() => toggleSelection(entry.id)}
              />
            )}
          />
        </div>

        <DialogFooter className="shrink-0 border-t px-6 py-4">
          <DialogClose type="button" disabled={pending}>
            Cancel
          </DialogClose>
          <Button
            type="button"
            disabled={pending || selectedCount === 0}
            aria-busy={pending}
            onClick={handleAddWords}
          >
            {pending
              ? "Adding…"
              : selectedCount === 0
                ? "Add words"
                : selectedCount === 1
                  ? "Add 1 word"
                  : `Add ${selectedCount} words`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
