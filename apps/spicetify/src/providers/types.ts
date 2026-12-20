import type {
  LyricsDocument,
  SourceLanguage,
  ZhSecondLayer,
} from "../features/lyrics/types.ts";
import type { NowPlayingTrack } from "../features/now-playing/types.ts";

export interface LyricsFetchOptions {
  languageOverride?: SourceLanguage;
  zhSecondLayer?: ZhSecondLayer;
}

export interface LyricsProvider {
  readonly id: string;
  readonly name: string;
  getLyrics(
    track: NowPlayingTrack,
    signal: AbortSignal,
    options?: LyricsFetchOptions,
  ): Promise<LyricsDocument | null>;
}
