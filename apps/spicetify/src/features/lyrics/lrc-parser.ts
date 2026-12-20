import { detectSourceLanguage, resolveSecondarySlots } from "./language-layers.ts";
import type {
  LyricLine,
  LyricsDocument,
  SourceLanguage,
  ZhSecondLayer,
} from "./types.ts";

const TIMESTAMP_TAG_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG_REGEX = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const METADATA_TAG_REGEX = /^\[(ti|ar|al|by|length|re|ve|au|la):.*\]$/i;

export interface ParseLrcOptions {
  trackUri: string;
  durationMs?: number | null;
  source?: string;
  languageOverride?: SourceLanguage;
  zhSecondLayer?: ZhSecondLayer;
}

interface RawTimedEntry {
  startMs: number;
  text: string;
  order: number;
}

function parseTimestampMs(
  minutesStr: string,
  secondsStr: string,
  fractionStr?: string,
): number {
  const minutes = Number.parseInt(minutesStr, 10);
  const seconds = Number.parseInt(secondsStr, 10);
  let millis = 0;

  if (fractionStr) {
    if (fractionStr.length === 1) {
      millis = Number.parseInt(fractionStr, 10) * 100;
    } else if (fractionStr.length === 2) {
      millis = Number.parseInt(fractionStr, 10) * 10;
    } else {
      millis = Number.parseInt(fractionStr.slice(0, 3), 10);
    }
  }

  return minutes * 60_000 + seconds * 1_000 + millis;
}

function formatLineId(index: number): string {
  return `l${String(index + 1).padStart(3, "0")}`;
}

export function parseLrc(raw: string, options: ParseLrcOptions): LyricsDocument {
  const normalizedRaw = raw.replace(/\r\n?/g, "\n");
  const rawLines = normalizedRaw.split("\n");

  let offsetMs = 0;
  const timedEntries: RawTimedEntry[] = [];
  const plainLines: string[] = [];
  let orderCounter = 0;

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }

    const offsetMatch = OFFSET_TAG_REGEX.exec(trimmed);
    if (offsetMatch?.[1]) {
      const parsedOffset = Number.parseInt(offsetMatch[1], 10);
      if (Number.isFinite(parsedOffset)) {
        offsetMs = parsedOffset;
      }
      continue;
    }

    if (METADATA_TAG_REGEX.test(trimmed)) {
      continue;
    }

    TIMESTAMP_TAG_REGEX.lastIndex = 0;
    const timestamps: number[] = [];
    let match = TIMESTAMP_TAG_REGEX.exec(trimmed);
    while (match !== null) {
      const minStr = match[1];
      const secStr = match[2];
      if (minStr !== undefined && secStr !== undefined) {
        timestamps.push(parseTimestampMs(minStr, secStr, match[3]));
      }
      match = TIMESTAMP_TAG_REGEX.exec(trimmed);
    }

    if (timestamps.length > 0) {
      const text = trimmed.replace(TIMESTAMP_TAG_REGEX, "").trim();
      if (!text) {
        continue;
      }
      for (const ts of timestamps) {
        timedEntries.push({
          startMs: Math.max(0, ts - offsetMs),
          text,
          order: orderCounter++,
        });
      }
    } else {
      plainLines.push(trimmed);
    }
  }

  const zhSecondLayer = options.zhSecondLayer ?? "en";

  if (timedEntries.length === 0) {
    const detectedLanguage =
      options.languageOverride ?? detectSourceLanguage(plainLines);
    const lines: LyricLine[] = plainLines.map((text, idx) => ({
      id: formatLineId(idx),
      text,
      startMs: null,
      endMs: null,
      secondary: {},
    }));

    return {
      trackUri: options.trackUri,
      source: options.source ?? "local-lrc",
      isSynced: false,
      detectedLanguage,
      offsetMs,
      lines,
      rawText: raw,
    };
  }

  timedEntries.sort((a, b) => a.startMs - b.startMs || a.order - b.order);

  // Group entries sharing identical startMs into multi-layer lines:
  // 1st line = original lyric, 2nd line = slot1, 3rd line = slot2.
  const groups: { startMs: number; texts: string[] }[] = [];
  for (const entry of timedEntries) {
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.startMs === entry.startMs) {
      lastGroup.texts.push(entry.text);
    } else {
      groups.push({ startMs: entry.startMs, texts: [entry.text] });
    }
  }

  const originalTexts = groups.map((group) => group.texts[0] ?? "");
  const detectedLanguage =
    options.languageOverride ?? detectSourceLanguage(originalTexts);
  const [slot1, slot2] = resolveSecondarySlots(detectedLanguage, zhSecondLayer);

  const lines: LyricLine[] = groups.map((group, index) => {
    const nextGroup = groups[index + 1];
    const endMs = nextGroup
      ? nextGroup.startMs
      : typeof options.durationMs === "number" && options.durationMs > group.startMs
        ? options.durationMs
        : null;

    const secondary: LyricLine["secondary"] = {};
    if (group.texts[1]) {
      secondary[slot1] = group.texts[1];
    }
    if (group.texts[2]) {
      secondary[slot2] = group.texts[2];
    }

    return {
      id: formatLineId(index),
      text: group.texts[0] ?? "",
      startMs: group.startMs,
      endMs,
      secondary,
    };
  });

  return {
    trackUri: options.trackUri,
    source: options.source ?? "local-lrc",
    isSynced: true,
    detectedLanguage,
    offsetMs,
    lines,
    rawText: raw,
  };
}
