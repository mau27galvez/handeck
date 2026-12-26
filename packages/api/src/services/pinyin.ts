import { Context, Effect, Layer } from "effect";

/**
 * The complete dictionary costs seconds and hundreds of MB to load, and only sentence
 * generation needs it. The first call loads it and later calls reuse it.
 */
const loadPinyinPro = Effect.promise(async () => {
  const [library, { default: completeDict }] = await Promise.all([
    import("pinyin-pro"),
    import("@pinyin-pro/data/complete"),
  ]);
  library.addDict(completeDict);

  return library;
});

export class Pinyin extends Context.Service<
  Pinyin,
  { readonly annotate: (sentences: string[]) => Effect.Effect<string[]> }
>()("@handeck/api/Pinyin") {
  static readonly layer = Layer.effect(
    Pinyin,
    Effect.gen(function* () {
      const pinyinPro = yield* Effect.cached(loadPinyinPro);

      return Pinyin.of({
        annotate: Effect.fn("Pinyin.annotate")(function* (sentences) {
          const { OutputFormat, segment } = yield* pinyinPro;

          return sentences.map((sentence) =>
            segment(sentence, { format: OutputFormat.PinyinString }),
          );
        }),
      });
    }),
  );
}
