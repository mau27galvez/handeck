import { ORPCError } from "@orpc/server";
import type { Effect } from "effect";
import { Cause, Exit, Layer, ManagedRuntime, Option } from "effect";

import { DeckGenerationRepo } from "../modules/deck-generation/deck-generation-repo";
import { DeckRepo } from "../modules/decks/deck-repo";
import { TemplateRepo } from "../modules/templates/template-repo";
import { VocabPackRepo } from "../modules/vocab-packs/vocab-pack-repo";
import { WordRepo } from "../modules/words/word-repo";
import { Database } from "./database";
import { DeckEvents } from "./deck-events";
import { DeckStorage } from "./deck-storage";
import type {
  ConflictError,
  DatabaseError,
  ImportTokenError,
  InsufficientKuaisError,
  NotFoundError,
  ProviderError,
  ValidationError,
} from "./errors";
import { KuaiAccounts } from "./kuai-accounts";
import { Pinyin } from "./pinyin";
import { SentenceGenerator } from "./sentence-generator";
import { SpeechSynthesizer } from "./speech-synthesizer";

type AppError =
  | ConflictError
  | DatabaseError
  | ImportTokenError
  | InsufficientKuaisError
  | NotFoundError
  | ProviderError
  | ValidationError;

const repositoriesLayer = Layer.mergeAll(
  DeckGenerationRepo.layer,
  DeckRepo.layer,
  TemplateRepo.layer,
  VocabPackRepo.layer,
  WordRepo.layer,
);

const appLayer = Layer.mergeAll(
  repositoriesLayer,
  DeckEvents.layer,
  DeckStorage.layer,
  KuaiAccounts.layer,
  Pinyin.layer,
  SentenceGenerator.layer,
  SpeechSynthesizer.layer,
).pipe(Layer.provideMerge(Database.layer));

type AppServices = Layer.Success<typeof appLayer>;

const runtime = ManagedRuntime.make(appLayer);

const toORPCError = (error: AppError) => {
  switch (error._tag) {
    case "ValidationError":
      return new ORPCError("BAD_REQUEST", { message: error.message, cause: error });
    case "ImportTokenError":
      return new ORPCError("FORBIDDEN", { message: error.message, cause: error });
    case "InsufficientKuaisError":
      return new ORPCError("PAYMENT_REQUIRED", { message: error.message, cause: error });
    case "NotFoundError":
      return new ORPCError("NOT_FOUND", { message: error.message, cause: error });
    case "ConflictError":
      return new ORPCError("CONFLICT", { message: error.message, cause: error });
    case "DatabaseError":
    case "ProviderError":
      return unexpectedError(error);
  }
};

/** Hides the details from the client. The RPC route logs the cause. */
const unexpectedError = (cause: unknown) =>
  new ORPCError("INTERNAL_SERVER_ERROR", {
    message: "Something went wrong. Please try again.",
    cause,
  });

/** Runs a use case for an oRPC handler. Its errors reach the client as `ORPCError`s. */
export const runApi = async <A>(program: Effect.Effect<A, AppError, AppServices>) => {
  const exit = await runtime.runPromiseExit(program);
  if (Exit.isSuccess(exit)) return exit.value;

  const failure = Cause.findErrorOption(exit.cause);
  throw Option.isSome(failure)
    ? toORPCError(failure.value)
    : unexpectedError(Cause.squash(exit.cause));
};

/** Runs a use case inside `step.run`. It throws the original error, so Inngest retries the step. */
export const runStep = async <A>(program: Effect.Effect<A, AppError, AppServices>) => {
  const exit = await runtime.runPromiseExit(program);
  if (Exit.isSuccess(exit)) return exit.value;

  throw Cause.squash(exit.cause);
};
