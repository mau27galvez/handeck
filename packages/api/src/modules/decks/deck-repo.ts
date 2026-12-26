import { type deckGenerationJobsTable, decksTable, type templatesTable } from "@handeck/db/schema";
import { and, desc, eq } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";

import { Database } from "../../services/database";
import type { DatabaseError } from "../../services/errors";

type Deck = typeof decksTable.$inferSelect;
type Template = typeof templatesTable.$inferSelect;
type DeckWithTemplate = Deck & { template: Template };
type DeckWithProgress = DeckWithTemplate & {
  generationJob: typeof deckGenerationJobsTable.$inferSelect | null;
};

export class DeckRepo extends Context.Service<
  DeckRepo,
  {
    readonly findOwned: (
      deckId: string,
      userId: string,
    ) => Effect.Effect<DeckWithTemplate | undefined, DatabaseError>;
    readonly listForUser: (userId: string) => Effect.Effect<DeckWithProgress[], DatabaseError>;
  }
>()("@handeck/api/DeckRepo") {
  static readonly layer = Layer.effect(
    DeckRepo,
    Effect.gen(function* () {
      const { query } = yield* Database;

      return DeckRepo.of({
        findOwned: (deckId, userId) =>
          query("DeckRepo.findOwned", (db) =>
            db.query.decksTable.findFirst({
              where: and(eq(decksTable.id, deckId), eq(decksTable.userId, userId)),
              with: { template: true },
            }),
          ),

        listForUser: (userId) =>
          query("DeckRepo.listForUser", (db) =>
            db.query.decksTable.findMany({
              where: eq(decksTable.userId, userId),
              orderBy: desc(decksTable.createdAt),
              with: { template: true, generationJob: true },
            }),
          ),
      });
    }),
  );
}
