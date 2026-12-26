import { db } from "@handeck/db";
import { Context, Effect, Exit, Layer } from "effect";

import { DatabaseError } from "./errors";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type QueryClient = Pick<
  Transaction,
  "$count" | "delete" | "insert" | "query" | "select" | "update"
>;

const CurrentTransaction = Context.Reference<Transaction | undefined>(
  "@handeck/api/CurrentTransaction",
  { defaultValue: () => undefined },
);

/** Carries a failed Exit through Drizzle, which only rolls back when its callback throws. */
class Rollback<A, E> {
  constructor(readonly exit: Exit.Exit<A, E>) {}
}

const query = Effect.fnUntraced(function* <A>(
  operation: string,
  run: (client: QueryClient) => PromiseLike<A>,
) {
  const transaction = yield* CurrentTransaction;

  return yield* Effect.tryPromise({
    try: async () => await run(transaction ?? db),
    catch: (cause) => new DatabaseError({ operation, cause }),
  }).pipe(Effect.withSpan(operation));
});

/**
 * Every `Database` query inside `self` joins the transaction, so nothing is passed down.
 * Any failure rolls it back. A nested call is a savepoint.
 */
const withTransaction = Effect.fnUntraced(function* <A, E, R>(self: Effect.Effect<A, E, R>) {
  const context = yield* Effect.context<R>();
  const outer = yield* CurrentTransaction;

  const exit = yield* Effect.tryPromise({
    try: async (signal) => {
      try {
        return await (outer ?? db).transaction(async (transaction) => {
          const result = await Effect.runPromiseExitWith(context)(
            Effect.provideService(self, CurrentTransaction, transaction),
            { signal },
          );
          if (Exit.isFailure(result)) throw new Rollback(result);
          return result;
        });
      } catch (error) {
        if (error instanceof Rollback) return error.exit as Exit.Exit<A, E>;
        throw error;
      }
    },
    catch: (cause) => new DatabaseError({ operation: "transaction", cause }),
  }).pipe(Effect.withSpan("db.transaction"));

  return yield* exit;
});

/**
 * Effect access to the shared Promise-based Drizzle client.
 * Better Auth needs that client, and Drizzle only has its own Effect driver from 1.0.
 */
export class Database extends Context.Service<
  Database,
  { readonly query: typeof query; readonly withTransaction: typeof withTransaction }
>()("@handeck/api/Database") {
  static readonly layer = Layer.succeed(Database, { query, withTransaction });
}
