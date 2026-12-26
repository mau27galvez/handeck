import { Button } from "@handeck/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@handeck/ui/components/dialog";
import { Field, FieldLabel } from "@handeck/ui/components/field";
import { Input } from "@handeck/ui/components/input";
import { client, orpc } from "@/utils/orpc";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { toast } from "sonner";
import { useNavigate } from "@tanstack/react-router";
import { v4 } from "uuid";

type CreateTemplateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export default function CreateTemplateDialog({ open, onOpenChange }: CreateTemplateDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New template</DialogTitle>
          <DialogDescription>Name your new template.</DialogDescription>
        </DialogHeader>
        <CreateTemplateForm />
      </DialogContent>
    </Dialog>
  );
}

function CreateTemplateForm() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");

  async function createTemplate() {
    const id = v4();
    try {
      await client.template.create({ id, name: name.trim() });
      void queryClient.invalidateQueries({ queryKey: orpc.template.key() });
      toast.success("Template created");
      // Opening the template unmounts this page, and the dialog with it.
      await navigate({ to: "/templates/$id", params: { id } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong");
    }
  }

  return (
    <form action={createTemplate}>
      <div className="grid gap-4 py-1">
        <Field>
          <FieldLabel htmlFor="template-name">Name</FieldLabel>
          <Input
            id="template-name"
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Travel vocabulary"
          />
        </Field>
      </div>

      <DialogFooter className="mt-2">
        <DialogClose type="button">Cancel</DialogClose>
        <CreateButton disabled={!name.trim()} />
      </DialogFooter>
    </form>
  );
}

function CreateButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();

  return (
    <Button type="submit" disabled={disabled || pending} aria-busy={pending}>
      {pending ? "Creating…" : "Create"}
    </Button>
  );
}
