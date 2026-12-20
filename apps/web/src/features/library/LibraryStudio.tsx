"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ApiAuthError,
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
import { AuthTokenModal } from "@/features/auth/AuthTokenModal";
import { PlaylistsView } from "@/features/playlists/PlaylistsView";
import { ServerDashboard } from "@/features/server/ServerDashboard";
import { AddTrackModal } from "./AddTrackModal";
import { TrackDetailPane } from "./TrackDetailPane";

type StudioTab = "library" | "playlists" | "server";

export function LibraryStudio() {
  const [activeTab, setActiveTab] = useState<StudioTab>("library");

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authReason, setAuthReason] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);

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

  const triggerAuthModal = useCallback((reason?: string) => {
    setNeedsAuth(true);
    setAuthReason(reason ?? null);
    setAuthModalOpen(true);
  }, []);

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
          setNeedsAuth(false);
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
          if (err instanceof ApiAuthError) {
            setNeedsAuth(true);
            setListError(err.message);
            setAuthReason(err.message);
            setAuthModalOpen(true);
          } else {
            setListError(
              err instanceof Error
                ? err.message
                : "Không thể kết nối Backend API trên Server.",
            );
          }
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

  const handleSelectTrack = useCallback(
    (id: number) => {
      if (id !== selectedTrackId) {
        setLoadingDetail(true);
        setSelectedTrackId(id);
      }
    },
    [selectedTrackId],
  );

  const handleOpenTrackFromPlaylist = useCallback((trackId: number) => {
    setActiveTab("library");
    setLoadingDetail(true);
    setSelectedTrackId(trackId);
  }, []);

  const refreshAll = useCallback(async () => {
    setRefreshCounter((c) => c + 1);
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / 30));

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Sticky studio header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/logo_text_nang_den_full.png"
                alt="dat"
                className="h-8 w-auto object-contain"
              />
              <span className="h-6 w-px bg-[var(--border-strong)]" aria-hidden="true" />
              <div>
                <h1 className="text-sm font-bold leading-tight text-[var(--ink-primary)]">
                  Spotify Translate
                </h1>
                <p className="text-[11px] text-[var(--ink-muted)]">
                  Studio lời dịch &amp; Server
                </p>
              </div>
            </div>

            {/* Top-level navigation tabs */}
            <nav className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 text-xs">
              {(
                [
                  { id: "library", label: "Thư viện" },
                  { id: "playlists", label: "Playlist" },
                  { id: "server", label: "Quản lý Server" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-lg px-3 py-1.5 font-semibold transition cursor-pointer ${
                    activeTab === tab.id
                      ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2.5">
            {activeTab === "library" && (
              <div className="relative w-full max-w-xs">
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
            )}

            <button
              type="button"
              onClick={() => {
                if (needsAuth) {
                  setAuthModalOpen(true);
                } else {
                  setActiveTab("server");
                }
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs hover:border-[var(--border-strong)] cursor-pointer"
              title="Bấm để xem trạng thái Server hoặc nhập Access Token"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  needsAuth
                    ? "bg-amber-400"
                    : health && health.database === "up"
                      ? "bg-emerald-400"
                      : healthError
                        ? "bg-rose-400"
                        : "bg-amber-400"
                }`}
              />
              <span className="text-[var(--ink-secondary)]">
                {needsAuth
                  ? "Cần nhập Token"
                  : health
                    ? health.database === "up"
                      ? "Server & MySQL sẵn sàng"
                      : "MySQL đang tắt"
                    : healthError
                      ? "Server chưa bật"
                      : "Đang kiểm tra..."}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
              title="Đổi Server URL hoặc Access Token"
            >
              Token
            </button>

            {activeTab === "library" && (
              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 cursor-pointer"
              >
                + Thêm bài hát
              </button>
            )}
          </div>
        </div>

        {/* Filter & stats strip (Library tab only) */}
        {activeTab === "library" && (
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
        )}
      </header>

      {/* Active tab body */}
      {activeTab === "server" ? (
        <ServerDashboard
          onRequireAuth={triggerAuthModal}
          onConfigChanged={() => {
            setNeedsAuth(false);
            setRefreshCounter((c) => c + 1);
          }}
        />
      ) : activeTab === "playlists" ? (
        <PlaylistsView
          onOpenLibraryTrack={handleOpenTrackFromPlaylist}
          onRequireAuth={triggerAuthModal}
        />
      ) : (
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
                <div className="mt-3 flex flex-wrap gap-2">
                  {needsAuth && (
                    <button
                      type="button"
                      onClick={() => setAuthModalOpen(true)}
                      className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 cursor-pointer"
                    >
                      Nhập Access Token
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void refreshAll()}
                    className="rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/30 cursor-pointer"
                  >
                    Thử kết nối lại
                  </button>
                </div>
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
      )}

      <AddTrackModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onCreated={(created) => {
          setAddModalOpen(false);
          setSelectedTrackId(created.id);
          setRefreshCounter((c) => c + 1);
        }}
      />

      <AuthTokenModal
        open={authModalOpen}
        reason={authReason}
        onClose={() => setAuthModalOpen(false)}
        onConnected={() => {
          setAuthModalOpen(false);
          setNeedsAuth(false);
          setRefreshCounter((c) => c + 1);
        }}
      />
    </div>
  );
}
