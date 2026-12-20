import { toPinyin } from "@spotify-translate/romanization";

import type {
  SecondaryLayerKind,
  SourceLanguage,
  ZhSecondLayer,
} from "../lyrics/types.ts";
import { resolveSecondarySlots } from "../lyrics/language-layers.ts";

declare const __ST_API_BASE_URL__: string | undefined;

export const DEFAULT_API_BASE_URL =
  typeof __ST_API_BASE_URL__ === "string" && __ST_API_BASE_URL__.length > 0
    ? __ST_API_BASE_URL__
    : "http://127.0.0.1:4000";

const API_URL_STORAGE_KEY = "st:api:base_url";
const TOKEN_STORAGE_KEY = "st:api:access_token";

export function getEffectiveApiBaseUrl(explicit?: string): string {
  if (explicit) {
    return explicit.replace(/\/+$/, "");
  }
  try {
    const saved =
      Spicetify.LocalStorage?.get(API_URL_STORAGE_KEY) ??
      window.localStorage.getItem(API_URL_STORAGE_KEY);
    if (saved && saved.trim()) {
      return saved.trim().replace(/\/+$/, "");
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_API_BASE_URL;
}

export interface TrackDescriptor {
  uri: string;
  title: string;
  artist: string;
  durationMs?: number;
}

export interface InputLine {
  id: string;
  text: string;
}

export interface DualLayerResult {
  slots: [SecondaryLayerKind, SecondaryLayerKind];
  byLineId: Record<string, Partial<Record<SecondaryLayerKind, string>>>;
  cached: boolean;
  missingTargets: Array<"vi" | "en" | "zh">;
}

interface BatchApiResponse {
  translations: Record<
    string,
    {
      cached: boolean;
      lines: Array<{ id: string; translation: string }>;
    }
  >;
}

export function getSavedAccessToken(): string {
  try {
    return (
      Spicetify.LocalStorage?.get(TOKEN_STORAGE_KEY) ??
      window.localStorage.getItem(TOKEN_STORAGE_KEY) ??
      ""
    );
  } catch {
    return "";
  }
}

export function computeLocalPinyinMap(
  lines: readonly InputLine[],
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of lines) {
    const py = toPinyin(line.text);
    if (py) {
      result[line.id] = py;
    }
  }
  return result;
}

export async function fetchDualLayerTranslations(params: {
  track: TrackDescriptor;
  sourceLang: SourceLanguage;
  zhSecondLayer?: ZhSecondLayer;
  lines: readonly InputLine[];
  lyricSource: string;
  forceRetranslate?: boolean;
  cacheOnly?: boolean;
  signal?: AbortSignal;
  apiBaseUrl?: string;
}): Promise<DualLayerResult> {
  const {
    track,
    sourceLang,
    zhSecondLayer = "en",
    lines,
    lyricSource,
    forceRetranslate = false,
    cacheOnly = false,
    signal,
    apiBaseUrl,
  } = params;

  const resolvedApiBaseUrl = getEffectiveApiBaseUrl(apiBaseUrl);

  const slots = resolveSecondarySlots(sourceLang, zhSecondLayer);
  const byLineId: Record<string, Partial<Record<SecondaryLayerKind, string>>> = {};
  for (const line of lines) {
    byLineId[line.id] = {};
  }

  // Determine which backend translation targets are needed for the 2 secondary slots
  const backendTargets: Array<"vi" | "en" | "zh"> = [];

  for (const slot of slots) {
    if (slot === "pinyin") {
      if (sourceLang === "zh") {
        // Direct client-side Pinyin from Chinese original (0ms, no Gemini call)
        const pyMap = computeLocalPinyinMap(lines);
        for (const line of lines) {
          const entry = byLineId[line.id];
          if (entry && pyMap[line.id]) {
            entry.pinyin = pyMap[line.id];
          }
        }
      } else {
        // Vietnamese / English -> translate to Chinese (zh) via backend, then convert to Pinyin
        if (!backendTargets.includes("zh")) {
          backendTargets.push("zh");
        }
      }
    } else if (!backendTargets.includes(slot)) {
      backendTargets.push(slot);
    }
  }

  if (backendTargets.length === 0) {
    return { slots, byLineId, cached: true, missingTargets: [] };
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const token = getSavedAccessToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const response = await fetch(`${resolvedApiBaseUrl}/api/v1/translations/batch`, {
    method: "POST",
    headers,
    signal,
    body: JSON.stringify({
      track: {
        source: "spotify",
        external_id: track.uri,
        title: track.title,
        artist: track.artist,
        duration_ms: track.durationMs ?? null,
      },
      lyric_source: lyricSource,
      source_language: sourceLang,
      target_languages: backendTargets,
      lines: lines.map((line) => ({ id: line.id, text: line.text })),
      force_retranslate: forceRetranslate,
      cache_only: cacheOnly,
    }),
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errJson = (await response.json()) as { detail?: string };
      if (errJson.detail) {
        detail = errJson.detail;
      }
    } catch {
      // ignore json parse error
    }
    throw new Error(detail);
  }

  const data = (await response.json()) as BatchApiResponse;
  let allCached = true;
  const missingTargets: Array<"vi" | "en" | "zh"> = [];

  for (const target of backendTargets) {
    const bundle = data.translations[target];
    if (!bundle) {
      missingTargets.push(target);
      allCached = false;
      continue;
    }
    if (!bundle.cached) {
      allCached = false;
    }

    for (const translated of bundle.lines) {
      const entry = byLineId[translated.id];
      if (!entry) continue;

      if (target === "zh") {
        // Method A: render clean tone-marked Pinyin derived from translated Chinese
        const py = toPinyin(translated.translation);
        entry.pinyin = py || translated.translation;
      } else {
        entry[target] = translated.translation;
      }
    }
  }

  return { slots, byLineId, cached: allCached, missingTargets };
}
