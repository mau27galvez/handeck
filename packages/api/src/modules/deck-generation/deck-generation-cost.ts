export const SENTENCE_BATCH_SIZE = 10;

type BilledItems = {
  sentenceCount: number;
  sentenceAudioCount: number;
  wordAudioCount: number;
};

/** One Kuai per sentence, sentence audio and word audio. */
export function getDeckGenerationCost(items: BilledItems) {
  return {
    ...items,
    total: items.sentenceCount + items.sentenceAudioCount + items.wordAudioCount,
  };
}
