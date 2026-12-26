import { fileToBase64 } from "@better-auth-ui/core";
import { useAuth, useSession, useUpdateUser } from "@better-auth-ui/react";
import { Trash2, Upload } from "lucide-react";
import { type ChangeEvent, useRef, useTransition } from "react";
import { toast } from "sonner";
import { UserAvatar } from "@handeck/ui/components/auth/user/user-avatar";
import { Button } from "@handeck/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@handeck/ui/components/dropdown-menu";
import { Field } from "@handeck/ui/components/field";
import { Label } from "@handeck/ui/components/label";
import { Spinner } from "@handeck/ui/components/spinner";

export type ChangeAvatarProps = {
  className?: string;
};

async function createImage(file: File, avatar: ReturnType<typeof useAuth>["avatar"]) {
  const resized = (await avatar.resize?.(file, avatar.size, avatar.extension)) || file;
  return (await avatar.upload?.(resized)) || (await fileToBase64(resized));
}

export function ChangeAvatar({ className }: ChangeAvatarProps) {
  const { authClient, localization, avatar } = useAuth();
  const { data: session } = useSession(authClient);

  const { mutateAsync: updateUser } = useUpdateUser(authClient);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isPending, startTransition] = useTransition();

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    e.target.value = "";

    startTransition(async () => {
      let image: string;
      try {
        image = await createImage(file, avatar);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error));
        return;
      }

      await saveImage(image, localization.settings.avatarChangedSuccess);
    });
  }

  function handleDelete() {
    const currentImage = session?.user.image;

    startTransition(async () => {
      const isSaved = await saveImage(null, localization.settings.avatarDeletedSuccess);
      if (!isSaved || !currentImage || !avatar.delete) return;

      try {
        await avatar.delete(currentImage);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error));
      }
    });
  }

  async function saveImage(image: string | null, successMessage: string) {
    try {
      await updateUser({ image });
    } catch {
      // `ErrorToaster` already shows failed auth mutations.
      return false;
    }
    toast.success(successMessage);
    return true;
  }

  return (
    <Field className={className}>
      <Label>{localization.settings.avatar}</Label>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      <div className="flex items-center gap-4">
        <Button
          type="button"
          variant="ghost"
          className="p-0 h-auto w-auto rounded-full"
          disabled={isPending}
          onClick={() => fileInputRef.current?.click()}
        >
          <UserAvatar className="size-12" isPending={isPending} />
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="secondary" size="sm" disabled={!session || isPending} />}
          >
            {isPending && <Spinner />}
            {localization.settings.changeAvatar}
          </DropdownMenuTrigger>

          <DropdownMenuContent className="min-w-fit">
            <DropdownMenuItem onClick={() => fileInputRef.current?.click()}>
              <Upload className="text-muted-foreground" />

              {localization.settings.uploadAvatar}
            </DropdownMenuItem>

            <DropdownMenuItem
              variant="destructive"
              disabled={!session?.user.image}
              onClick={handleDelete}
            >
              <Trash2 />

              {localization.settings.deleteAvatar}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </Field>
  );
}
