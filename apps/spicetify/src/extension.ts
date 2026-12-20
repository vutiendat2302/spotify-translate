import {
  detectSourceLanguage,
  getLayerLabel,
  getSourceLanguageLabel,
  resolveSecondarySlots,
} from "./features/lyrics/language-layers.ts";
import type {
  SecondaryLayerKind,
  SourceLanguage,
  ZhSecondLayer,
} from "./features/lyrics/types.ts";
import {
  ApiClientError,
  DEFAULT_API_BASE_URL,
  computeLocalPinyinMap,
  fetchDualLayerTranslations,
  getEffectiveApiBaseUrl,
  getSavedAccessToken,
  setSavedAccessToken,
  setSavedApiBaseUrl,
  syncPlaylistsToServer,
  testServerConnection,
  type InputLine,
  type SyncPlaylistPayload,
  type SyncPlaylistTrackPayload,
  type TrackDescriptor,
} from "./features/translation/translation-client.ts";

const STYLE_ELEMENT_ID = "st-native-lyrics-overlay-style";
const TOOLBAR_ATTR = "data-st-native-toolbar";
const POPOVER_ATTR = "data-st-native-popover";
const SUBLAYERS_ATTR = "data-st-native-sublayers";
const PREFS_KEY = "st:native-overlay:prefs:v2";

type TranslationMode = "auto" | "cache-only" | "off";

interface OverlayPrefs {
  mode: TranslationMode;
  showSlot1: boolean;
  showSlot2: boolean;
  zhSecondLayer: ZhSecondLayer;
  toolbarCollapsed: boolean;
}

interface OverlayCacheEntry {
  sourceLang: SourceLanguage;
  slots: [SecondaryLayerKind, SecondaryLayerKind];
  byLineId: Record<string, Partial<Record<SecondaryLayerKind, string>>>;
  cached: boolean;
  hasMissing: boolean;
}

const NATIVE_OVERLAY_CSS = `
.st-native-toolbar {
  position: fixed;
  right: 28px;
  bottom: 108px;
  z-index: 999;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: 999px;
  background: rgba(18, 18, 18, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(10px);
  color: #ffffff;
  font-family: var(--font-family, system-ui, -apple-system, sans-serif);
  font-size: 12px;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.48);
  transition: opacity 160ms ease, transform 160ms ease, background 160ms ease;
}

.st-native-toolbar-collapsed {
  right: 20px;
  padding: 0;
  gap: 0;
  opacity: 0.52;
}

.st-native-toolbar-collapsed:hover {
  opacity: 1;
  background: rgba(24, 24, 24, 0.95);
  transform: translateY(-1px);
}

.st-native-expand-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: #f4f4f5;
  cursor: pointer;
}

.st-native-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex-shrink: 0;
  background: #71717a;
}

.st-native-dot-auto {
  background: #22c55e;
  box-shadow: 0 0 8px rgba(34, 197, 94, 0.65);
}

.st-native-dot-cache {
  background: #3b82f6;
  box-shadow: 0 0 8px rgba(59, 130, 246, 0.65);
}

.st-native-dot-loading {
  background: #f59e0b;
}

.st-native-dot-err {
  background: #f43f5e;
  box-shadow: 0 0 8px rgba(244, 63, 94, 0.65);
}

.st-native-collapsed-label {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.04em;
  color: #f4f4f5;
  user-select: none;
}

.st-native-mode-group {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.12);
  gap: 2px;
}

.st-native-mode-btn {
  padding: 4px 10px;
  border-radius: 999px;
  border: none;
  background: transparent;
  color: #a1a1aa;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease;
}

.st-native-mode-btn:hover {
  color: #ffffff;
}

.st-native-mode-auto {
  background: rgba(29, 185, 84, 0.32);
  color: #bbf7d0;
}

.st-native-mode-cache {
  background: rgba(59, 130, 246, 0.34);
  color: #bfdbfe;
}

.st-native-mode-off {
  background: rgba(244, 63, 94, 0.28);
  color: #fecdd3;
}

.st-native-pill {
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  color: #e5e7eb;
  font-weight: 600;
  white-space: nowrap;
}

.st-native-pill-ok {
  background: rgba(29, 185, 84, 0.22);
  color: #86efac;
}

.st-native-pill-cache {
  background: rgba(59, 130, 246, 0.22);
  color: #93c5fd;
}

.st-native-pill-err {
  background: rgba(248, 113, 113, 0.22);
  color: #fca5a5;
}

.st-native-btn {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: transparent;
  color: #d4d4d8;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.st-native-btn:hover {
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}

.st-native-btn-icon {
  padding: 4px 8px;
  min-width: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.st-native-btn-active {
  background: rgba(29, 185, 84, 0.26);
  border-color: rgba(29, 185, 84, 0.55);
  color: #bbf7d0;
}

.st-native-btn-primary {
  background: #1db954;
  border-color: #1db954;
  color: #000000;
}

.st-native-btn-primary:hover {
  background: #1ed760;
  color: #000000;
}

.st-native-popover {
  position: fixed;
  right: 28px;
  bottom: 162px;
  z-index: 1000;
  width: 340px;
  padding: 14px 16px;
  border-radius: 16px;
  background: rgba(20, 20, 19, 0.96);
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(14px);
  color: #f3efe6;
  font-family: var(--font-family, system-ui, -apple-system, sans-serif);
  font-size: 12px;
  box-shadow: 0 16px 42px rgba(0, 0, 0, 0.62);
}

.st-native-popover-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.st-native-popover-title {
  font-size: 13px;
  font-weight: 700;
  color: #ffffff;
}

.st-native-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 10px;
}

.st-native-field label {
  font-size: 11px;
  font-weight: 600;
  color: #a1a1aa;
}

.st-native-input {
  width: 100%;
  box-sizing: border-box;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.06);
  color: #ffffff;
  font-size: 12px;
  outline: none;
}

.st-native-input:focus {
  border-color: #1db954;
}

.st-native-popover-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}

.st-native-popover-msg {
  margin-top: 8px;
  padding: 6px 9px;
  border-radius: 8px;
  font-size: 11px;
  line-height: 1.4;
  background: rgba(255, 255, 255, 0.08);
  color: #e4e4e7;
}

.st-native-popover-msg-ok {
  background: rgba(29, 185, 84, 0.18);
  color: #86efac;
}

.st-native-popover-msg-err {
  background: rgba(244, 63, 94, 0.2);
  color: #fda4af;
}

.st-native-popover-divider {
  height: 1px;
  background: rgba(255, 255, 255, 0.1);
  margin: 12px 0;
}

.st-native-sublayers {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-top: 6px;
  margin-bottom: 10px;
  pointer-events: none;
  font-weight: 500;
  line-height: 1.35;
}

.st-native-subline {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 0.52em;
  opacity: 0.88;
}

.st-native-subline-2 {
  font-size: 0.46em;
  opacity: 0.76;
}

.st-native-tag {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 5px;
  font-size: 0.72em;
  font-weight: 700;
  letter-spacing: 0.04em;
  background: rgba(0, 0, 0, 0.28);
  border: 1px solid rgba(255, 255, 255, 0.18);
}

.st-native-text {
  word-break: break-word;
}
`;

