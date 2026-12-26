import { GoogleGenAI } from "@google/genai";
import { env } from "@handeck/env/server";
import { Context, Effect, Layer } from "effect";

import { pcmToWav } from "../utils";
import { ProviderError, providerFailure } from "./errors";

const TTS_MODEL = "gemini-3.1-flash-tts-preview";
const TTS_VOICE = "Kore";

export class SpeechSynthesizer extends Context.Service<
  SpeechSynthesizer,
  {
    readonly speakWord: (word: {
      hanzi: string;
      numberedPinyin: string;
    }) => Effect.Effect<Buffer, ProviderError>;
    readonly speakSentence: (hanzi: string) => Effect.Effect<Buffer, ProviderError>;
  }
>()("@handeck/api/SpeechSynthesizer") {
  static readonly layer = Layer.sync(SpeechSynthesizer, () => {
    const client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });

    const synthesize = Effect.fn("SpeechSynthesizer.synthesize")(function* (input: string) {
      const interaction = yield* Effect.tryPromise({
        try: () =>
          client.interactions.create({
            model: TTS_MODEL,
            input,
            response_format: { type: "audio" },
            generation_config: {
              speech_config: [{ voice: TTS_VOICE }],
            },
          }),
        catch: providerFailure("gemini", "synthesize"),
      });

      const audioData = interaction.output_audio?.data;
      if (!audioData) {
        return yield* new ProviderError({
          provider: "gemini",
          operation: "synthesize",
          message: "No audio data from Gemini",
        });
      }

      return pcmToWav(Buffer.from(audioData, "base64"));
    });

    return SpeechSynthesizer.of({
      speakWord: ({ hanzi, numberedPinyin }) =>
        synthesize(`
    ## Context:
    This is a Chinese language learning flashcard. Read the word in clear, standard Mandarin for a learner.
    Add some space at the beginning and at the end so the pronunciation can be clearly heard from start to finish.

    ## Pronunciation guide:
    Follow this numbered pinyin exactly for tone and reading. For polyphonic characters, use this pronunciation (e.g. xing2 vs xing4), not another common reading.

    ${numberedPinyin}

    ## Transcript:
    ${hanzi}
    `),

      speakSentence: (hanzi) =>
        synthesize(`
    ## Context:
    This is a Chinese language learning flashcard. Read the full sentence in clear, standard Mandarin for a learner.
    Add some space at the beginning and at the end so the pronunciation can be clearly heard from start to finish.
    Read naturally and evenly, at a pace suitable for language learners.

    ## Transcript:
    ${hanzi}
    `),
    });
  });
}
