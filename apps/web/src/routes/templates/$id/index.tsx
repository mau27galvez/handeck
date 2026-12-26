import { wordIdentityKey } from "@/lib/dictionary-search";
import { requireAuth } from "@/lib/route-auth";
import { Button } from "@handeck/ui/components/button";
import { ORPCError } from "@orpc/client";
import { createFileRoute, Link, Navigate, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import AddWordsFromDictionaryDialog from "./-add-words-from-dictionary-dialog";
import DeleteTemplateDialog from "./-delete-template-dialog";
import GenerateDeckDialog from "./-generate-deck-dialog";
import ImportVocabPackDialog from "./-import-vocab-pack-dialog";
import TemplateEmptyPanel from "./-template-empty-panel";
import TemplateWordsPanel from "./-template-words-panel";

export const Route = createFileRoute("/templates/$id/")({
  beforeLoad: requireAuth,
  loader: async ({ context, params }) => {
    const input = { templateId: params.id };
    let template;
    try {
      [template] = await Promise.all([
        context.queryClient.query(
          context.orpc.template.getById.queryOptions({ input, staleTime: "static" }),
        ),
        context.queryClient.query(
          context.orpc.template.getWords.queryOptions({ input, staleTime: "static" }),
        ),
      ]);
    } catch (error) {
      if (error instanceof ORPCError && ["BAD_REQUEST", "NOT_FOUND"].includes(error.code)) {
        throw notFound();
      }
      throw error;
    }
    if (template == null) throw notFound();
    return { templateId: params.id };
  },
  component: TemplateDetail,
});

function TemplateDetail() {
  const { orpc } = Route.useRouteContext();
  const { templateId } = Route.useLoaderData();
  const input = { templateId };
  const { data: template } = useSuspenseQuery(orpc.template.getById.queryOptions({ input }));
  const { data: words } = useSuspenseQuery(orpc.template.getWords.queryOptions({ input }));
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [addWordsOpen, setAddWordsOpen] = useState(false);
  const [importPackOpen, setImportPackOpen] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);

  if (template === null) {
    return <Navigate to="/templates" replace />;
  }

  const existingWordKeys = new Set(
    words.map((word) => wordIdentityKey(word.simplifiedHanzi, word.normalizedPinyin)),
  );

  return (
    <div className="flex h-full min-h-0 flex-col px-4 pb-12 pt-4 md:px-12 lg:px-24 xl:px-32">
      <div className="mb-8 flex shrink-0 items-center justify-between gap-4">
        <Button variant="ghost" size="sm" className="-ml-2 gap-1.5" asChild>
          <Link to="/templates">
            <ArrowLeft className="size-4" />
            All templates
          </Link>
        </Button>
        <Button variant="outline" size="sm" type="button" onClick={() => setDeleteOpen(true)}>
          Delete
        </Button>
      </div>

      <header className="mb-6 shrink-0">
        <h1 className="text-2xl font-bold md:text-3xl lg:text-4xl">{template.name}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Manage the words included in this template.
        </p>
      </header>

      <div className="grid min-h-0 flex-1 *:min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-4 lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)] lg:gap-6">
        <TemplateEmptyPanel />
        <TemplateWordsPanel
          templateId={templateId}
          onAddWords={() => setAddWordsOpen(true)}
          onImportPack={() => setImportPackOpen(true)}
          onGenerate={() => setGenerateOpen(true)}
        />
      </div>

      <DeleteTemplateDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        templateId={templateId}
        templateName={template.name}
      />
      <AddWordsFromDictionaryDialog
        open={addWordsOpen}
        onOpenChange={setAddWordsOpen}
        templateId={templateId}
        existingWordKeys={existingWordKeys}
      />
      <ImportVocabPackDialog
        open={importPackOpen}
        onOpenChange={setImportPackOpen}
        templateId={templateId}
      />
      <GenerateDeckDialog
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        templateId={templateId}
        templateName={template.name}
        wordCount={words.length}
      />
    </div>
  );
}
