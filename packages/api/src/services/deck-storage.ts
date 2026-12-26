import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "@handeck/env/server";
import { Context, Effect, Layer } from "effect";

import { ProviderError, providerFailure } from "./errors";

const DOWNLOAD_URL_EXPIRES_IN_SECONDS = 60 * 5;

export function getDeckObjectKey(userId: string, deckId: string) {
  return `${env.S3_KEY_PREFIX}/decks/${userId}/${deckId}.apkg`;
}

export function getWordAudioObjectKey(wordId: string) {
  return `${env.S3_KEY_PREFIX}/word-audios/${wordId}.wav`;
}

export function getSentenceAudioObjectKey(sentenceId: string) {
  return `${env.S3_KEY_PREFIX}/sentence-audios/${sentenceId}.wav`;
}

// this deserves a better implementation in the future
export function getDeckDownloadFilename(templateName: string) {
  const sanitized = templateName
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-");

  return `${sanitized || "deck"}.apkg`;
}

export class DeckStorage extends Context.Service<
  DeckStorage,
  {
    readonly getDownloadUrl: (
      objectKey: string,
      filename: string,
    ) => Effect.Effect<string, ProviderError>;
    readonly uploadDeck: (objectKey: string, body: Buffer) => Effect.Effect<void, ProviderError>;
    readonly uploadAudio: (objectKey: string, body: Buffer) => Effect.Effect<void, ProviderError>;
    readonly download: (objectKey: string) => Effect.Effect<Uint8Array, ProviderError>;
  }
>()("@handeck/api/DeckStorage") {
  static readonly layer = Layer.sync(DeckStorage, () => {
    const client = new S3Client({
      region: env.S3_REGION,
      credentials: {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      },
      ...(env.S3_ENDPOINT
        ? { endpoint: env.S3_ENDPOINT, forcePathStyle: env.S3_FORCE_PATH_STYLE }
        : {}),
    });

    const upload = (objectKey: string, body: Buffer, contentType: string) =>
      Effect.tryPromise({
        try: (abortSignal) =>
          client.send(
            new PutObjectCommand({
              Bucket: env.S3_BUCKET,
              Key: objectKey,
              Body: body,
              ContentType: contentType,
            }),
            { abortSignal },
          ),
        catch: providerFailure("s3", "upload"),
      }).pipe(Effect.asVoid, Effect.withSpan("DeckStorage.upload"));

    return DeckStorage.of({
      getDownloadUrl: (objectKey, filename) =>
        Effect.tryPromise({
          try: () =>
            getSignedUrl(
              client,
              new GetObjectCommand({
                Bucket: env.S3_BUCKET,
                Key: objectKey,
                ResponseContentDisposition: `attachment; filename="${filename}"`,
              }),
              { expiresIn: DOWNLOAD_URL_EXPIRES_IN_SECONDS },
            ),
          catch: providerFailure("s3", "getDownloadUrl"),
        }),

      uploadDeck: (objectKey, body) => upload(objectKey, body, "application/octet-stream"),

      uploadAudio: (objectKey, body) => upload(objectKey, body, "audio/wav"),

      download: Effect.fn("DeckStorage.download")(function* (objectKey) {
        const body = yield* Effect.tryPromise({
          try: async (abortSignal) => {
            const response = await client.send(
              new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: objectKey }),
              { abortSignal },
            );
            return await response.Body?.transformToByteArray();
          },
          catch: providerFailure("s3", "download"),
        });

        if (!body) {
          return yield* new ProviderError({
            provider: "s3",
            operation: "download",
            message: `S3 object not found: ${objectKey}`,
          });
        }

        return body;
      }),
    });
  });
}
