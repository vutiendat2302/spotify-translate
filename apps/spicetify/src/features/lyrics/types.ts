export type SourceLanguage = "vi" | "en" | "zh" | "other";
export type LanguagePreference = "auto" | SourceLanguage;
export type SecondaryLayerKind = "vi" | "en" | "pinyin";
export type ZhSecondLayer = "en" | "vi";

export interface LyricLine {
  id: string;
  text: string;
  startMs: number | null;
  endMs: number | null;
  secondary: Partial<Record<SecondaryLayerKind, string>>;
  hanzi?: string;
}

export interface LyricsDocument {
  trackUri: string;
  source: string;
  isSynced: boolean;
  detectedLanguage: SourceLanguage;
  offsetMs: number;
  lines: LyricLine[];
  rawText?: string;
}
