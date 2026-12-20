import type {
  SecondaryLayerKind,
  SourceLanguage,
  ZhSecondLayer,
} from "./types.ts";

const HAN_REGEX = /\p{Script=Han}/gu;
const VIETNAMESE_SPECIFIC_REGEX =
  /[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵÀÁẢÃẠẰẮẲẴẶẦẤẨẪẬÈÉẺẼẸỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌỒỐỔỖỘỜỚỞỠỢÙÚỦŨỤỪỨỬỮỰỲÝỶỸỴ]/gu;
const LATIN_LETTER_REGEX = /[a-zA-Z]/g;

export function detectSourceLanguage(lines: readonly string[]): SourceLanguage {
  const joined = lines.join(" ").trim();
  if (!joined) {
    return "other";
  }

  const hanCount = joined.match(HAN_REGEX)?.length ?? 0;
  const vietCount = joined.match(VIETNAMESE_SPECIFIC_REGEX)?.length ?? 0;
  const latinCount = joined.match(LATIN_LETTER_REGEX)?.length ?? 0;
  const letterTotal = hanCount + vietCount + latinCount;

  if (letterTotal === 0) {
    return "other";
  }

  if (hanCount >= 3 && hanCount / letterTotal >= 0.25) {
    return "zh";
  }

  if (vietCount >= 2 && vietCount / (vietCount + latinCount) >= 0.04) {
    return "vi";
  }

  if (latinCount >= 3 && latinCount / letterTotal >= 0.5) {
    return "en";
  }

  return "other";
}

export function resolveSecondarySlots(
  sourceLang: SourceLanguage,
  zhSecondLayer: ZhSecondLayer = "en",
): [SecondaryLayerKind, SecondaryLayerKind] {
  switch (sourceLang) {
    case "vi":
      return ["en", "pinyin"];
    case "en":
      return ["vi", "pinyin"];
    case "zh":
      return ["pinyin", zhSecondLayer];
    case "other":
    default:
      return ["vi", "en"];
  }
}

export function getSourceLanguageLabel(lang: SourceLanguage): string {
  switch (lang) {
    case "vi":
      return "Tiếng Việt";
    case "en":
      return "Tiếng Anh";
    case "zh":
      return "Tiếng Trung";
    case "other":
    default:
      return "Khác";
  }
}

export function getLayerLabel(layer: SecondaryLayerKind): string {
  switch (layer) {
    case "en":
      return "EN";
    case "vi":
      return "VI";
    case "pinyin":
      return "Pinyin";
  }
}

export function getLayerPlaceholder(
  sourceLang: SourceLanguage,
  layer: SecondaryLayerKind,
): string {
  if (layer === "pinyin") {
    return sourceLang === "zh"
      ? "Chờ phiên âm Pinyin (Pha 3)"
      : "Chờ dịch Trung & sinh Pinyin (Pha 3–4)";
  }
  return layer === "en"
    ? "Chờ bản dịch Tiếng Anh (Pha 4)"
    : "Chờ bản dịch Tiếng Việt (Pha 4)";
}
