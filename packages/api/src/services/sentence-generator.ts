import { env } from "@handeck/env/server";
import { OpenRouter } from "@openrouter/sdk";
import { Context, Effect, Layer } from "effect";
import z from "zod";

import { ProviderError, providerFailure } from "./errors";

const SENTENCE_GENERATION_PREFERRED_MAX_CHARS = 25;
const SENTENCE_GENERATION_PREFERRED_MAX_PUNCTUATION_MARKS = 1;
const REQUEST_TIMEOUT_MS = 120_000;
const OPENROUTER_MODEL = "deepseek/deepseek-v4-flash";

const SYSTEM_PROMPT = `You generate natural Mandarin Chinese sentences for foreign students learning Chinese. Use short sentences: ${SENTENCE_GENERATION_PREFERRED_MAX_CHARS} characters or fewer, with at most ${SENTENCE_GENERATION_PREFERRED_MAX_PUNCTUATION_MARKS} punctuation mark. Avoid long or compound sentences, clauses joined by commas, lists, semicolons, and conjunction-heavy phrasing. Prefer one clear action or state. Prefer standard, clear, and slightly formal Chinese over slang, dialect, or overly casual phrasing. Avoid generic textbook sentences and very common facts unless they are the most natural choice. Vary sentence structure, setting, verb choice, and perspective across generations. Every generated Chinese sentence must contain the provided word exactly. For each sentence, also provide a natural English translation. Return only JSON matching the provided schema.`;

const generationResponseSchema = z.object({
  words: z.array(
    z.object({
      word: z.string(),
      sentence: z.string(),
      translation: z.string(),
    }),
  ),
});

type GeneratedSentence = { sentence: string; translation: string };

export class SentenceGenerator extends Context.Service<
  SentenceGenerator,
  {
    /** The result is keyed by word. A word the model skipped has no entry. */
    readonly generate: (
      words: string[],
    ) => Effect.Effect<ReadonlyMap<string, GeneratedSentence>, ProviderError>;
  }
>()("@handeck/api/SentenceGenerator") {
  static readonly layer = Layer.sync(SentenceGenerator, () => {
    // Inngest retries the whole step. The SDK default would retry 5XX responses for up to an hour.
    const client = new OpenRouter({
      apiKey: env.OPENROUTER_API_KEY,
      retryConfig: { strategy: "none" },
      timeoutMs: REQUEST_TIMEOUT_MS,
    });

    return SentenceGenerator.of({
      generate: Effect.fn("SentenceGenerator.generate")(function* (words) {
        const response = yield* Effect.tryPromise({
          try: () =>
            client.chat.send({
              chatRequest: {
                model: OPENROUTER_MODEL,
                responseFormat: {
                  type: "json_schema",
                  jsonSchema: {
                    name: "chinese_sentence_batch",
                    strict: true,
                    schema: generationResponseSchema.toJSONSchema(),
                  },
                },
                messages: [
                  { role: "system", content: SYSTEM_PROMPT },
                  { role: "user", content: JSON.stringify(words) },
                ],
              },
            }),
          catch: providerFailure("openrouter", "generate"),
        });

        const content = response.choices[0]?.message?.content;
        if (!content) {
          return yield* new ProviderError({
            provider: "openrouter",
            operation: "generate",
            message: "No response from OpenRouter",
          });
        }

        const parsed = yield* Effect.try({
          try: () => generationResponseSchema.parse(JSON.parse(content)),
          catch: providerFailure("openrouter", "parse"),
        });

        return new Map(
          parsed.words.map((word) => [
            word.word.trim(),
            { sentence: word.sentence.trim(), translation: word.translation.trim() },
          ]),
        );
      }),
    });
  });
}
