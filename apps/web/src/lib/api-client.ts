export type TargetLanguage = "vi" | "en" | "zh";
export type TrackFilterStatus = "all" | "translated" | "untranslated";

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  database: "up" | "down";
}

export interface ServerStatusResponse {
  service: string;
  version: string;
  app_env: string;
  hostname: string;
  uptime_seconds: number;
  public_base_url: string;
  api_port: number;
  web_port: number;
  strict_auth: boolean;
  gemini_configured: boolean;
  gemini_model: string;
  gemini_fallback_models: string[];
  gemini_max_rpm: number;
  database: {
    status: "up" | "down";
    latency_ms: number | null;
    name: string;
  };
  counts: {
    tracks: number;
    lyric_versions: number;
    translations: number;
    translation_lines: number;
    manual_edits: number;
    playlists: number;
  };
  extension_bundle: {
    available: boolean;
    size_bytes: number | null;
    updated_at: string | null;
    download_path: string;
  };
}

export interface UserSettingsResponse {
  target_language: TargetLanguage;
  show_pinyin: boolean;
  show_translation: boolean;
  updated_at: string;
}

export interface PlaylistSummary {
  id: number;
  external_id: string;
  name: string;
  description: string | null;
  owner_name: string | null;
  image_url: string | null;
  track_count: number;
  saved_track_count: number;
  translated_track_count: number;
  synced_at: string;
}

export interface PlaylistListResponse {
  items: PlaylistSummary[];
  total: number;
}

export interface PlaylistTrackItem {
  position: number;
  external_id: string;
  title: string;
  artist: string;
  album: string | null;
  duration_ms: number | null;
  image_url: string | null;
  library_track_id: number | null;
  available_languages: TargetLanguage[];
}

export interface PlaylistDetailResponse extends PlaylistSummary {
  tracks: PlaylistTrackItem[];
}

export interface TranslatePlaylistTrackResponse {
  status:
    | "translated"
    | "already_translated"
    | "not_found"
    | "instrumental"
    | "rate_limited"
    | "error";
  position: number;
  external_id: string;
  title: string;
  artist: string;
  track_id: number | null;
  source_language: string | null;
  lyric_source: string | null;
  line_count: number;
  available_languages: TargetLanguage[];
  message: string;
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

export class ApiAuthError extends Error {
  constructor(message = "Cần nhập Access Token hợp lệ để truy cập Server.") {
    super(message);
    this.name = "ApiAuthError";
  }
}

const ENV_API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "").trim().replace(/\/+$/, "");
const API_URL_STORAGE_KEY = "st:web:api_base_url";
const TOKEN_STORAGE_KEY = "st:web:access_token";

export function getSavedWebApiBaseUrl(): string {
  if (typeof window === "undefined") return "";
  return (window.localStorage.getItem(API_URL_STORAGE_KEY) ?? "").trim().replace(/\/+$/, "");
}

export function setSavedWebApiBaseUrl(url: string): void {
  if (typeof window === "undefined") return;
  const trimmed = url.trim().replace(/\/+$/, "");
  if (trimmed) {
    window.localStorage.setItem(API_URL_STORAGE_KEY, trimmed);
  } else {
    window.localStorage.removeItem(API_URL_STORAGE_KEY);
  }
}

export function getEffectiveWebApiBaseUrl(): string {
  const saved = getSavedWebApiBaseUrl();
  if (saved) return saved;
  if (ENV_API_BASE_URL) return ENV_API_BASE_URL;
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1") {
      // Same-origin deployment (e.g. https://spotify.vtdat.com routes /api/* & /health to FastAPI)
      return "";
    }
    return "http://127.0.0.1:4000";
  }
  return "http://127.0.0.1:4000";
}

export function getDisplayServerOrigin(): string {
  const effective = getEffectiveWebApiBaseUrl();
  if (effective) return effective;
  if (typeof window !== "undefined") return window.location.origin;
  return "https://spotify.vtdat.com";
}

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
  overrides?: { baseUrl?: string; token?: string },
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const token = overrides?.token !== undefined ? overrides.token.trim() : getSavedWebToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const baseUrl =
    overrides?.baseUrl !== undefined
      ? overrides.baseUrl.trim().replace(/\/+$/, "")
      : getEffectiveWebApiBaseUrl();

  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  if (response.status === 401) {
    let detail = "Access Token chưa đúng hoặc chưa được cấu hình.";
    try {
      const errJson = (await response.json()) as { detail?: string };
      if (errJson.detail) detail = errJson.detail;
    } catch {
      // ignore
    }
    throw new ApiAuthError(detail);
  }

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

export function fetchHealth(
  signal?: AbortSignal,
  overrides?: { baseUrl?: string },
): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/health", { method: "GET", signal }, overrides);
}

export function fetchServerStatus(
  signal?: AbortSignal,
  overrides?: { baseUrl?: string; token?: string },
): Promise<ServerStatusResponse> {
  return apiRequest<ServerStatusResponse>(
    "/api/v1/server/status",
    { method: "GET", signal },
    overrides,
  );
}

export function fetchLibraryExport(): Promise<Record<string, unknown>> {
  return apiRequest<Record<string, unknown>>("/api/v1/server/export", {
    method: "GET",
  });
}

export function fetchUserSettings(signal?: AbortSignal): Promise<UserSettingsResponse> {
  return apiRequest<UserSettingsResponse>("/api/v1/settings", {
    method: "GET",
    signal,
  });
}

export function updateUserSettings(payload: {
  target_language: TargetLanguage;
  show_pinyin: boolean;
  show_translation: boolean;
}): Promise<UserSettingsResponse> {
  return apiRequest<UserSettingsResponse>("/api/v1/settings", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function fetchPlaylists(signal?: AbortSignal): Promise<PlaylistListResponse> {
  return apiRequest<PlaylistListResponse>("/api/v1/playlists", {
    method: "GET",
    signal,
  });
}

export function fetchPlaylistDetail(
  playlistId: number,
  signal?: AbortSignal,
): Promise<PlaylistDetailResponse> {
  return apiRequest<PlaylistDetailResponse>(`/api/v1/playlists/${playlistId}`, {
    method: "GET",
    signal,
  });
}

export function deletePlaylist(playlistId: number): Promise<void> {
  return apiRequest<void>(`/api/v1/playlists/${playlistId}`, {
    method: "DELETE",
  });
}

export function translatePlaylistTrack(
  playlistId: number,
  position: number,
  forceRetranslate = false,
): Promise<TranslatePlaylistTrackResponse> {
  return apiRequest<TranslatePlaylistTrackResponse>(
    `/api/v1/playlists/${playlistId}/tracks/${position}/translate`,
    {
      method: "POST",
      body: JSON.stringify({ force_retranslate: forceRetranslate }),
    },
  );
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
