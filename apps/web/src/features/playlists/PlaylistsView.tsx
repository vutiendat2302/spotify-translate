"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiAuthError,
  deletePlaylist,
  fetchPlaylistDetail,
  fetchPlaylists,
  translatePlaylistTrack,
  type PlaylistDetailResponse,
  type PlaylistSummary,
  type PlaylistTrackItem,
  type TranslatePlaylistTrackResponse,
} from "@/lib/api-client";
import { getTargetShortLabel } from "@/lib/lyrics-helper";

interface PlaylistsViewProps {
  onOpenLibraryTrack: (trackId: number) => void;
  onRequireAuth: (reason?: string) => void;
}

interface BatchState {
  running: boolean;
  playlistId: number;
  total: number;
  completed: number;
  translated: number;
  skipped: number;
  failed: number;
  currentTitle: string;
}

function formatDuration(ms: number | null): string {
  if (!ms || ms <= 0) return "—";
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function PlaylistsView({
  onOpenLibraryTrack,
  onRequireAuth,
}: PlaylistsViewProps) {
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<PlaylistDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const [busyPositions, setBusyPositions] = useState<Record<number, boolean>>({});
  const [trackResults, setTrackResults] = useState<
    Record<string, TranslatePlaylistTrackResponse>
  >({});
  const [delaySeconds, setDelaySeconds] = useState<number>(6);
  const [batch, setBatch] = useState<BatchState | null>(null);
  const cancelBatchRef = useRef(false);

  async function sleepWithCancel(seconds: number, onTick?: (remaining: number) => void) {
    for (let left = seconds; left > 0; left--) {
      if (cancelBatchRef.current) return;
      onTick?.(left);
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
    }
  }

  const triggerRefresh = useCallback(() => {
    setLoadingList(true);
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchPlaylists(controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setPlaylists(res.items);
        setError(null);
        setLoadingList(false);
        setSelectedId((prev) => {
          if (prev !== null && res.items.some((p) => p.id === prev)) return prev;
          return res.items[0]?.id ?? null;
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiAuthError) {
          setError(err.message);
          onRequireAuth(err.message);
        } else {
          setError(
            err instanceof Error ? err.message : "Không thể tải danh sách playlist.",
          );
        }
        setLoadingList(false);
      });
    return () => controller.abort();
  }, [onRequireAuth, refreshTick]);

  useEffect(() => {
    if (selectedId === null) {
      return;
    }
    const controller = new AbortController();
    fetchPlaylistDetail(selectedId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setDetail(res);
          setLoadingDetail(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setDetail(null);
          setLoadingDetail(false);
        }
      });
    return () => controller.abort();
  }, [selectedId, refreshTick]);

  const handleSelectPlaylist = useCallback(
    (id: number) => {
      if (id !== selectedId) {
        setLoadingDetail(true);
        setSelectedId(id);
      }
    },
    [selectedId],
  );

  const applyTrackResultLocally = useCallback(
    (playlistId: number, result: TranslatePlaylistTrackResponse) => {
      setTrackResults((prev) => ({
        ...prev,
        [`${playlistId}:${result.position}`]: result,
      }));

      if (result.track_id !== null && result.available_languages.length > 0) {
        setDetail((prev) => {
          if (!prev || prev.id !== playlistId) return prev;
          const updatedTracks = prev.tracks.map((tr) =>
            tr.position === result.position || tr.external_id === result.external_id
              ? {
                  ...tr,
                  library_track_id: result.track_id,
                  available_languages: result.available_languages,
                }
              : tr,
          );
          const uniqueTranslated = new Set(
            updatedTracks
              .filter((tr) => tr.available_languages.length > 0)
              .map((tr) => tr.external_id),
          ).size;
          const uniqueSaved = new Set(
            updatedTracks
              .filter((tr) => tr.library_track_id !== null)
              .map((tr) => tr.external_id),
          ).size;
          return {
            ...prev,
            saved_track_count: uniqueSaved,
            translated_track_count: uniqueTranslated,
            tracks: updatedTracks,
          };
        });

        setPlaylists((prev) =>
          prev.map((pl) => {
            if (pl.id !== playlistId) return pl;
            // Optimistic increment; exact count refreshes on next reload
            if (result.status === "translated") {
              return {
                ...pl,
                translated_track_count: Math.min(
                  pl.track_count,
                  pl.translated_track_count + 1,
                ),
              };
            }
            return pl;
          }),
        );
      }
    },
    [],
  );

  async function handleTranslateSingle(playlistId: number, track: PlaylistTrackItem) {
    setBusyPositions((prev) => ({ ...prev, [track.position]: true }));
    try {
      const res = await translatePlaylistTrack(playlistId, track.position, false);
      applyTrackResultLocally(playlistId, res);
    } catch (err) {
      if (err instanceof ApiAuthError) {
        onRequireAuth(err.message);
      } else {
        setTrackResults((prev) => ({
          ...prev,
          [`${playlistId}:${track.position}`]: {
            status: "error",
            position: track.position,
            external_id: track.external_id,
            title: track.title,
            artist: track.artist,
            track_id: track.library_track_id,
            source_language: null,
            lyric_source: null,
            line_count: 0,
            available_languages: track.available_languages,
            message: err instanceof Error ? err.message : "Lỗi gọi API dịch bài hát.",
          },
        }));
      }
    } finally {
      setBusyPositions((prev) => ({ ...prev, [track.position]: false }));
    }
  }

  async function handleTranslateAllUntranslated(pl: PlaylistDetailResponse) {
    const queue = pl.tracks.filter((tr) => tr.available_languages.length === 0);
    if (queue.length === 0) return;

    cancelBatchRef.current = false;
    setBatch({
      running: true,
      playlistId: pl.id,
      total: queue.length,
      completed: 0,
      translated: 0,
      skipped: 0,
      failed: 0,
      currentTitle: queue[0]?.title ?? "",
    });

    let translated = 0;
    let skipped = 0;
    let failed = 0;

    for (let i = 0; i < queue.length; i++) {
      if (cancelBatchRef.current) break;
      const track = queue[i]!;
      setBatch({
        running: true,
        playlistId: pl.id,
        total: queue.length,
        completed: i,
        translated,
        skipped,
        failed,
        currentTitle: track.title,
      });
      setBusyPositions((prev) => ({ ...prev, [track.position]: true }));

      let didCallAi = false;
      try {
        let res = await translatePlaylistTrack(pl.id, track.position, false);

        // If all Gemini models are temporarily in cooldown, wait 30s once and retry cleanly
        if (res.status === "rate_limited" && !cancelBatchRef.current) {
          await sleepWithCancel(30, (left) => {
            setBatch({
              running: true,
              playlistId: pl.id,
              total: queue.length,
              completed: i,
              translated,
              skipped,
              failed,
              currentTitle: `Đang chờ hồi quota Gemini (${left}s) trước khi dịch tiếp: ${track.title}`,
            });
          });
          if (!cancelBatchRef.current) {
            setBatch({
              running: true,
              playlistId: pl.id,
              total: queue.length,
              completed: i,
              translated,
              skipped,
              failed,
              currentTitle: `Thử lại: ${track.title}`,
            });
            res = await translatePlaylistTrack(pl.id, track.position, false);
          }
        }

        applyTrackResultLocally(pl.id, res);
        if (res.status === "translated") {
          translated += 1;
          didCallAi = true;
        } else if (res.status === "already_translated") {
          translated += 1;
        } else if (res.status === "not_found" || res.status === "instrumental") {
          skipped += 1;
        } else {
          failed += 1;
        }
      } catch (err) {
        if (err instanceof ApiAuthError) {
          onRequireAuth(err.message);
          cancelBatchRef.current = true;
          break;
        }
        failed += 1;
        setTrackResults((prev) => ({
          ...prev,
          [`${pl.id}:${track.position}`]: {
            status: "error",
            position: track.position,
            external_id: track.external_id,
            title: track.title,
            artist: track.artist,
            track_id: track.library_track_id,
            source_language: null,
            lyric_source: null,
            line_count: 0,
            available_languages: track.available_languages,
            message: err instanceof Error ? err.message : "Lỗi gọi API dịch.",
          },
        }));
      } finally {
        setBusyPositions((prev) => ({ ...prev, [track.position]: false }));
      }

      // Gentle cooldown between songs when Gemini was actually called (prevents RPM spikes)
      if (didCallAi && delaySeconds > 0 && i + 1 < queue.length && !cancelBatchRef.current) {
        await sleepWithCancel(delaySeconds, (left) => {
          setBatch({
            running: true,
            playlistId: pl.id,
            total: queue.length,
            completed: i + 1,
            translated,
            skipped,
            failed,
            currentTitle: `Nghỉ nhịp chống rate limit (${left}s) trước bài tiếp theo...`,
          });
        });
      }
    }

    setBatch((prev) =>
      prev
        ? {
            ...prev,
            running: false,
            completed: translated + skipped + failed,
            translated,
            skipped,
            failed,
            currentTitle: cancelBatchRef.current ? "Đã dừng theo yêu cầu" : "Hoàn tất",
          }
        : null,
    );
    // Refresh exact counts from server after batch ends
    setRefreshTick((t) => t + 1);
  }

  async function handleDelete(pl: PlaylistSummary) {
    if (!window.confirm(`Xóa playlist "${pl.name}" khỏi danh sách đã đồng bộ?`)) {
      return;
    }
    try {
      await deletePlaylist(pl.id);
      setSelectedId(null);
      setDetail(null);
      triggerRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xóa playlist.");
    }
  }

  const untranslatedCount = useMemo(() => {
    if (!detail) return 0;
    return detail.tracks.filter((tr) => tr.available_languages.length === 0).length;
  }, [detail]);

  const isBatchRunningThisPlaylist = Boolean(
    batch?.running && detail && batch.playlistId === detail.id,
  );

  return (
    <main className="mx-auto grid max-w-[1380px] gap-5 px-5 py-5 lg:grid-cols-[370px_minmax(0,1fr)]">
      {/* Left pane: Playlist list */}
      <aside className="flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <span className="text-xs font-medium text-[var(--ink-secondary)]">
            Playlist Spotify ({playlists.length})
          </span>
          <button
            type="button"
            onClick={() => triggerRefresh()}
            className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            Làm mới
          </button>
        </div>

        {error ? (
          <div className="p-5 text-sm text-rose-300">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => triggerRefresh()}
              className="mt-3 rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/30 cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : loadingList ? (
          <div className="p-5 text-sm text-[var(--ink-muted)]">
            Đang tải danh sách playlist...
          </div>
        ) : playlists.length === 0 ? (
          <div className="p-6 text-center">
            <p className="text-sm font-medium text-[var(--ink-primary)]">
              Chưa có playlist nào được đồng bộ
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[var(--ink-muted)]">
              Mở Spotify Desktop → màn hình Lyrics (🎤) → bấm nút{" "}
              <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono">⚙</span> →
              chọn <strong className="text-[var(--ink-secondary)]">Đồng bộ Playlist lên Web</strong>.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]/70">
            {playlists.map((pl) => {
              const isSelected = pl.id === selectedId;
              const pct =
                pl.track_count > 0
                  ? Math.round((pl.translated_track_count / pl.track_count) * 100)
                  : 0;
              return (
                <li key={pl.id}>
                  <button
                    type="button"
                    onClick={() => handleSelectPlaylist(pl.id)}
                    className={`w-full px-4 py-3.5 text-left transition cursor-pointer ${
                      isSelected
                        ? "bg-[var(--bg-elevated)] border-l-2 border-l-emerald-400"
                        : "hover:bg-[var(--bg-elevated)]/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                        {pl.name}
                      </p>
                      <span className="shrink-0 font-mono text-[11px] text-emerald-300">
                        {pl.translated_track_count}/{pl.track_count}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                      {pl.owner_name ?? "Spotify"} · Đã dịch {pct}%
                    </p>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      {/* Right pane: Playlist tracks */}
      <section className="flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {loadingDetail ? (
          <div className="flex min-h-[380px] items-center justify-center p-8 text-sm text-[var(--ink-muted)]">
            Đang tải chi tiết playlist...
          </div>
        ) : !detail || selectedId === null ? (
          <div className="flex min-h-[380px] flex-col items-center justify-center p-10 text-center">
            <p className="text-base font-medium text-[var(--ink-primary)]">
              Chọn một playlist ở bên trái
            </p>
            <p className="mt-2 max-w-md text-xs text-[var(--ink-muted)]">
              Bạn có thể bấm dịch trực tiếp từng bài hoặc dịch cả playlist ngay tại đây (server tự
              lấy lời qua LRCLIB + dịch Gemini và lưu MySQL dùng chung với Spotify Desktop).
            </p>
          </div>
        ) : (
          <>
            <div className="border-b border-[var(--border-subtle)] p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="truncate text-2xl font-bold text-[var(--ink-primary)]">
                    {detail.name}
                  </h2>
                  <p className="mt-1 text-sm text-[var(--ink-secondary)]">
                    {detail.owner_name ?? "Spotify"} · {detail.track_count} bài hát · Đã dịch{" "}
                    <span className="font-semibold text-emerald-400">
                      {detail.translated_track_count}
                    </span>{" "}
                    bài trong MySQL
                  </p>
                  {detail.description && (
                    <p className="mt-1 text-xs text-[var(--ink-muted)]">{detail.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!isBatchRunningThisPlaylist && untranslatedCount > 0 && (
                    <select
                      value={delaySeconds}
                      onChange={(e) => setDelaySeconds(Number(e.target.value))}
                      title="Thời gian nghỉ giữa các bài để tránh dính giới hạn RPM của Gemini"
                      className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs text-[var(--ink-secondary)] focus:border-emerald-500 focus:outline-none"
                    >
                      <option value={3}>Nghỉ 3s / bài (Nhanh)</option>
                      <option value={6}>Nghỉ 6s / bài (An toàn)</option>
                      <option value={10}>Nghỉ 10s / bài (Siêu nhẹ)</option>
                    </select>
                  )}

                  {isBatchRunningThisPlaylist ? (
                    <button
                      type="button"
                      onClick={() => {
                        cancelBatchRef.current = true;
                      }}
                      className="rounded-xl border border-amber-500/45 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                    >
                      Dừng dịch hàng loạt
                    </button>
                  ) : (
                    untranslatedCount > 0 && (
                      <button
                        type="button"
                        disabled={Boolean(batch?.running)}
                        onClick={() => void handleTranslateAllUntranslated(detail)}
                        className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                      >
                        Dịch cả Playlist ({untranslatedCount} bài chưa dịch)
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    disabled={isBatchRunningThisPlaylist}
                    onClick={() => void handleDelete(detail)}
                    className="rounded-xl border border-rose-500/35 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/10 disabled:opacity-40 cursor-pointer"
                  >
                    Xóa playlist
                  </button>
                </div>
              </div>

              {/* Live batch translation progress banner */}
              {batch && batch.playlistId === detail.id && (
                <div className="mt-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-[var(--ink-primary)]">
                      {batch.running
                        ? `Đang lấy lời & dịch (${batch.completed + 1}/${batch.total}): ${batch.currentTitle}`
                        : `${batch.currentTitle} (${batch.completed}/${batch.total} bài)`}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                      Thành công: <strong className="text-emerald-300">{batch.translated}</strong> ·
                      Bỏ qua: <strong className="text-amber-300">{batch.skipped}</strong> · Lỗi:{" "}
                      <strong className="text-rose-300">{batch.failed}</strong>
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{
                        width: `${
                          batch.total > 0
                            ? Math.round((batch.completed / batch.total) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="divide-y divide-[var(--border-subtle)] px-6 py-2">
              {detail.tracks.map((track, idx) => {
                const isBusy = Boolean(busyPositions[track.position]);
                const result = trackResults[`${detail.id}:${track.position}`];
                const isTranslated = track.available_languages.length > 0;

                return (
                  <div
                    key={`${track.position}-${track.external_id}`}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-7 shrink-0 font-mono text-xs text-[var(--ink-muted)]">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                          {track.title}
                        </p>
                        <p className="truncate text-xs text-[var(--ink-muted)]">
                          {track.artist}
                          {track.album ? ` · ${track.album}` : ""}
                        </p>
                        {result && result.status !== "translated" && result.status !== "already_translated" && (
                          <p
                            className={`mt-1 text-[11px] ${
                              result.status === "error" ? "text-rose-300" : "text-amber-300"
                            }`}
                          >
                            {result.message}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                        {formatDuration(track.duration_ms)}
                      </span>

                      {isTranslated ? (
                        <div className="flex items-center gap-1">
                          {track.available_languages.map((lang) => (
                            <span
                              key={lang}
                              className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                                lang === "zh"
                                  ? "bg-amber-500/15 text-amber-300"
                                  : "bg-sky-500/15 text-sky-300"
                              }`}
                            >
                              {getTargetShortLabel(lang)}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="rounded-md bg-zinc-800 px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)]">
                          {isBusy
                            ? "Đang lấy lời & dịch..."
                            : result?.status === "not_found"
                              ? "Không thấy lời"
                              : result?.status === "instrumental"
                                ? "Không lời"
                                : "Chưa dịch"}
                        </span>
                      )}

                      {track.library_track_id !== null && isTranslated ? (
                        <button
                          type="button"
                          onClick={() => onOpenLibraryTrack(track.library_track_id!)}
                          className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                        >
                          Mở bản dịch
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy || isBatchRunningThisPlaylist}
                          onClick={() => void handleTranslateSingle(detail.id, track)}
                          className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--ink-primary)] hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy
                            ? "Đang dịch..."
                            : result?.status === "error" ||
                                result?.status === "not_found" ||
                                result?.status === "rate_limited"
                              ? "Thử dịch lại"
                              : "Dịch bài này"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </main>
  );
}
