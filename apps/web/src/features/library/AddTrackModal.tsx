"use client";

import { useMemo, useState } from "react";
import {
  createTrack,
  requestBatchTranslation,
  type TrackDetailResponse,
} from "@/lib/api-client";
import {
  detectLanguageFromLines,
  getLanguageDisplayName,
  getRecommendedAiTargets,
  parseRawLyricsToLines,
} from "@/lib/lyrics-helper";

interface AddTrackModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (track: TrackDetailResponse) => void;
}

export function AddTrackModal({ open, onClose, onCreated }: AddTrackModalProps) {
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [externalId, setExternalId] = useState("");
  const [rawLyrics, setRawLyrics] = useState("");
  const [translateAfterSave, setTranslateAfterSave] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedLines = useMemo(() => parseRawLyricsToLines(rawLyrics), [rawLyrics]);
  const detectedLang = useMemo(
    () => detectLanguageFromLines(parsedLines),
    [parsedLines],
  );

  if (!open) return null;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim()) {
      setError("Nhập tên bài hát trước khi lưu.");
      return;
    }
    if (parsedLines.length === 0) {
      setError("Dán ít nhất 1 dòng lời bài hát hoặc nội dung file .lrc.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const created = await createTrack({
        title: title.trim(),
        artist: artist.trim() || "Không rõ nghệ sĩ",
        external_id: externalId.trim() || undefined,
        lines: parsedLines,
      });

      if (translateAfterSave) {
        const targets = getRecommendedAiTargets(detectedLang);
        if (targets.length > 0) {
          await requestBatchTranslation({
            track: {
              source: created.source,
              external_id: created.external_id,
              title: created.title,
              artist: created.artist,
              duration_ms: created.duration_ms,
            },
            lyric_source: created.lyric_source ?? "web-manual",
            source_language: detectedLang,
            target_languages: targets,
            lines: created.lines,
          });
        }
      }

      setTitle("");
      setArtist("");
      setExternalId("");
      setRawLyrics("");
      onCreated(created);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể thêm bài hát vào MySQL.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-track-title"
    >
      <div className="w-full max-w-xl rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="add-track-title"
              className="text-lg font-semibold text-[var(--ink-primary)]"
            >
              Thêm bài hát vào thư viện
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Dán lời thuần hoặc nội dung tệp .lrc — hệ thống tự tách dòng và lưu vào MySQL.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg px-2.5 py-1 text-sm text-[var(--ink-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            Đóng
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-[var(--ink-secondary)]">
                Tên bài hát
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ví dụ: Có Ai Thương Em Như Anh"
                className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-emerald-500 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[var(--ink-secondary)]">
                Nghệ sĩ
              </span>
              <input
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="Ví dụ: Tóc Tiên"
                className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-emerald-500 focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-[var(--ink-secondary)]">
              Spotify Track URI (tùy chọn — giúp khớp tự động khi nghe trên Spotify)
            </span>
            <input
              type="text"
              value={externalId}
              onChange={(e) => setExternalId(e.target.value)}
              placeholder="spotify:track:..."
              className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 font-mono text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-emerald-500 focus:outline-none"
            />
          </label>

          <label className="block">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--ink-secondary)]">
                Lời bài hát (hỗ trợ .lrc hoặc từng dòng thường)
              </span>
              <span className="text-xs text-[var(--ink-muted)]">
                {parsedLines.length} dòng
                {parsedLines.length > 0
                  ? ` · Nhận diện: ${getLanguageDisplayName(detectedLang)}`
                  : ""}
              </span>
            </div>
            <textarea
              rows={7}
              value={rawLyrics}
              onChange={(e) => setRawLyrics(e.target.value)}
              placeholder={"[00:12.00]Đường về chiều mưa rơi\n[00:16.50]Thấy anh cùng ai bước chung"}
              className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-emerald-500 focus:outline-none"
            />
          </label>

          <label className="flex items-center gap-2.5 text-sm text-[var(--ink-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={translateAfterSave}
              onChange={(e) => setTranslateAfterSave(e.target.checked)}
              className="h-4 w-4 rounded accent-emerald-500"
            />
            Dịch ngay bằng Gemini AI sau khi lưu ({getRecommendedAiTargets(detectedLang).join(" + ")})
          </label>

          {error && (
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-sm text-rose-300">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-[var(--border-strong)] px-4 py-2 text-sm font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60 cursor-pointer"
            >
              {submitting
                ? translateAfterSave
                  ? "Đang lưu & dịch..."
                  : "Đang lưu..."
                : "Thêm bài hát"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
