"use client";

import { useCallback, useEffect, useState } from "react";
import {
  fetchHealth,
  fetchTrackDetail,
  fetchTracks,
  type HealthResponse,
  type LibraryStats,
  type TargetLanguage,
  type TrackDetailResponse,
  type TrackFilterStatus,
  type TrackLibraryItem,
} from "@/lib/api-client";
import { getTargetShortLabel } from "@/lib/lyrics-helper";
import { AddTrackModal } from "./AddTrackModal";
import { TrackDetailPane } from "./TrackDetailPane";

export function LibraryStudio() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<TrackFilterStatus>("all");
  const [langFilter, setLangFilter] = useState<TargetLanguage | "all">("all");
  const [page, setPage] = useState(1);

  const [tracks, setTracks] = useState<TrackLibraryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<LibraryStats>({
    total_tracks: 0,
    translated_tracks: 0,
    untranslated_tracks: 0,
    total_translations: 0,
  });
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedTrackId, setSelectedTrackId] = useState<number | null>(null);
  const [detail, setDetail] = useState<TrackDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [refreshCounter, setRefreshCounter] = useState(0);

  // Check Backend & MySQL health on mount
  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setHealth(res);
          setHealthError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setHealth(null);
          setHealthError(true);
        }
      });
    return () => controller.abort();
  }, [refreshCounter]);

  // Fetch filtered track library
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchTracks({
        q: query,
        status: statusFilter,
        targetLanguage: langFilter,
        page,
        pageSize: 30,
        signal: controller.signal,
      })
        .then((res) => {
          if (controller.signal.aborted) return;
          setTracks(res.items);
          setTotal(res.total);
          setStats(res.stats);
          setListError(null);
          setLoadingList(false);
          setSelectedTrackId((prev) => {
            if (prev !== null && res.items.some((item) => item.id === prev)) {
              return prev;
            }
            return res.items[0]?.id ?? null;
          });
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          setListError(
            err instanceof Error
              ? err.message
              : "Không thể kết nối Backend API (chạy make dev-api & make db-up).",
          );
          setLoadingList(false);
        });
    }, 140);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, statusFilter, langFilter, page, refreshCounter]);

  // Fetch selected track detail
  useEffect(() => {
    if (selectedTrackId === null) {
      return;
    }
    const controller = new AbortController();
    fetchTrackDetail(selectedTrackId, controller.signal)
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
  }, [selectedTrackId, refreshCounter]);

  const handleSelectTrack = useCallback((id: number) => {
    if (id !== selectedTrackId) {
      setLoadingDetail(true);
      setSelectedTrackId(id);
    }
  }, [selectedTrackId]);

  const refreshAll = useCallback(async () => {
    setRefreshCounter((c) => c + 1);
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / 30));

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Sticky studio header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-sm font-bold text-emerald-400 ring-1 ring-emerald-500/30">
              ST
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight text-[var(--ink-primary)]">
                Spotify Translate
              </h1>
              <p className="text-xs text-[var(--ink-muted)]">
                Thư viện bài hát &amp; bản dịch 3 tầng
              </p>
            </div>
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
            <div className="relative w-full max-w-sm">
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm theo tên bài hát hoặc nghệ sĩ..."
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
              title="Trạng thái Backend FastAPI & MySQL"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  health && health.database === "up"
                    ? "bg-emerald-400"
                    : healthError
                      ? "bg-rose-400"
                      : "bg-amber-400"
                }`}
              />
              <span className="text-[var(--ink-secondary)]">
                {health
                  ? health.database === "up"
                    ? "API & MySQL sẵn sàng"
                    : "MySQL đang tắt"
                  : healthError
                    ? "API chưa bật"
                    : "Đang kiểm tra..."}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 cursor-pointer"
            >
              + Thêm bài hát
            </button>
          </div>
        </div>

        {/* Filter & stats strip */}
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)]/70 px-5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { value: "all", label: `Tất cả bài (${stats.total_tracks})` },
                { value: "translated", label: `Đã dịch (${stats.translated_tracks})` },
                {
                  value: "untranslated",
                  label: `Chưa dịch (${stats.untranslated_tracks})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.value);
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-1.5 font-medium transition cursor-pointer ${
                  statusFilter === tab.value
                    ? "bg-[var(--bg-elevated)] text-[var(--ink-primary)] ring-1 ring-[var(--border-strong)]"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[var(--ink-muted)]">Có bản dịch:</span>
            {(
              [
                { value: "all", label: "Mọi ngôn ngữ" },
                { value: "en", label: "EN" },
                { value: "vi", label: "VI" },
                { value: "zh", label: "Pinyin (ZH)" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setLangFilter(opt.value);
                  setPage(1);
                }}
                className={`rounded-lg px-2.5 py-1 font-medium transition cursor-pointer ${
                  langFilter === opt.value
                    ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                    : "text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
            <span className="ml-2 text-[var(--ink-muted)]">
              Tổng {stats.total_translations} bản dịch lưu trong MySQL
            </span>
          </div>
        </div>
      </header>

      {/* Main split-pane studio */}
      <main className="mx-auto grid max-w-[1380px] gap-5 px-5 py-5 lg:grid-cols-[370px_minmax(0,1fr)]">
        {/* Left pane: Track list */}
        <aside className="flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
            <span className="text-xs font-medium text-[var(--ink-secondary)]">
              Danh sách bài hát ({total})
            </span>
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              Làm mới
            </button>
          </div>

          {listError ? (
            <div className="p-5 text-sm text-rose-300">
              <p>{listError}</p>
              <button
                type="button"
                onClick={() => void refreshAll()}
                className="mt-3 rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/30 cursor-pointer"
              >
                Thử kết nối lại
              </button>
            </div>
          ) : loadingList ? (
            <div className="p-5 text-sm text-[var(--ink-muted)]">
              Đang tải danh sách bài hát...
            </div>
          ) : tracks.length === 0 ? (
            <div className="p-6 text-center">
              <p className="text-sm font-medium text-[var(--ink-primary)]">
                Chưa có bài hát nào khớp bộ lọc
              </p>
              <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
                Mở một bài trên Spotify kèm nút Lyrics (🎤) hoặc bấm &ldquo;+ Thêm bài hát&rdquo;
                để bắt đầu xây thư viện.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]/70">
              {tracks.map((track) => {
                const isSelected = track.id === selectedTrackId;
                return (
                  <li key={track.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectTrack(track.id)}
                      className={`w-full px-4 py-3.5 text-left transition cursor-pointer ${
                        isSelected
                          ? "bg-[var(--bg-elevated)] border-l-2 border-l-emerald-400"
                          : "hover:bg-[var(--bg-elevated)]/50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                          {track.title}
                        </p>
                        <span className="shrink-0 font-mono text-[11px] text-[var(--ink-muted)]">
                          {track.line_count} câu
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                        {track.artist}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {track.available_languages.length === 0 ? (
                          <span className="rounded-md bg-zinc-800 px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)]">
                            Chưa dịch
                          </span>
                        ) : (
                          track.available_languages.map((lang) => (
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
                          ))
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {totalPages > 1 && (
            <div className="mt-auto flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2.5 text-xs">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1 text-[var(--ink-secondary)] disabled:opacity-40 cursor-pointer"
              >
                Trang trước
              </button>
              <span className="text-[var(--ink-muted)]">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1 text-[var(--ink-secondary)] disabled:opacity-40 cursor-pointer"
              >
                Trang sau
              </button>
            </div>
          )}
        </aside>

        {/* Right pane: 3-layer detail & editor */}
        <TrackDetailPane
          detail={selectedTrackId === null ? null : detail}
          loading={loadingDetail}
          onRefresh={refreshAll}
          onDeletedTrack={() => {
            setSelectedTrackId(null);
            setDetail(null);
            setRefreshCounter((c) => c + 1);
          }}
        />
      </main>

      <AddTrackModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onCreated={(created) => {
          setAddModalOpen(false);
          setSelectedTrackId(created.id);
          setRefreshCounter((c) => c + 1);
        }}
      />
    </div>
  );
}
