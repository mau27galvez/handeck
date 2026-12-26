import { authMutationKeys } from "@better-auth-ui/core";
import { useQueryClient } from "@tanstack/react-query";
import type { BetterFetchError } from "better-auth/react";
import { useEffect } from "react";
import { toast } from "sonner";

export function ErrorToaster() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const queryCache = queryClient.getQueryCache();
    const previousOnError = queryCache.config.onError;

    queryCache.config.onError = (error, query) => {
      const message = (error as BetterFetchError).error?.message;
      if (message) toast.error(message);
      else previousOnError?.(error, query);
    };

    queryClient.setMutationDefaults(authMutationKeys.all, {
      onError: (error) => {
        toast.error((error as BetterFetchError)?.error?.message || error.message);
      },
    });

    return () => {
      queryCache.config.onError = previousOnError;
    };
  }, [queryClient]);

  return null;
}
