import { z } from "zod";

import { protectedProcedure } from "../../index";
import { runApi } from "../../services/runtime";
import { requestDeckGeneration } from "../deck-generation/request-deck-generation";
import { createDeckProgressToken, getDeckDownloadUrl, listDecks } from "./deck-use-cases";

const deckInputSchema = z.object({ deckId: z.uuid() });

export const deckRouter = {
  listForCurrentUser: protectedProcedure.handler(({ context }) =>
    runApi(listDecks(context.session.user.id)),
  ),

  buildFromTemplate: protectedProcedure
    .input(z.object({ deckId: z.uuid(), templateId: z.uuid() }))
    .handler(({ input, context }) =>
      runApi(requestDeckGeneration({ ...input, user: context.session.user })),
    ),

  getProgressSubscriptionToken: protectedProcedure
    .input(deckInputSchema)
    .handler(({ input, context }) =>
      runApi(createDeckProgressToken({ ...input, userId: context.session.user.id })),
    ),

  getDownloadUrl: protectedProcedure
    .input(deckInputSchema)
    .handler(({ input, context }) =>
      runApi(getDeckDownloadUrl({ ...input, userId: context.session.user.id })),
    ),
};
