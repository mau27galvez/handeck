import { QueryBoundary } from "@/components/query-boundary";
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
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Package } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

type ImportVocabPackDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templateId: string;
};

type VocabPackListItem = {
  id: string;
  name: string;
  description?: string;
  wordCount: number;
};

function SelectableVocabPackRow({
  pack,
  selected,
  onToggle,
}: {
  pack: VocabPackListItem;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      className={cn(
        "flex items-start gap-3 border-b border-border px-4 py-3 last:border-b-0",
        "cursor-pointer hover:bg-muted/40",
        selected && "bg-muted/30",
      )}
      onClick={onToggle}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggle();
        }
      }}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Package className="size-4 shrink-0 text-muted-foreground" />
          <span className="font-medium">{pack.name}</span>
          <span className="text-xs text-muted-foreground">
            {pack.wordCount} {pack.wordCount === 1 ? "word" : "words"}
          </span>
        </div>
        {pack.description ? (
          <p className="mt-1 text-sm text-muted-foreground">{pack.description}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center" onClick={(e) => e.stopPropagation()}>
        <Checkbox
          checked={selected}
          aria-label={`Select ${pack.name}`}
          onCheckedChange={onToggle}
        />
      </div>
    </div>
  );
}

function VocabPackList({
  selectedPacks,
  onToggle,
}: {
  selectedPacks: VocabPackListItem[];
  onToggle: (pack: VocabPackListItem) => void;
}) {
  const { data: packs } = useSuspenseQuery(orpc.vocabPack.list.queryOptions());

  if (packs.length === 0) {
    return (
      <p className="py-12 text-center text-sm text-muted-foreground">
        No vocab packs are available yet.
      </p>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-card">
      {packs.map((pack) => (
        <SelectableVocabPackRow
          key={pack.id}
          pack={pack}
          selected={selectedPacks.some(({ id }) => id === pack.id)}
          onToggle={() => onToggle(pack)}
        />
      ))}
    </div>
  );
}

function showImportedToast(
  { added, requestedInsertsCount }: { added: number; requestedInsertsCount: number },
  packCount: number,
) {
  if (added > 0) {
    const words = added === 1 ? "1 word" : `${added} words`;
    toast.success(`Imported ${words} from vocab ${packCount === 1 ? "pack" : "packs"}`);
  } else if (requestedInsertsCount === 0) {
    toast.info("Selected packs have no words to import");
  } else {
    toast.info("All words from selected packs are already in this template");
  }
}

export default function ImportVocabPackDialog({
  open,
  onOpenChange,
  templateId,
}: ImportVocabPackDialogProps) {
  const queryClient = useQueryClient();
  const [pending, startTransition] = useTransition();
  const [selectedPacks, setSelectedPacks] = useState<VocabPackListItem[]>([]);

  function togglePack(pack: VocabPackListItem) {
    setSelectedPacks((current) =>
      current.some(({ id }) => id === pack.id)
        ? current.filter(({ id }) => id !== pack.id)
        : [...current, pack],
    );
  }

  function handleImport() {
    startTransition(async () => {
      try {
        const result = await client.vocabPack.importToTemplate({
          templateId,
          vocabPackIds: selectedPacks.map((pack) => pack.id),
        });
        void queryClient.invalidateQueries({ queryKey: orpc.template.key() });
        showImportedToast(result, selectedPacks.length);
        onOpenChange(false);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to import vocab pack");
      }
    });
  }

  const selectedCount = selectedPacks.length;
  const selectedWordCount = selectedPacks.reduce((sum, pack) => sum + pack.wordCount, 0);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) setSelectedPacks([]);
      }}
    >
      <DialogContent
        className="flex max-h-[min(85vh,700px)] w-full max-w-[min(640px,calc(100%-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(640px,calc(100%-2rem))]"
        showCloseButton={!pending}
      >
        <DialogHeader className="shrink-0 border-b px-6 py-5 text-left">
          <DialogTitle className="text-base font-semibold">Import vocab pack</DialogTitle>
          <DialogDescription>
            Select curated vocab packs to copy words into this template.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <QueryBoundary
            fallback={
              <p className="py-12 text-center text-sm text-muted-foreground">
                Loading vocab packs…
              </p>
            }
          >
            <VocabPackList selectedPacks={selectedPacks} onToggle={togglePack} />
          </QueryBoundary>
        </div>

        <DialogFooter className="shrink-0 border-t px-6 py-4">
          {selectedCount > 0 ? (
            <p className="mr-auto text-xs text-muted-foreground">
              {selectedCount} {selectedCount === 1 ? "pack" : "packs"} · up to {selectedWordCount}{" "}
              {selectedWordCount === 1 ? "word" : "words"}
            </p>
          ) : null}
          <DialogClose type="button" disabled={pending}>
            Cancel
          </DialogClose>
          <Button
            type="button"
            disabled={pending || selectedCount === 0}
            aria-busy={pending}
            onClick={handleImport}
          >
            {pending
              ? "Importing…"
              : selectedCount === 0
                ? "Import"
                : selectedCount === 1
                  ? "Import 1 pack"
                  : `Import ${selectedCount} packs`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