function loadPrefs(): OverlayPrefs {
  try {
    const raw =
      Spicetify.LocalStorage?.get(PREFS_KEY) ?? window.localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OverlayPrefs>;
      const mode: TranslationMode =
        parsed.mode === "cache-only" || parsed.mode === "off" ? parsed.mode : "auto";
      return {
        mode,
        showSlot1: parsed.showSlot1 ?? true,
        showSlot2: parsed.showSlot2 ?? true,
        zhSecondLayer: parsed.zhSecondLayer === "vi" ? "vi" : "en",
        toolbarCollapsed: Boolean(parsed.toolbarCollapsed),
      };
    }
  } catch {
    // ignore corrupted prefs
  }
  return {
    mode: "auto",
    showSlot1: true,
    showSlot2: true,
    zhSecondLayer: "en",
    toolbarCollapsed: false,
  };
}

function savePrefs(prefs: OverlayPrefs): void {
  try {
    const serialized = JSON.stringify(prefs);
    if (Spicetify.LocalStorage) {
      Spicetify.LocalStorage.set(PREFS_KEY, serialized);
    } else {
      window.localStorage.setItem(PREFS_KEY, serialized);
    }
  } catch {
    // ignore storage errors
  }
}

function ensureStylesInjected(): void {
  if (document.getElementById(STYLE_ELEMENT_ID)) {
    return;
  }
  const style = document.createElement("style");
  style.id = STYLE_ELEMENT_ID;
  style.textContent = NATIVE_OVERLAY_CSS;
  document.head.appendChild(style);
}

function readCurrentTrack(): TrackDescriptor | null {
  const item = Spicetify.Player?.data?.item;
  const uri = item?.uri;
  const title = item?.metadata?.title;
  if (!uri || !title) {
    return null;
  }
  const duration = Spicetify.Player?.getDuration?.() ?? 0;
  return {
    uri,
    title,
    artist: item.metadata?.artist_name ?? "Unknown Artist",
    durationMs: Number.isFinite(duration) && duration > 0 ? duration : undefined,
  };
}

interface ExtractedDomLine {
  id: string;
  text: string;
  element: HTMLElement;
}

function findNativeLyricsContainer(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[style*="--lyrics-color-background"]');
}

