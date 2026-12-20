export type TargetLanguage = "vi" | "en" | "zh";
export type TrackFilterStatus = "all" | "translated" | "untranslated";

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  database: "up" | "down";
}

export interface TrackTranslationBadge {
  id: number;
  target_language: TargetLanguage;
  model: string;
  prompt_version: string;
  manual_edit_count: number;
  updated_at: string;
}

export interface TrackLibraryItem {
  id: number;
  source: string;
  external_id: string;
  title: string;
  artist: string;
  duration_ms: number | null;
  lyric_version_id: number | null;
  line_count: number;
  available_languages: TargetLanguage[];
  translations: TrackTranslationBadge[];
  created_at: string;
}

export interface LibraryStats {
  total_tracks: number;
  translated_tracks: number;
  untranslated_tracks: number;
  total_translations: number;
}

export interface TrackLibraryResponse {
  items: TrackLibraryItem[];
  total: number;
  page: number;
  page_size: number;
  stats: LibraryStats;
}

export interface OriginalLyricLine {
  id: string;
  text: string;
}

export interface TrackTranslationLine {
  id: string;
  translation: string;
  is_manual_edit: boolean;
  updated_at: string;
}

export interface TrackTranslationDetail {
  id: number;
  target_language: TargetLanguage;
  model: string;
  prompt_version: string;
  updated_at: string;
  lines: TrackTranslationLine[];
}

export interface TrackDetailResponse {
  id: number;
  source: string;
  external_id: string;
  title: string;
  artist: string;
  duration_ms: number | null;
  created_at: string;
  lyric_version_id: number | null;
  lyric_source: string | null;
  lines: OriginalLyricLine[];
  translations: TrackTranslationDetail[];
}

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:4000";

const TOKEN_STORAGE_KEY = "st:web:access_token";

export function getSavedWebToken(): string {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(TOKEN_STORAGE_KEY) ?? "";
}

export function setSavedWebToken(token: string): void {
  if (typeof window === "undefined") return;
  const trimmed = token.trim();
  if (trimmed) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, trimmed);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const token = getSavedWebToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errJson = (await response.json()) as { detail?: string };
      if (errJson.detail) detail = errJson.detail;
    } catch {
      // ignore parse errors
    }
    throw new Error(detail);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/health", { method: "GET", signal });
}

export function fetchTracks(params: {
  q?: string;
  status?: TrackFilterStatus;
  targetLanguage?: TargetLanguage | "all";
  page?: number;
  pageSize?: number;
  signal?: AbortSignal;
}): Promise<TrackLibraryResponse> {
  const search = new URLSearchParams();
  if (params.q?.trim()) search.set("q", params.q.trim());
  if (params.status && params.status !== "all") search.set("status", params.status);
  if (params.targetLanguage && params.targetLanguage !== "all") {
    search.set("target_language", params.targetLanguage);
  }
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("page_size", String(params.pageSize));
  const query = search.toString();
  return apiRequest<TrackLibraryResponse>(
    `/api/v1/tracks${query ? `?${query}` : ""}`,
    { method: "GET", signal: params.signal },
  );
}

export function fetchTrackDetail(
  trackId: number,
  signal?: AbortSignal,
): Promise<TrackDetailResponse> {
  return apiRequest<TrackDetailResponse>(`/api/v1/tracks/${trackId}`, {
    method: "GET",
    signal,
  });
}

export function createTrack(payload: {
  title: string;
  artist: string;
  external_id?: string;
  lines: OriginalLyricLine[];
}): Promise<TrackDetailResponse> {
  return apiRequest<TrackDetailResponse>("/api/v1/tracks", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteTrack(trackId: number): Promise<void> {
  return apiRequest<void>(`/api/v1/tracks/${trackId}`, { method: "DELETE" });
}

export function deleteTranslation(translationId: number): Promise<void> {
  return apiRequest<void>(`/api/v1/translations/${translationId}`, {
    method: "DELETE",
  });
}

export function patchTranslationLines(
  translationId: number,
  lines: Array<{ id: string; translation: string }>,
): Promise<unknown> {
  return apiRequest<unknown>(`/api/v1/translations/${translationId}`, {
    method: "PATCH",
    body: JSON.stringify({ lines }),
  });
}

export function requestBatchTranslation(payload: {
  track: {
    source: string;
    external_id: string;
    title: string;
    artist: string;
    duration_ms: number | null;
  };
  lyric_source: string;
  source_language: string;
  target_languages: TargetLanguage[];
  lines: OriginalLyricLine[];
  force_retranslate?: boolean;
}): Promise<unknown> {
  return apiRequest<unknown>("/api/v1/translations/batch", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
