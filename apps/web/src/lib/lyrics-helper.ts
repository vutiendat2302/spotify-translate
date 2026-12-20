import { toPinyin } from "@spotify-translate/romanization";
import type { OriginalLyricLine, TargetLanguage } from "./api-client";

export type DetectedLang = "vi" | "en" | "zh" | "other";

const HAN_REGEX = /\p{Script=Han}/gu;
const VIET_REGEX =
  /[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵÀÁẢÃẠẰẮẲẴẶẦẤẨẪẬÈÉẺẼẸỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌỒỐỔỖỘỜỚỞỠỢÙÚỦŨỤỪỨỬỮỰỲÝỶỸỴ]/gu;
const LATIN_REGEX = /[a-zA-Z]/g;
const LRC_TAG_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_META_REGEX = /^\[(ti|ar|al|by|offset|length|re|ve|au|la):.*\]$/i;

export function detectLanguageFromLines(lines: readonly OriginalLyricLine[]): DetectedLang {
  const joined = lines.map((line) => line.text).join(" ").trim();
  if (!joined) return "other";

  const han = joined.match(HAN_REGEX)?.length ?? 0;
  const viet = joined.match(VIET_REGEX)?.length ?? 0;
  const latin = joined.match(LATIN_REGEX)?.length ?? 0;
  const total = han + viet + latin;
  if (total === 0) return "other";

  if (han >= 3 && han / total >= 0.25) return "zh";
  if (viet >= 2 && viet / (viet + latin) >= 0.04) return "vi";
  if (latin >= 3 && latin / total >= 0.5) return "en";
  return "other";
}

export function getRecommendedAiTargets(sourceLang: DetectedLang): TargetLanguage[] {
  switch (sourceLang) {
    case "vi":
      return ["en", "zh"];
    case "en":
      return ["vi", "zh"];
    case "zh":
      return ["en"];
    default:
      return ["vi", "en"];
  }
}

export function getLanguageDisplayName(lang: DetectedLang | TargetLanguage): string {
  switch (lang) {
    case "vi":
      return "Tiếng Việt";
    case "en":
      return "Tiếng Anh";
    case "zh":
      return "Tiếng Trung (Pinyin)";
    default:
      return "Chưa rõ";
  }
}

export function getTargetShortLabel(lang: TargetLanguage): string {
  switch (lang) {
    case "vi":
      return "VI";
    case "en":
      return "EN";
    case "zh":
      return "Pinyin";
  }
}

export function renderPinyinFromChinese(text: string): string {
  return toPinyin(text);
}

/**
 * Parse plain lyrics or standard LRC text pasted into the "Thêm bài hát" modal.
 */
export function parseRawLyricsToLines(raw: string): OriginalLyricLine[] {
  const rows = raw.replace(/\r\n?/g, "\n").split("\n");
  const parsed: OriginalLyricLine[] = [];

  for (const row of rows) {
    const trimmed = row.trim();
    if (!trimmed || LRC_META_REGEX.test(trimmed)) continue;
    const stripped = trimmed.replace(LRC_TAG_REGEX, "").trim();
    if (!stripped) continue;
    parsed.push({
      id: `l${String(parsed.length + 1).padStart(3, "0")}`,
      text: stripped,
    });
  }
  return parsed;
}
