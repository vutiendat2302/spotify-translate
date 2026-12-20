import { pinyin } from "pinyin-pro";

const HAN_CHAR_REGEX = /\p{Script=Han}/u;

export function containsChinese(text: string): boolean {
  return HAN_CHAR_REGEX.test(text);
}

/**
 * Convert a Chinese (or mixed Chinese + non-Chinese) lyric line into tone-marked Pinyin,
 * preserving punctuation and non-Chinese segments while using word-level polyphone context.
 */
export function toPinyin(text: string): string {
  const trimmed = text.trim();
  if (!trimmed || !containsChinese(trimmed)) {
    return "";
  }

  return pinyin(trimmed, {
    toneType: "symbol",
    nonZh: "consecutive",
    separator: " ",
  })
    .replace(/\s+([,.;:!?，。；：！？、》」』）】])/g, "$1")
    .replace(/([《「『（【])\s+/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}
