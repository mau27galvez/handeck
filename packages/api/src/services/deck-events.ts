import { Context, Effect, Layer } from "effect";
import { getClientSubscriptionToken } from "inngest/react";

import { deckGenerationChannel } from "../inngest/channels";
import { DECK_GENERATE_REQUESTED_EVENT } from "../inngest/events";
import { inngest } from "../inngest/inngest-client";
import { providerFailure } from "./errors";

const requestGeneration = (data: { deckId: string; templateId: string; userId: string }) =>
  Effect.tryPromise({
    try: () =>
      inngest.send({
        id: `deck:${data.deckId}:generate`,
        name: DECK_GENERATE_REQUESTED_EVENT,
        data,
      }),
    catch: providerFailure("inngest", "requestGeneration"),
  }).pipe(Effect.asVoid, Effect.withSpan("DeckEvents.requestGeneration"));

const createProgressToken = (deckId: string) =>
  Effect.tryPromise({
    try: () =>
      getClientSubscriptionToken(inngest, {
        channel: deckGenerationChannel(deckId),
        topics: ["progress"],
      }),
    catch: providerFailure("inngest", "createProgressToken"),
  }).pipe(Effect.withSpan("DeckEvents.createProgressToken"));

const deckEvents = { requestGeneration, createProgressToken };

export class DeckEvents extends Context.Service<DeckEvents, typeof deckEvents>()(
  "@handeck/api/DeckEvents",
) {
  static readonly layer = Layer.succeed(DeckEvents, deckEvents);
}
