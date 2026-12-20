import type { LyricLine } from "./types.ts";

/**
 * Binary search for the active lyric line index at a given playback timestamp.
 * Returns -1 when playback has not reached the first timed line or lyrics are unsynced.
 */
export function findActiveLineIndex(
  lines: readonly LyricLine[],
  progressMs: number,
  userOffsetMs = 0,
): number {
  if (lines.length === 0) {
    return -1;
  }

  const firstStart = lines[0]?.startMs;
  if (firstStart === null || firstStart === undefined) {
    return -1;
  }

  const effectiveMs = progressMs + userOffsetMs;
  if (effectiveMs < firstStart) {
    return -1;
  }

  let low = 0;
  let high = lines.length - 1;
  let result = -1;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    const midStart = lines[mid]?.startMs;

    if (midStart === null || midStart === undefined) {
      return -1;
    }

    if (midStart <= effectiveMs) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return result;
}

export function formatTimestamp(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) {
    return "--:--";
  }
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
