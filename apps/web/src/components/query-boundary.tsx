import { Button } from "@handeck/ui/components/button";
import { useQueryErrorResetBoundary } from "@tanstack/react-query";
import { CatchBoundary, type ErrorComponentProps } from "@tanstack/react-router";
import { type ReactNode, Suspense } from "react";

/**
 * Shows `fallback` while a suspense query below it loads, and a retry message when the query fails.
 * Without it, the failure would replace the whole route. Changing `resetKey` clears the failure.
 */
export function QueryBoundary({
  children,
  fallback,
  resetKey = "",
}: {
  children: ReactNode;
  fallback: ReactNode;
  resetKey?: string;
}) {
  return (
    <CatchBoundary getResetKey={() => resetKey} errorComponent={QueryError}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </CatchBoundary>
  );
}

function QueryError({ error, reset }: ErrorComponentProps) {
  const queryErrors = useQueryErrorResetBoundary();

  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-2 py-6 text-center">
      <p className="text-sm text-muted-foreground">
        {error instanceof Error ? error.message : "Something went wrong"}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          queryErrors.reset();
          reset();
        }}
      >
        Try again
      </Button>
    </div>
  );
}
