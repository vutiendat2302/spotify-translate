import { parseLrc } from "../features/lyrics/lrc-parser.ts";
import type { LyricsDocument } from "../features/lyrics/types.ts";
import type { NowPlayingTrack } from "../features/now-playing/types.ts";
import type { LyricsFetchOptions, LyricsProvider } from "./types.ts";

const STORAGE_PREFIX = "st:lrc:v1:";
const MAX_STORED_LRC_CHARS = 120_000;

function readStorage(key: string): string | null {
  try {
    return Spicetify.LocalStorage?.get(key) ?? window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (value.length > MAX_STORED_LRC_CHARS) {
    throw new Error("Tệp LRC quá lớn (giới hạn 120KB cho bộ nhớ cục bộ).");
  }
  if (Spicetify.LocalStorage) {
    Spicetify.LocalStorage.set(key, value);
    return;
  }
  window.localStorage.setItem(key, value);
}

function removeStorage(key: string): void {
  if (Spicetify.LocalStorage) {
    Spicetify.LocalStorage.remove(key);
    return;
  }
  window.localStorage.removeItem(key);
}

export function getStoredLrcKey(trackUri: string): string {
  return `${STORAGE_PREFIX}${trackUri}`;
}

export function saveUserLrc(trackUri: string, rawLrc: string): void {
  const trimmed = rawLrc.trim();
  if (!trimmed) {
    throw new Error("Nội dung LRC đang trống.");
  }
  writeStorage(getStoredLrcKey(trackUri), trimmed);
}

export function clearUserLrc(trackUri: string): void {
  removeStorage(getStoredLrcKey(trackUri));
}

export class LocalUserLrcProvider implements LyricsProvider {
  readonly id = "local-lrc";
  readonly name = "LRC người dùng (cục bộ)";

  async getLyrics(
    track: NowPlayingTrack,
    signal: AbortSignal,
    options?: LyricsFetchOptions,
  ): Promise<LyricsDocument | null> {
    if (signal.aborted) {
      return null;
    }

    const raw = readStorage(getStoredLrcKey(track.uri));
    if (signal.aborted || !raw) {
      return null;
    }

    return parseLrc(raw, {
      trackUri: track.uri,
      durationMs: track.durationMs,
      source: this.id,
      languageOverride: options?.languageOverride,
      zhSecondLayer: options?.zhSecondLayer,
    });
  }
}