function extractDomLines(container: HTMLElement): ExtractedDomLine[] {
  const candidates = Array.from(
    container.querySelectorAll<HTMLElement>('div[dir="auto"]'),
  );
  const extracted: ExtractedDomLine[] = [];

  for (const el of candidates) {
    if (
      el.closest(`[${TOOLBAR_ATTR}]`) ||
      el.closest(`[${POPOVER_ATTR}]`) ||
      el.hasAttribute(SUBLAYERS_ATTR)
    ) {
      continue;
    }
    const firstChild = el.firstElementChild as HTMLElement | null;
    if (!firstChild || firstChild.tagName !== "DIV" || firstChild.hasAttribute(SUBLAYERS_ATTR)) {
      continue;
    }
    const text = (firstChild.textContent ?? "").trim();
    if (!text || text === "♪" || text === "♫" || text === "...") {
      continue;
    }
    extracted.push({
      id: `l${String(extracted.length + 1).padStart(3, "0")}`,
      text,
      element: el,
    });
  }

  return extracted;
}

function computeSignature(trackUri: string, lines: readonly ExtractedDomLine[]): string {
  const sample = lines.map((line) => line.text).join("\n");
  let hash = 2166136261;
  for (let i = 0; i < sample.length; i++) {
    hash ^= sample.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${trackUri}:${lines.length}:${(hash >>> 0).toString(16)}`;
}

async function collectSpotifyPlaylists(): Promise<SyncPlaylistPayload[]> {
  const platform = Spicetify.Platform;
  if (!platform?.RootlistAPI || !platform?.PlaylistAPI) {
    throw new Error("Spotify Platform API chưa sẵn sàng.");
  }

  const playlists: SyncPlaylistPayload[] = [];

  // 1. Liked Songs (if LibraryAPI is exposed)
  try {
    if (platform.LibraryAPI?.getTracks) {
      const liked = await platform.LibraryAPI.getTracks({ offset: 0, limit: 200 });
      const rawItems = Array.isArray(liked?.items) ? liked.items : [];
      const likedTracks: SyncPlaylistTrackPayload[] = [];
      for (const raw of rawItems) {
        const rec = raw as Record<string, unknown>;
        const uri = typeof rec.uri === "string" ? rec.uri : "";
        const name = typeof rec.name === "string" ? rec.name : "";
        if (!uri || !name) continue;
        const artists = Array.isArray(rec.artists)
          ? (rec.artists as Array<{ name?: string }>)
              .map((a) => a?.name)
              .filter(Boolean)
              .join(", ")
          : "Unknown Artist";
        const album = rec.album as { name?: string; images?: Array<{ url?: string }> } | undefined;
        const duration = rec.duration as { milliseconds?: number } | number | undefined;
        likedTracks.push({
          external_id: uri,
          title: name,
          artist: artists || "Unknown Artist",
          album: album?.name ?? null,
          duration_ms:
            typeof duration === "number"
              ? duration
              : typeof duration?.milliseconds === "number"
                ? duration.milliseconds
                : null,
          image_url: album?.images?.[0]?.url ?? null,
        });
      }
      if (likedTracks.length > 0) {
        playlists.push({
          external_id: "spotify:collection:tracks",
          name: "Bài hát đã thích (Liked Songs)",
          owner_name: "Spotify Library",
          tracks: likedTracks,
        });
      }
    }
  } catch {
    // Liked songs optional
  }

  // 2. Rootlist playlists (flatten folders)
  const root = await platform.RootlistAPI.getContents();
  const uris: string[] = [];
  const walk = (items: unknown[]) => {
    for (const item of items) {
      const rec = item as { type?: string; uri?: string; items?: unknown[] };
      if (rec?.type === "playlist" && typeof rec.uri === "string") {
        uris.push(rec.uri);
      } else if (Array.isArray(rec?.items)) {
        walk(rec.items);
      }
    }
  };
  walk(Array.isArray(root?.items) ? root.items : []);

  for (const uri of uris.slice(0, 60)) {
    try {
      const detail = (await platform.PlaylistAPI.getPlaylist(uri)) as {
        metadata?: {
          uri?: string;
          name?: string;
          description?: string;
          owner?: { displayName?: string; username?: string };
          images?: Array<{ url?: string }>;
        };
        contents?: { items?: unknown[] };
      };
      const meta = detail?.metadata;
      const items = Array.isArray(detail?.contents?.items) ? detail.contents.items : [];
      const tracks: SyncPlaylistTrackPayload[] = [];
      for (const raw of items) {
        const rec = raw as Record<string, unknown>;
        const trackUri = typeof rec.uri === "string" ? rec.uri : "";
        const title = typeof rec.name === "string" ? rec.name : "";
        if (!trackUri || !title || !trackUri.startsWith("spotify:track:")) continue;
        const artists = Array.isArray(rec.artists)
          ? (rec.artists as Array<{ name?: string }>)
              .map((a) => a?.name)
              .filter(Boolean)
              .join(", ")
          : "Unknown Artist";
        const album = rec.album as { name?: string; images?: Array<{ url?: string }> } | undefined;
        const duration = rec.duration as { milliseconds?: number } | number | undefined;
        tracks.push({
          external_id: trackUri,
          title,
          artist: artists || "Unknown Artist",
          album: album?.name ?? null,
          duration_ms:
            typeof duration === "number"
              ? duration
              : typeof duration?.milliseconds === "number"
                ? duration.milliseconds
                : null,
          image_url: album?.images?.[0]?.url ?? null,
        });
      }
      playlists.push({
        external_id: meta?.uri ?? uri,
        name: meta?.name ?? "Playlist",
        description: meta?.description ?? null,
        owner_name: meta?.owner?.displayName ?? meta?.owner?.username ?? null,
        image_url: meta?.images?.[0]?.url ?? null,
        tracks,
      });
    } catch {
      // Skip inaccessible playlist
    }
  }

  return playlists;
}

function startNativeLyricsOverlay(): void {
  ensureStylesInjected();

  let prefs = loadPrefs();
  const memoryCache = new Map<string, OverlayCacheEntry>();
  let activeController: AbortController | null = null;
  let activeRequestKey: string | null = null;
  let lastStatus: {
    kind: "idle" | "loading" | "ok" | "cache-miss" | "error" | "auth-error";
    text: string;
  } = {
    kind: "idle",
    text: "",
  };
  let lastSourceLang: SourceLanguage = "other";
  let scanTimer: number | null = null;
  let settingsOpen = false;

  function removeAllOverlays(): void {
    document
      .querySelectorAll<HTMLElement>(`[${SUBLAYERS_ATTR}]`)
      .forEach((el) => el.remove());
  }

  function removePopover(): void {
    settingsOpen = false;
    document
      .querySelectorAll<HTMLElement>(`[${POPOVER_ATTR}]`)
      .forEach((el) => el.remove());
  }

  function removeToolbar(): void {
    removePopover();
    document
      .querySelectorAll<HTMLElement>(`[${TOOLBAR_ATTR}]`)
      .forEach((el) => el.remove());
  }

  function openSettingsPopover(): void {
    const existing = document.querySelector<HTMLElement>(`[${POPOVER_ATTR}]`);
    if (existing) {
      removePopover();
      return;
    }

    settingsOpen = true;
    const pop = document.createElement("div");
    pop.className = "st-native-popover";
    pop.setAttribute(POPOVER_ATTR, "1");

    const header = document.createElement("div");
    header.className = "st-native-popover-header";
    const title = document.createElement("span");
    title.className = "st-native-popover-title";
    title.textContent = "Kết nối Server & Đồng bộ";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "st-native-btn st-native-btn-icon";
    closeBtn.textContent = "✕";
    closeBtn.onclick = () => removePopover();
    header.append(title, closeBtn);
    pop.appendChild(header);

    // Server URL field
    const urlField = document.createElement("div");
    urlField.className = "st-native-field";
    const urlLabel = document.createElement("label");
    urlLabel.textContent = "Địa chỉ Server API";
    const urlInput = document.createElement("input");
    urlInput.type = "url";
    urlInput.className = "st-native-input";
    urlInput.placeholder = DEFAULT_API_BASE_URL;
    urlInput.value = getEffectiveApiBaseUrl();
    urlField.append(urlLabel, urlInput);
    pop.appendChild(urlField);

    // Access Token field
    const tokenField = document.createElement("div");
    tokenField.className = "st-native-field";
    const tokenLabel = document.createElement("label");
    tokenLabel.textContent = "Access Token (từ Server)";
    const tokenInput = document.createElement("input");
    tokenInput.type = "password";
    tokenInput.className = "st-native-input";
    tokenInput.placeholder = "Dán APP_ACCESS_TOKEN vào đây...";
    tokenInput.value = getSavedAccessToken();
    tokenField.append(tokenLabel, tokenInput);
    pop.appendChild(tokenField);

    const msgBox = document.createElement("div");
    msgBox.className = "st-native-popover-msg";
    msgBox.style.display = "none";

    const showMsg = (kind: "info" | "ok" | "err", text: string) => {
      msgBox.style.display = "block";
      msgBox.className = `st-native-popover-msg ${
        kind === "ok"
          ? "st-native-popover-msg-ok"
          : kind === "err"
            ? "st-native-popover-msg-err"
            : ""
      }`;
      msgBox.textContent = text;
    };

    const actions = document.createElement("div");
    actions.className = "st-native-popover-actions";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "st-native-btn st-native-btn-primary";
    saveBtn.textContent = "Kiểm tra & Lưu";
    saveBtn.onclick = async () => {
      const nextUrl = urlInput.value.trim() || DEFAULT_API_BASE_URL;
      const nextToken = tokenInput.value.trim();
      saveBtn.disabled = true;
      showMsg("info", "Đang kiểm tra kết nối tới Server...");
      const check = await testServerConnection(nextUrl, nextToken);
      saveBtn.disabled = false;
      if (check.ok) {
        setSavedApiBaseUrl(nextUrl);
        setSavedAccessToken(nextToken);
        memoryCache.clear();
        showMsg("ok", check.message);
        scheduleScan(true);
      } else {
        setSavedApiBaseUrl(nextUrl);
        setSavedAccessToken(nextToken);
        showMsg("err", `${check.message} (đã lưu cấu hình để bạn thử lại)`);
      }
    };

    const toggleTokenBtn = document.createElement("button");
    toggleTokenBtn.type = "button";
    toggleTokenBtn.className = "st-native-btn";
    toggleTokenBtn.textContent = "Hiện token";
    toggleTokenBtn.onclick = () => {
      const show = tokenInput.type === "password";
      tokenInput.type = show ? "text" : "password";
      toggleTokenBtn.textContent = show ? "Ẩn token" : "Hiện token";
    };

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "st-native-btn";
    resetBtn.textContent = "URL mặc định";
    resetBtn.onclick = () => {
      urlInput.value = DEFAULT_API_BASE_URL;
    };

    actions.append(saveBtn, toggleTokenBtn, resetBtn);
    pop.appendChild(actions);

    // Playlist sync section
    const divider = document.createElement("div");
    divider.className = "st-native-popover-divider";
    pop.appendChild(divider);

    const syncRow = document.createElement("div");
    syncRow.className = "st-native-popover-actions";
    const syncBtn = document.createElement("button");
    syncBtn.type = "button";
    syncBtn.className = "st-native-btn";
    syncBtn.textContent = "Đồng bộ Playlist lên Web";
    syncBtn.onclick = async () => {
      syncBtn.disabled = true;
      showMsg("info", "Đang đọc danh sách Playlist từ Spotify...");
      try {
        const collected = await collectSpotifyPlaylists();
        if (collected.length === 0) {
          showMsg("err", "Không tìm thấy playlist nào trong Spotify.");
        } else {
          showMsg("info", `Đang gửi ${collected.length} playlist lên Server...`);
          const res = await syncPlaylistsToServer(collected);
          showMsg(
            "ok",
            `Đã đồng bộ ${res.synced_playlists} playlist (${res.synced_tracks} bài) lên Web!`,
          );
          Spicetify.showNotification?.(
            `Spotify Translate: Đã đồng bộ ${res.synced_playlists} playlist lên Server`,
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Lỗi đồng bộ playlist";
        showMsg("err", msg);
      } finally {
        syncBtn.disabled = false;
      }
    };
    syncRow.appendChild(syncBtn);
    pop.appendChild(syncRow);
    pop.appendChild(msgBox);

    document.body.appendChild(pop);
  }

  function renderSublayersIntoDom(
    domLines: readonly ExtractedDomLine[],
    slots: [SecondaryLayerKind, SecondaryLayerKind],
    byLineId: Record<string, Partial<Record<SecondaryLayerKind, string>>>,
  ): void {
    if (prefs.mode === "off") {
      removeAllOverlays();
      return;
    }

    const [slot1, slot2] = slots;

    for (const line of domLines) {
      const entry = byLineId[line.id];
      const text1 = prefs.showSlot1 ? entry?.[slot1] : undefined;
      const text2 = prefs.showSlot2 ? entry?.[slot2] : undefined;

      let container = line.element.querySelector<HTMLElement>(`:scope > [${SUBLAYERS_ATTR}]`);
      if (!text1 && !text2) {
        container?.remove();
        continue;
      }

      const contentKey = `${slot1}:${text1 ?? ""}|${slot2}:${text2 ?? ""}`;
      if (container && container.dataset.stContentKey === contentKey) {
        continue;
      }

      if (!container) {
        container = document.createElement("div");
        container.className = "st-native-sublayers";
        container.setAttribute(SUBLAYERS_ATTR, "1");
        line.element.appendChild(container);
      }

      container.dataset.stContentKey = contentKey;
      container.replaceChildren();

      if (text1) {
        const row1 = document.createElement("div");
        row1.className = "st-native-subline";
        const tag1 = document.createElement("span");
        tag1.className = "st-native-tag";
        tag1.textContent = getLayerLabel(slot1);
        const span1 = document.createElement("span");
        span1.className = "st-native-text";
        span1.textContent = text1;
        row1.append(tag1, span1);
        container.appendChild(row1);
      }

      if (text2) {
        const row2 = document.createElement("div");
        row2.className = "st-native-subline st-native-subline-2";
        const tag2 = document.createElement("span");
        tag2.className = "st-native-tag";
        tag2.textContent = getLayerLabel(slot2);
        const span2 = document.createElement("span");
        span2.className = "st-native-text";
        span2.textContent = text2;
        row2.append(tag2, span2);
        container.appendChild(row2);
      }
    }
  }

  function renderToolbar(
    onAction: (opts: { forceRetranslate?: boolean; allowAiOnce?: boolean }) => void,
  ): void {
    const lyricsRoot = findNativeLyricsContainer();
    if (!lyricsRoot) {
      removeToolbar();
      return;
    }

    let bar = document.querySelector<HTMLElement>(`[${TOOLBAR_ATTR}]`);
    if (!bar) {
      bar = document.createElement("div");
      bar.setAttribute(TOOLBAR_ATTR, "1");
      document.body.appendChild(bar);
    }

    bar.replaceChildren();
    bar.onclick = null;

    // Collapsed pill mode: compact floating badge, translations STILL RUN normally!
    if (prefs.toolbarCollapsed) {
      bar.className = "st-native-toolbar st-native-toolbar-collapsed";
      const expandBtn = document.createElement("button");
      expandBtn.type = "button";
      expandBtn.className = "st-native-expand-btn";

      const dot = document.createElement("span");
      let dotClass = "st-native-dot";
      if (lastStatus.kind === "error" || lastStatus.kind === "auth-error") {
        dotClass += " st-native-dot-err";
      } else if (lastStatus.kind === "loading") {
        dotClass += " st-native-dot-loading";
      } else if (prefs.mode === "auto") {
        dotClass += " st-native-dot-auto";
      } else if (prefs.mode === "cache-only") {
        dotClass += " st-native-dot-cache";
      }
      dot.className = dotClass;

      const label = document.createElement("span");
      label.className = "st-native-collapsed-label";
      label.textContent =
        lastStatus.kind === "auth-error" || lastStatus.kind === "error" ? "ST !" : "ST ▸";

      const modeDesc =
        prefs.mode === "auto"
          ? "AI: Tự động"
          : prefs.mode === "cache-only"
            ? "Chỉ đã lưu"
            : "Đang tắt";
      expandBtn.title = `Mở thanh công cụ Spotify Translate (Alt+H) · ${modeDesc}${lastStatus.text ? ` · ${lastStatus.text}` : ""}`;
      expandBtn.onclick = (event) => {
        event.stopPropagation();
        prefs = { ...prefs, toolbarCollapsed: false };
        savePrefs(prefs);
        renderToolbar(onAction);
      };
      expandBtn.append(dot, label);
      bar.appendChild(expandBtn);
      return;
    }

    bar.className = "st-native-toolbar";
    bar.title = "";

    const slots = resolveSecondarySlots(lastSourceLang, prefs.zhSecondLayer);

    // 3-mode segmented selector: AI Tự động | Chỉ đã lưu | Tắt
    const modeGroup = document.createElement("div");
    modeGroup.className = "st-native-mode-group";

    const modes: Array<{
      value: TranslationMode;
      label: string;
      title: string;
      activeClass: string;
    }> = [
      {
        value: "auto",
        label: "AI: Tự động",
        title: "Đọc MySQL trước, chưa có thì tự động gọi Gemini dịch",
        activeClass: "st-native-mode-auto",
      },
      {
        value: "cache-only",
        label: "Chỉ đã lưu",
        title: "Không gọi Gemini API — chỉ hiển thị các bài đã dịch lưu trong MySQL",
        activeClass: "st-native-mode-cache",
      },
      {
        value: "off",
        label: "Tắt",
        title: "Ẩn hoàn toàn lời dịch",
        activeClass: "st-native-mode-off",
      },
    ];

    for (const item of modes) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `st-native-mode-btn ${prefs.mode === item.value ? item.activeClass : ""}`;
      btn.textContent = item.label;
      btn.title = item.title;
      btn.onclick = () => {
        if (prefs.mode === item.value) return;
        prefs = { ...prefs, mode: item.value };
        savePrefs(prefs);
        if (item.value === "off") {
          activeController?.abort();
          activeController = null;
          activeRequestKey = null;
          removeAllOverlays();
          renderToolbar(onAction);
          return;
        }
        scheduleScan(true);
      };
      modeGroup.appendChild(btn);
    }
    bar.appendChild(modeGroup);

    if (prefs.mode !== "off") {
      const langPill = document.createElement("span");
      langPill.className = "st-native-pill";
      langPill.textContent = `${getSourceLanguageLabel(lastSourceLang)} → ${getLayerLabel(slots[0])} + ${getLayerLabel(slots[1])}`;
      bar.appendChild(langPill);

      const btn1 = document.createElement("button");
      btn1.type = "button";
      btn1.className = `st-native-btn ${prefs.showSlot1 ? "st-native-btn-active" : ""}`;
      btn1.textContent = `${prefs.showSlot1 ? "✓" : "○"} ${getLayerLabel(slots[0])}`;
      btn1.onclick = () => {
        prefs = { ...prefs, showSlot1: !prefs.showSlot1 };
        savePrefs(prefs);
        scheduleScan(true);
      };
      bar.appendChild(btn1);

      const btn2 = document.createElement("button");
      btn2.type = "button";
      btn2.className = `st-native-btn ${prefs.showSlot2 ? "st-native-btn-active" : ""}`;
      btn2.textContent = `${prefs.showSlot2 ? "✓" : "○"} ${getLayerLabel(slots[1])}`;
      btn2.onclick = () => {
        prefs = { ...prefs, showSlot2: !prefs.showSlot2 };
        savePrefs(prefs);
        scheduleScan(true);
      };
      bar.appendChild(btn2);

      if (lastSourceLang === "zh") {
        const zhBtn = document.createElement("button");
        zhBtn.type = "button";
        zhBtn.className = "st-native-btn st-native-btn-active";
        zhBtn.textContent = `Trung → ${prefs.zhSecondLayer.toUpperCase()}`;
        zhBtn.onclick = () => {
          prefs = {
            ...prefs,
            zhSecondLayer: prefs.zhSecondLayer === "en" ? "vi" : "en",
          };
          savePrefs(prefs);
          scheduleScan(true);
        };
        bar.appendChild(zhBtn);
      }

      if (lastStatus.text) {
        const statusPill = document.createElement("span");
        statusPill.className = `st-native-pill ${
          lastStatus.kind === "ok"
            ? "st-native-pill-ok"
            : lastStatus.kind === "cache-miss"
              ? "st-native-pill-cache"
              : lastStatus.kind === "error" || lastStatus.kind === "auth-error"
                ? "st-native-pill-err"
                : ""
        }`;
        statusPill.textContent = lastStatus.text;
        bar.appendChild(statusPill);
      }

      if (lastStatus.kind === "auth-error") {
        const tokenBtn = document.createElement("button");
        tokenBtn.type = "button";
        tokenBtn.className = "st-native-btn st-native-btn-primary";
        tokenBtn.textContent = "Nhập Token";
        tokenBtn.onclick = () => openSettingsPopover();
        bar.appendChild(tokenBtn);
      } else if (lastStatus.kind === "cache-miss") {
        const translateNowBtn = document.createElement("button");
        translateNowBtn.type = "button";
        translateNowBtn.className = "st-native-btn st-native-btn-primary";
        translateNowBtn.textContent = "Dịch bài này";
        translateNowBtn.title = "Gọi Gemini dịch riêng bài này và lưu vào MySQL";
        translateNowBtn.onclick = () => onAction({ allowAiOnce: true });
        bar.appendChild(translateNowBtn);
      } else {
        const actionBtn = document.createElement("button");
        actionBtn.type = "button";
        actionBtn.className = "st-native-btn";
        actionBtn.textContent = lastStatus.kind === "error" ? "Thử lại" : "Dịch lại";
        actionBtn.onclick = () =>
          onAction({
            forceRetranslate: lastStatus.kind !== "error",
            allowAiOnce: true,
          });
        bar.appendChild(actionBtn);
      }
    }

    // Server Settings & Playlist Sync button
    const settingsBtn = document.createElement("button");
    settingsBtn.type = "button";
    settingsBtn.className = `st-native-btn st-native-btn-icon ${settingsOpen ? "st-native-btn-active" : ""}`;
    settingsBtn.textContent = "⚙";
    settingsBtn.title = "Cài đặt Server (URL, Token) & Đồng bộ Playlist";
    settingsBtn.onclick = () => openSettingsPopover();
    bar.appendChild(settingsBtn);

    // Collapse / Minimize toolbar button (keeps translating!)
    const collapseBtn = document.createElement("button");
    collapseBtn.type = "button";
    collapseBtn.className = "st-native-btn";
    collapseBtn.textContent = "▾ Thu gọn";
    collapseBtn.title = "Thu gọn thanh công cụ (vẫn tiếp tục dịch) · Phím tắt Alt+H";
    collapseBtn.onclick = (event) => {
      event.stopPropagation();
      removePopover();
      prefs = { ...prefs, toolbarCollapsed: true };
      savePrefs(prefs);
      renderToolbar(onAction);
    };
    bar.appendChild(collapseBtn);
  }

  function processLyricsPage(options?: {
    forceRetranslate?: boolean;
    allowAiOnce?: boolean;
  }): void {
    const forceRetranslate = options?.forceRetranslate ?? false;
    const allowAiOnce = options?.allowAiOnce ?? false;
    const triggerAction = (opts: { forceRetranslate?: boolean; allowAiOnce?: boolean }) =>
      processLyricsPage(opts);

    const container = findNativeLyricsContainer();
    if (!container) {
      activeController?.abort();
      activeController = null;
      activeRequestKey = null;
      removeToolbar();
      return;
    }

    if (prefs.mode === "off") {
      removeAllOverlays();
      renderToolbar(triggerAction);
      return;
    }

    const track = readCurrentTrack();
    const domLines = extractDomLines(container);
    if (!track || domLines.length === 0) {
      renderToolbar(triggerAction);
      return;
    }

    const sourceLang = detectSourceLanguage(domLines.map((line) => line.text));
    lastSourceLang = sourceLang;
    const slots = resolveSecondarySlots(sourceLang, prefs.zhSecondLayer);
    const cacheOnly = prefs.mode === "cache-only" && !allowAiOnce && !forceRetranslate;
    const baseCacheKey = `${computeSignature(track.uri, domLines)}:${sourceLang}:${slots.join("+")}`;
    const requestKey = `${baseCacheKey}:${cacheOnly ? "cache" : "ai"}`;

    if (!forceRetranslate) {
      const cached = memoryCache.get(baseCacheKey);
      // If we already have a complete translation in memory, reuse it in BOTH auto and cache-only modes!
      if (cached && (!cached.hasMissing || cacheOnly)) {
        lastStatus = cached.hasMissing
          ? { kind: "cache-miss", text: "Chưa dịch (chỉ xem cache)" }
          : {
              kind: "ok",
              text: cached.cached ? "Đã lưu MySQL" : "Đã dịch AI",
            };
        renderSublayersIntoDom(domLines, cached.slots, cached.byLineId);
        renderToolbar(triggerAction);
        return;
      }

      if (activeRequestKey === requestKey) {
        if (sourceLang === "zh") {
          const pyMap = computeLocalPinyinMap(domLines);
          const partial: Record<string, Partial<Record<SecondaryLayerKind, string>>> = {};
          for (const line of domLines) {
            partial[line.id] = pyMap[line.id] ? { pinyin: pyMap[line.id] } : {};
          }
          renderSublayersIntoDom(domLines, slots, partial);
        }
        renderToolbar(triggerAction);
        return;
      }
    }

    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;
    activeRequestKey = requestKey;

    // For Chinese songs, render local Pinyin immediately before backend responds
    if (sourceLang === "zh") {
      const pyMap = computeLocalPinyinMap(domLines);
      const partial: Record<string, Partial<Record<SecondaryLayerKind, string>>> = {};
      for (const line of domLines) {
        partial[line.id] = pyMap[line.id] ? { pinyin: pyMap[line.id] } : {};
      }
      renderSublayersIntoDom(domLines, slots, partial);
    }

    lastStatus = {
      kind: "loading",
      text: cacheOnly ? "Đang kiểm tra MySQL..." : "Đang dịch Gemini...",
    };
    renderToolbar(triggerAction);

    const inputLines: InputLine[] = domLines.map((line) => ({
      id: line.id,
      text: line.text,
    }));

    fetchDualLayerTranslations({
      track,
      sourceLang,
      zhSecondLayer: prefs.zhSecondLayer,
      lines: inputLines,
      lyricSource: "spotify-native-dom",
      forceRetranslate,
      cacheOnly,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) {
          return;
        }
        const hasMissing = result.missingTargets.length > 0;
        memoryCache.set(baseCacheKey, {
          sourceLang,
          slots: result.slots,
          byLineId: result.byLineId,
          cached: result.cached,
          hasMissing,
        });
        activeRequestKey = null;
        if (hasMissing) {
          lastStatus = { kind: "cache-miss", text: "Chưa dịch (chỉ xem cache)" };
        } else {
          lastStatus = {
            kind: "ok",
            text: result.cached ? "Đã lưu MySQL" : "Đã dịch AI",
          };
        }
        const latestContainer = findNativeLyricsContainer();
        if (latestContainer) {
          const latestLines = extractDomLines(latestContainer);
          renderSublayersIntoDom(latestLines, result.slots, result.byLineId);
        }
        renderToolbar(triggerAction);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        activeRequestKey = null;
        if (error instanceof ApiClientError && error.status === 401) {
          lastStatus = { kind: "auth-error", text: "Cần Access Token" };
          renderToolbar(triggerAction);
          return;
        }
        const rawMsg = error instanceof Error ? error.message : "Lỗi kết nối Server";
        const shortMsg = rawMsg.includes("Failed to fetch")
          ? "Mất kết nối Server"
          : rawMsg.slice(0, 56);
        lastStatus = { kind: "error", text: shortMsg };
        renderToolbar(triggerAction);
      });
  }

  function scheduleScan(immediate = false): void {
    if (scanTimer !== null) {
      window.clearTimeout(scanTimer);
      scanTimer = null;
    }
    if (immediate) {
      processLyricsPage();
      return;
    }
    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      processLyricsPage();
    }, 180);
  }

  // Keyboard shortcut Alt+H to collapse/expand toolbar without stopping translation
  window.addEventListener("keydown", (event: KeyboardEvent) => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.key.toLowerCase() !== "h") {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
      return;
    }
    if (!findNativeLyricsContainer()) {
      return;
    }
    event.preventDefault();
    removePopover();
    prefs = { ...prefs, toolbarCollapsed: !prefs.toolbarCollapsed };
    savePrefs(prefs);
    renderToolbar((opts) => processLyricsPage(opts));
  });

  const observer = new MutationObserver((mutations) => {
    const onlyOurs = mutations.every((mutation) => {
      const target = mutation.target as HTMLElement | null;
      return Boolean(
        target?.closest?.(`[${SUBLAYERS_ATTR}]`) ||
          target?.closest?.(`[${TOOLBAR_ATTR}]`) ||
          target?.closest?.(`[${POPOVER_ATTR}]`),
      );
    });
    if (!onlyOurs) {
      scheduleScan(false);
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });

  Spicetify.Player?.addEventListener?.("songchange", () => {
    activeController?.abort();
    activeController = null;
    activeRequestKey = null;
    removeAllOverlays();
    scheduleScan(false);
  });

  scheduleScan(true);
}

(function bootstrapExtension() {
  const wait = () => {
    if (typeof Spicetify !== "undefined" && Spicetify.Player && document.body) {
      startNativeLyricsOverlay();
      return;
    }
    window.setTimeout(wait, 250);
  };
  wait();
})();
