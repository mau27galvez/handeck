import { TEMPLATE_WORDS_PANEL_ID } from "@/lib/template-placeholders";
import type { DictionaryEntry } from "@/components/dictionary/dictionary-entry-row";
import { client, orpc } from "@/utils/orpc";
import { Button } from "@handeck/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@handeck/ui/components/card";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Plus, Package, Sparkles, X } from "lucide-react";
import { startTransition, useOptimistic } from "react";
import { toast } from "sonner";

type TemplateWord = DictionaryEntry;

type TemplateWordsPanelProps = {
  templateId: string;
  onAddWords: () => void;
  onImportPack: () => void;
  onGenerate: () => void;
};

export default function TemplateWordsPanel({
  templateId,
  onAddWords,
  onImportPack,
  onGenerate,
}: TemplateWordsPanelProps) {
  const queryClient = useQueryClient();
  const { data } = useSuspenseQuery(orpc.template.getWords.queryOptions({ input: { templateId } }));
  const [words, removeOptimistically] = useOptimistic(data, (current, wordId: string) =>
    current.filter((word) => word.id !== wordId),
  );

  function removeWord(word: TemplateWord) {
    startTransition(async () => {
      removeOptimistically(word.id);
      try {
        await client.template.removeWordsFromTemplate({ templateId, wordIds: [word.id] });
        toast.success(`Removed ${word.simplifiedHanzi} from template`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to remove word");
      }
      // Awaited so the word stays hidden until the refetched list no longer has it.
      await queryClient.invalidateQueries({ queryKey: orpc.template.key() });
    });
  }

  return (
    <Card
      id={TEMPLATE_WORDS_PANEL_ID}
      className="flex h-full min-h-0 flex-col overflow-hidden scroll-mt-4"
    >
      <CardHeader className="shrink-0 border-b pb-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>Words</CardTitle>
            <CardDescription>Words included in this template.</CardDescription>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={onImportPack}
            >
              <Package className="size-4" />
              Import pack
            </Button>
            <Button type="button" size="sm" className="gap-1.5" onClick={onAddWords}>
              <Plus className="size-4" />
              Add words
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col gap-2 pt-4">
        {words.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center">
            <p className="text-sm text-muted-foreground">No words in this template yet.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={onAddWords}
            >
              <Plus className="size-4" />
              Add from dictionary
            </Button>
          </div>
        ) : (
          <>
            <ul className="min-h-0 flex-1 overflow-y-auto divide-y rounded-md border">
              {words.map((word) => (
                <li key={word.id} className="flex items-start justify-between gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-medium leading-tight">
                        {word.simplifiedHanzi}
                      </span>
                      <span className="text-sm text-muted-foreground">{word.diacriticPinyin}</span>
                    </div>
                    <span className="text-sm">{word.meaning}</span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${word.simplifiedHanzi} from template`}
                    onClick={() => removeWord(word)}
                  >
                    <X className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
      <CardFooter className="shrink-0 flex-row items-center justify-between gap-3 border-t">
        <p className="text-xs text-muted-foreground">
          {words.length} {words.length === 1 ? "word" : "words"}
        </p>
        <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={onGenerate}>
          <Sparkles className="size-4" />
          Generate
        </Button>
      </CardFooter>
    </Card>
  );
}
