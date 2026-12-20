import { LrcImportPanel } from "../features/lyrics/LrcImportPanel.tsx";
import { LyricsViewport } from "../features/lyrics/LyricsViewport.tsx";
import {
  getLayerLabel,
  getSourceLanguageLabel,
  resolveSecondarySlots,
} from "../features/lyrics/language-layers.ts";
import { findActiveLineIndex, formatTimestamp } from "../features/lyrics/sync.ts";
import type {
  LanguagePreference,
  LyricsDocument,
  ZhSecondLayer,
} from "../features/lyrics/types.ts";
import { useNowPlaying } from "../features/now-playing/useNowPlaying.ts";
import {
  LocalUserLrcProvider,
  clearUserLrc,
  saveUserLrc,
} from "../providers/local-lrc-provider.ts";
import {
  computeLocalPinyinMap,
  fetchDualLayerTranslations,
} from "../features/translation/translation-client.ts";

const API_BASE_URL = "http://127.0.0.1:4000";
const lrcProvider = new LocalUserLrcProvider();

interface HealthState {
  status: "idle" | "ok" | "error";
  label: string;
}

export function App() {
  const { useCallback, useEffect, useMemo, useState } = Spicetify.React;

  const { track, isPlaying, progressMs, seekTo } = useNowPlaying();

  const [lyrics, setLyrics] = useState<LyricsDocument | null>(null);
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [lyricsError, setLyricsError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [showImportPanel, setShowImportPanel] = useState(false);
  const [languagePref, setLanguagePref] = useState<LanguagePreference>("auto");
  const [zhSecondLayer, setZhSecondLayer] = useState<ZhSecondLayer>("en");
  const [showSlot1, setShowSlot1] = useState(true);
  const [showSlot2, setShowSlot2] = useState(true);
  const [userOffsetMs, setUserOffsetMs] = useState(0);
  const [translating, setTranslating] = useState(false);
  const [translateNotice, setTranslateNotice] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthState>({
    status: "idle",
    label: "API...",
  });

  const checkBackend = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(`${API_BASE_URL}/health`, {
        cache: "no-store",
        signal,
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as { database?: string };
      setHealth({
        status: "ok",
        label: data.database === "up" ? "API + DB OK" : "API OK (DB tắt)",
      });
    } catch {
      if (signal?.aborted) return;
      setHealth({ status: "error", label: "API offline" });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void checkBackend(controller.signal);
    return () => controller.abort();
  }, [checkBackend]);

  // Reset per-track transient UI state when track changes
  const trackUri = track?.uri ?? null;
  useEffect(() => {
    setLyrics(null);
    setLyricsError(null);
    setUserOffsetMs(0);
    setShowImportPanel(false);
    setTranslating(false);
    setTranslateNotice(null);
  }, [trackUri]);

  // Load lyrics for current track and abort stale requests on fast track switches
  useEffect(() => {
    if (!track) {
      setLyrics(null);
      setLoadingLyrics(false);
      return;
    }

    const controller = new AbortController();
    setLoadingLyrics(true);
    setLyricsError(null);

    const languageOverride = languagePref === "auto" ? undefined : languagePref;

    lrcProvider
      .getLyrics(track, controller.signal, {
        languageOverride,
        zhSecondLayer,
      })
      .then((doc) => {
        if (controller.signal.aborted) {
          return;
        }
        if (doc && (languageOverride ?? doc.detectedLanguage) === "zh") {
          const pyMap = computeLocalPinyinMap(doc.lines);
          const enrichedLines = doc.lines.map((line) => ({
            ...line,
            secondary: {
              ...line.secondary,
              pinyin: line.secondary.pinyin ?? pyMap[line.id],
            },
          }));
          setLyrics({ ...doc, lines: enrichedLines });
        } else {
          setLyrics(doc);
        }
        setLoadingLyrics(false);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        setLyrics(null);
        setLoadingLyrics(false);
        setLyricsError(
          error instanceof Error ? error.message : "Không thể tải lời bài hát.",
        );
      });

    return () => {
      controller.abort();
    };
  }, [track, reloadToken, languagePref, zhSecondLayer]);

  const effectiveSourceLang =
    languagePref === "auto" ? (lyrics?.detectedLanguage ?? "other") : languagePref;

  const secondarySlots = useMemo(
    () => resolveSecondarySlots(effectiveSourceLang, zhSecondLayer),
    [effectiveSourceLang, zhSecondLayer],
  );

  const activeIndex = useMemo(() => {
    if (!lyrics || !lyrics.isSynced) {
      return -1;
    }
    return findActiveLineIndex(lyrics.lines, progressMs, userOffsetMs);
  }, [lyrics, progressMs, userOffsetMs]);

  const handleSaveLrc = useCallback(
    (rawLrc: string) => {
      if (!track) return;
      saveUserLrc(track.uri, rawLrc);
      setShowImportPanel(false);
      setReloadToken((n) => n + 1);
    },
    [track],
  );

  const handleClearLrc = useCallback(() => {
    if (!track) return;
    clearUserLrc(track.uri);
    setLyrics(null);
    setShowImportPanel(false);
    setTranslateNotice(null);
    setReloadToken((n) => n + 1);
  }, [track]);

  const handleTranslateWithAi = useCallback(
    async (forceRetranslate = false) => {
      if (!track || !lyrics || lyrics.lines.length === 0) return;
      setTranslating(true);
      setTranslateNotice("Đang dịch bằng Gemini AI...");
      try {
        const result = await fetchDualLayerTranslations({
          track,
          sourceLang: effectiveSourceLang,
          zhSecondLayer,
          lines: lyrics.lines.map((line) => ({ id: line.id, text: line.text })),
          lyricSource: lyrics.source,
          forceRetranslate,
        });
        setLyrics((prev) => {
          if (!prev || prev.trackUri !== track.uri) return prev;
          return {
            ...prev,
            lines: prev.lines.map((line) => ({
              ...line,
              secondary: {
                ...line.secondary,
                ...result.byLineId[line.id],
              },
            })),
          };
        });
        setTranslateNotice(
          result.cached ? "Đã nạp từ MySQL cache" : "Đã dịch xong & lưu MySQL",
        );
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Không thể gọi Backend API";
        setTranslateNotice(`Lỗi: ${msg}`);
      } finally {
        setTranslating(false);
      }
    },
    [effectiveSourceLang, lyrics, track, zhSecondLayer],
  );

  return (
    <div className="st-root">
      <div className="st-shell">
        <header className="st-topbar">
          <div className="st-track-info">
            <div className="st-badges-row">
              <span className="st-badge">Spotify Translate</span>
              {lyrics && (
                <span
                  className={`st-pill ${
                    lyrics.isSynced ? "st-pill-synced" : "st-pill-static"
                  }`}
                >
                  {lyrics.isSynced ? "Lời đồng bộ" : "Lời tĩnh"}
                </span>
              )}
              {track && (
                <span className="st-pill st-pill-lang">
                  {getSourceLanguageLabel(effectiveSourceLang)} →{" "}
                  {getLayerLabel(secondarySlots[0])} +{" "}
                  {getLayerLabel(secondarySlots[1])}
                </span>
              )}
              <button
                type="button"
                className={`st-pill st-pill-btn ${
                  health.status === "ok"
                    ? "st-pill-ok"
                    : health.status === "error"
                      ? "st-pill-err"
                      : ""
                }`}
                onClick={() => void checkBackend()}
                title="Bấm để kiểm tra lại kết nối Backend API"
              >
                {health.label}
              </button>
            </div>

            {track ? (
              <>
                <h1 className="st-title">{track.title}</h1>
                <p className="st-subtitle">
                  {track.artist}
                  {track.album ? ` • ${track.album}` : ""} •{" "}
                  <span className="st-mono">
                    {formatTimestamp(progressMs)} / {formatTimestamp(track.durationMs)}
                  </span>{" "}
                  ({isPlaying ? "Đang phát" : "Tạm dừng"})
                </p>
              </>
            ) : (
              <>
                <h1 className="st-title">Chưa có bài đang phát</h1>
                <p className="st-subtitle">
                  Hãy phát một bài hát trên Spotify để đồng bộ lời, Pinyin và bản dịch.
                </p>
              </>
            )}
          </div>

          {track && (
            <div className="st-controls">
              <select
                className="st-select"
                aria-label="Ngôn ngữ lời gốc"
                value={languagePref}
                onChange={(event) =>
                  setLanguagePref(event.target.value as LanguagePreference)
                }
              >
                <option value="auto">Ngôn ngữ: Tự động</option>
                <option value="vi">Gốc: Tiếng Việt (EN + Pinyin)</option>
                <option value="en">Gốc: Tiếng Anh (VI + Pinyin)</option>
                <option value="zh">Gốc: Tiếng Trung (Pinyin + EN/VI)</option>
                <option value="other">Gốc: Khác (VI + EN)</option>
              </select>

              {effectiveSourceLang === "zh" && (
                <button
                  type="button"
                  className="st-chip-btn st-chip-btn-active"
                  onClick={() =>
                    setZhSecondLayer((prev) => (prev === "en" ? "vi" : "en"))
                  }
                  title="Chuyển nhanh ngôn ngữ dịch cho nhạc Trung"
                >
                  Dịch Trung → {zhSecondLayer === "en" ? "EN" : "VI"}
                </button>
              )}

              <button
                type="button"
                className={`st-chip-btn ${showSlot1 ? "st-chip-btn-active" : ""}`}
                onClick={() => setShowSlot1((v) => !v)}
              >
                {showSlot1 ? "✓" : "○"} {getLayerLabel(secondarySlots[0])}
              </button>

              <button
                type="button"
                className={`st-chip-btn ${showSlot2 ? "st-chip-btn-active" : ""}`}
                onClick={() => setShowSlot2((v) => !v)}
              >
                {showSlot2 ? "✓" : "○"} {getLayerLabel(secondarySlots[1])}
              </button>

              {lyrics?.isSynced && (
                <div className="st-offset-group" title="Chỉnh lệch thời gian lời">
                  <button
                    type="button"
                    className="st-offset-btn"
                    onClick={() => setUserOffsetMs((v) => v - 250)}
                  >
                    -0.25s
                  </button>
                  <button
                    type="button"
                    className="st-offset-val"
                    onClick={() => setUserOffsetMs(0)}
                  >
                    {userOffsetMs >= 0 ? `+${userOffsetMs}` : userOffsetMs}ms
                  </button>
                  <button
                    type="button"
                    className="st-offset-btn"
                    onClick={() => setUserOffsetMs((v) => v + 250)}
                  >
                    +0.25s
                  </button>
                </div>
              )}

              {lyrics && !showImportPanel && (
                <button
                  type="button"
                  className="st-button-secondary"
                  disabled={translating}
                  onClick={() => void handleTranslateWithAi(false)}
                >
                  {translating ? "Đang dịch..." : "Dịch AI (2 lớp)"}
                </button>
              )}

              <button
                type="button"
                className="st-button"
                onClick={() => setShowImportPanel((open) => !open)}
              >
                {showImportPanel
                  ? "Đóng trình nhập"
                  : lyrics
                    ? "Sửa / Đổi LRC"
                    : "Nhập LRC"}
              </button>
              {translateNotice && (
                <span className="st-pill st-pill-ok">{translateNotice}</span>
              )}
            </div>
          )}
        </header>

        <main className="st-main">
          {!track && (
            <div className="st-empty-card">
              <p className="st-empty-title">Bắt đầu nghe nhạc để hiển thị lời 3 tầng</p>
              <p className="st-empty-desc">
                Mỗi câu hát sẽ hiển thị Lời gốc cùng 2 lớp lời phụ: Việt → EN + Pinyin, Anh →
                VI + Pinyin, Trung → Pinyin + EN (có thể chuyển nhanh sang VI).
              </p>
            </div>
          )}

          {track && loadingLyrics && (
            <div className="st-empty-card">
              <p className="st-empty-title">Đang tải lời bài hát...</p>
            </div>
          )}

          {track && lyricsError && (
            <div className="st-empty-card">
              <p className="st-error-text">{lyricsError}</p>
              <button
                type="button"
                className="st-button"
                onClick={() => setReloadToken((n) => n + 1)}
              >
                Thử lại
              </button>
            </div>
          )}

          {track && !loadingLyrics && (showImportPanel || !lyrics) && (
            <LrcImportPanel
              trackTitle={track.title}
              initialText={lyrics?.rawText ?? ""}
              hasExistingLyrics={Boolean(lyrics)}
              onSave={handleSaveLrc}
              onClear={lyrics ? handleClearLrc : undefined}
              onCancel={lyrics ? () => setShowImportPanel(false) : undefined}
            />
          )}

          {track && !loadingLyrics && lyrics && !showImportPanel && (
            <LyricsViewport
              lines={lyrics.lines}
              isSynced={lyrics.isSynced}
              sourceLang={effectiveSourceLang}
              slots={secondarySlots}
              showSlot1={showSlot1}
              showSlot2={showSlot2}
              activeIndex={activeIndex}
              onSeek={seekTo}
            />
          )}
        </main>
      </div>
    </div>
  );
}
