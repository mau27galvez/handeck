import { QueryBoundary } from "@/components/query-boundary";
import { client, orpc } from "@/utils/orpc";
import { Button } from "@handeck/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@handeck/ui/components/popover";
import { Spinner } from "@handeck/ui/components/spinner";
import { cn } from "@handeck/ui/lib/utils";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Check, ListPlus } from "lucide-react";
import { startTransition, useOptimistic, useState } from "react";
import { Link, useNavigate, useRouteContext } from "@tanstack/react-router";
import { toast } from "sonner";

import { Route as RootRoute } from "@/routes/__root";

type AddToTemplatePopoverProps = {
  wordId: string;
  hanzi: string;
};

export function AddToTemplatePopover({ wordId, hanzi }: AddToTemplatePopoverProps) {
  const navigate = useNavigate();
  const { isAuthenticated } = useRouteContext({ from: RootRoute.id });
  const [open, setOpen] = useState(false);

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen && !isAuthenticated) {
      void navigate({
        to: "/auth/$path",
        params: { path: "sign-in" },
        search: { redirectTo: "/dictionary" },
      });
      return;
    }
    setOpen(nextOpen);
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 shrink-0 gap-1.5 text-xs"
            aria-label={`Add ${hanzi} to template`}
          />
        }
      >
        <ListPlus className="size-3.5" />
        Add to template
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-0" side="bottom" sideOffset={6}>
        <PopoverHeader className="border-b border-border px-3 py-2.5">
          <PopoverTitle className="text-sm">Templates</PopoverTitle>
          <PopoverDescription>Add or remove this word from your templates.</PopoverDescription>
        </PopoverHeader>
        <div className="max-h-56 overflow-y-auto p-1">
          <QueryBoundary
            fallback={
              <p className="flex items-center justify-center gap-2 px-2 py-6 text-xs text-muted-foreground">
                <Spinner className="size-3.5" />
                Loading templates…
              </p>
            }
          >
            <TemplateChecklist wordId={wordId} />
          </QueryBoundary>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function TemplateChecklist({ wordId }: { wordId: string }) {
  const queryClient = useQueryClient();
  const { data } = useSuspenseQuery(
    orpc.template.listMembershipForWord.queryOptions({ input: { wordId } }),
  );
  // The update carries the new value, because React applies it again to the refetched list. "Flip the
  // current value" would undo the change there.
  const [templates, setIncludedOptimistically] = useOptimistic(
    data.map((template) => ({ ...template, isSaving: false })),
    (current, update: { templateId: string; included: boolean }) =>
      current.map((template) =>
        template.templateId === update.templateId
          ? { ...template, included: update.included, isSaving: true }
          : template,
      ),
  );

  function toggle({ templateId, name, included }: (typeof templates)[number]) {
    const successMessage = included ? `Removed from "${name}"` : `Added to "${name}"`;

    startTransition(async () => {
      setIncludedOptimistically({ templateId, included: !included });
      try {
        await client.template.toggleWordInTemplate({ templateId, wordId });
        toast.success(successMessage);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to update template");
      }
      // Awaited so the optimistic state lasts until the refetched list replaces it.
      await queryClient.invalidateQueries({ queryKey: orpc.template.key() });
    });
  }

  if (templates.length === 0) {
    return (
      <div className="px-2 py-4 text-center">
        <p className="text-xs text-muted-foreground">No templates yet.</p>
        <Button variant="link" size="sm" className="mt-1 h-auto p-0 text-xs" asChild>
          <Link to="/templates">Create a template</Link>
        </Button>
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-0.5">
      {templates.map((template) => (
        <li key={template.templateId}>
          <button
            type="button"
            disabled={template.isSaving}
            aria-busy={template.isSaving}
            aria-pressed={template.included}
            className={cn(
              "flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left text-xs outline-none transition-colors",
              "hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground",
              "disabled:pointer-events-none disabled:opacity-60",
            )}
            onClick={() => toggle(template)}
          >
            <span
              className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded-sm border",
                template.included
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-muted-foreground/40 bg-transparent",
              )}
              aria-hidden
            >
              {template.included ? <Check className="size-3" strokeWidth={3} /> : null}
            </span>
            <span className="min-w-0 flex-1 truncate">{template.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
