import { Schema } from "effect";

export class NotFoundError extends Schema.TaggedError<
  NotFoundError,
  { readonly brand: unique symbol }
>()("NotFoundError", {
  resource: Schema.String,
  id: Schema.String,
}) {
  override get message() {
    return `${this.resource} not found`;
  }
}

export class ValidationError extends Schema.TaggedError<
  ValidationError,
  { readonly brand: unique symbol }
>()("ValidationError", {
  field: Schema.String,
  message: Schema.String,
}) {}

export class ConflictError extends Schema.TaggedError<
  ConflictError,
  { readonly brand: unique symbol }
>()("ConflictError", {
  message: Schema.String,
}) {}

export class ImportTokenError extends Schema.TaggedError<
  ImportTokenError,
  { readonly brand: unique symbol }
>()("ImportTokenError", {
  message: Schema.String,
}) {}

export class InsufficientKuaisError extends Schema.TaggedError<
  InsufficientKuaisError,
  { readonly brand: unique symbol }
>()("InsufficientKuaisError", {
  required: Schema.Finite,
  balance: Schema.Finite,
}) {
  override get message() {
    return `Not enough Kuais. This generation costs ${this.required} Kuais, but you have ${this.balance}.`;
  }
}

export class DatabaseError extends Schema.TaggedError<
  DatabaseError,
  { readonly brand: unique symbol }
>()("DatabaseError", {
  operation: Schema.String,
  cause: Schema.Unknown,
}) {
  override get message() {
    return `Database operation failed: ${this.operation}`;
  }
}

/** A call to a service we do not run failed, or it returned something we cannot use. */
export class ProviderError extends Schema.TaggedError<
  ProviderError,
  { readonly brand: unique symbol }
>()("ProviderError", {
  provider: Schema.Literals(["dodo", "gemini", "inngest", "openrouter", "s3"]),
  operation: Schema.String,
  message: Schema.String,
  cause: Schema.optional(Schema.Unknown),
}) {}

/** Stored data is in a state the code should never produce. Raise it with `Effect.die`. */
export class InvariantViolation extends Schema.TaggedError<
  InvariantViolation,
  { readonly brand: unique symbol }
>()("InvariantViolation", {
  message: Schema.String,
}) {}

export const providerFailure =
  (provider: ProviderError["provider"], operation: string) => (cause: unknown) =>
    new ProviderError({
      provider,
      operation,
      message: cause instanceof Error ? cause.message : `${provider} ${operation} failed`,
      cause,
    });
