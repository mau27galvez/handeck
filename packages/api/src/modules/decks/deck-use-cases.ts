import { Effect } from "effect";

import { DeckEvents } from "../../services/deck-events";
import {
  DeckStorage,
  getDeckDownloadFilename,
  getDeckObjectKey,
} from "../../services/deck-storage";
import { ConflictError, NotFoundError } from "../../services/errors";
import { toDeckGenerationProgressPayload } from "./deck-progress";
import { DeckRepo } from "./deck-repo";

type OwnedDeck = { deckId: string; userId: string };

const getOwnedDeck = Effect.fn("getOwnedDeck")(function* ({ deckId, userId }: OwnedDeck) {
  const decks = yield* DeckRepo;
  const deck = yield* decks.findOwned(deckId, userId);

  if (!deck) return yield* new NotFoundError({ resource: "Deck", id: deckId });
  return deck;
});

export const listDecks = Effect.fn("listDecks")(function* (userId: string) {
  const deckRepo = yield* DeckRepo;
  const decks = yield* deckRepo.listForUser(userId);

  return decks.map((deck) => {
    const { progress } = toDeckGenerationProgressPayload({
      deckId: deck.id,
      status: deck.status,
      sentenceBatchTotal: deck.generationJob?.sentenceBatchTotal ?? 0,
      sentenceBatchCompleted: deck.generationJob?.sentenceBatchCompleted ?? 0,
      sentenceAudioTotal: deck.generationJob?.sentenceAudioTotal ?? 0,
      sentenceAudioCompleted: deck.generationJob?.sentenceAudioCompleted ?? 0,
      wordAudioTotal: deck.generationJob?.wordAudioTotal ?? 0,
      wordAudioCompleted: deck.generationJob?.wordAudioCompleted ?? 0,
      error: deck.error,
      updatedAt: deck.generationJob?.updatedAt ?? deck.updatedAt,
    });

    return {
      id: deck.id,
      templateId: deck.templateId,
      templateName: deck.template.name,
      createdAt: deck.createdAt,
      status: deck.status,
      error: deck.error,
      progress,
    };
  });
});

export const createDeckProgressToken = Effect.fn("createDeckProgressToken")(function* (
  input: OwnedDeck,
) {
  yield* getOwnedDeck(input);

  const events = yield* DeckEvents;
  return yield* events.createProgressToken(input.deckId);
});

export const getDeckDownloadUrl = Effect.fn("getDeckDownloadUrl")(function* (input: OwnedDeck) {
  const deck = yield* getOwnedDeck(input);

  if (deck.status !== "completed") {
    return yield* new ConflictError({ message: "Deck is still generating" });
  }

  const storage = yield* DeckStorage;
  return yield* storage.getDownloadUrl(
    getDeckObjectKey(input.userId, deck.id),
    getDeckDownloadFilename(deck.template.name),
  );
});
