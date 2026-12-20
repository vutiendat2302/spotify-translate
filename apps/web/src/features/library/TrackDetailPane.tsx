"use client";

import { useMemo, useState } from "react";
import {
  deleteTrack,
  deleteTranslation,
  patchTranslationLines,
  requestBatchTranslation,
  type TargetLanguage,
  type TrackDetailResponse,
  type TrackTranslationDetail,
  type TrackTranslationLine,
} from "@/lib/api-client";
import {
  detectLanguageFromLines,
  getLanguageDisplayName,
  getRecommendedAiTargets,
  getTargetShortLabel,
  renderPinyinFromChinese,
} from "@/lib/lyrics-helper";

interface TrackDetailPaneProps {
  detail: TrackDetailResponse | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onDeletedTrack: () => void;
}

interface EditingCell {
  translationId: number;
  lineId: string;
  targetLang: TargetLanguage;
  value: string;
}

export function TrackDetailPane({
  detail,
  loading,
  onRefresh,
  onDeletedTrack,
}: TrackDetailPaneProps) {
  const [editing, setEditing] = useState<EditingCell | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null,
  );

  const detectedLang = useMemo(
    () => (detail ? detectLanguageFromLines(detail.lines) : "other"),
    [detail],
  );

  const translationsByLang = useMemo(() => {
    const map = new Map<TargetLanguage, TrackTranslationDetail>();
    if (!detail) return map;
    for (const tr of detail.translations) {
      map.set(tr.target_language, tr);
    }
    return map;
  }, [detail]);

  const lineMapsByLang = useMemo(() => {
    const result = new Map<TargetLanguage, Map<string, TrackTranslationLine>>();
    for (const [lang, tr] of translationsByLang.entries()) {
      const inner = new Map<string, TrackTranslationLine>();
      for (const row of tr.lines) {
        inner.set(row.id, row);
      }
      result.set(lang, inner);
    }
    return result;
  }, [translationsByLang]);

  if (loading) {
    return (
      <div className="flex h-full min-h-[420px] items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-sm text-[var(--ink-muted)]">
        Đang tải chi tiết bài hát...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/50 p-10 text-center">
        <p className="text-base font-medium text-[var(--ink-primary)]">
          Chọn một bài hát ở danh sách bên trái
        </p>
        <p className="mt-2 max-w-md text-sm text-[var(--ink-muted)]">
          Bạn có thể xem toàn bộ lời gốc cùng các bản dịch (Tiếng Anh, Tiếng Việt, Pinyin),
          sửa tay từng câu hoặc dịch bổ sung ngay tại đây.
        </p>
      </div>
    );
  }

  const currentDetail = detail;
  const recommendedTargets = getRecommendedAiTargets(detectedLang);
  const missingTargets = recommendedTargets.filter((t) => !translationsByLang.has(t));

  async function runTranslate(targets: TargetLanguage[], forceRetranslate: boolean) {
    if (targets.length === 0) return;
    setBusyAction(forceRetranslate ? "retranslate" : "translate");
    setNotice(null);
    try {
      await requestBatchTranslation({
        track: {
          source: currentDetail.source,
          external_id: currentDetail.external_id,
          title: currentDetail.title,
          artist: currentDetail.artist,
          duration_ms: currentDetail.duration_ms,
        },
        lyric_source: currentDetail.lyric_source ?? "web-manual",
        source_language: detectedLang,
        target_languages: targets,
        lines: currentDetail.lines,
        force_retranslate: forceRetranslate,
      });
      await onRefresh();
      setNotice({
        kind: "ok",
        text: forceRetranslate
          ? "Đã dịch lại (các dòng sửa tay vẫn được giữ nguyên)."
          : "Đã dịch xong và lưu vào MySQL.",
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Không thể gọi dịch vụ dịch.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveEdit() {
    if (!editing) return;
    const trimmed = editing.value.trim();
    if (!trimmed) return;
    setSavingEdit(true);
    setNotice(null);
    try {
      await patchTranslationLines(editing.translationId, [
        { id: editing.lineId, translation: trimmed },
      ]);
      setEditing(null);
      await onRefresh();
      setNotice({ kind: "ok", text: "Đã lưu chỉnh sửa thủ công vào MySQL." });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Không thể lưu chỉnh sửa.",
      });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteTranslation(tr: TrackTranslationDetail) {
    const label = getTargetShortLabel(tr.target_language);
    if (!window.confirm(`Xóa bản dịch ${label} của bài "${currentDetail.title}"?`)) {
      return;
    }
    setBusyAction(`del-tr-${tr.id}`);
    setNotice(null);
    try {
      await deleteTranslation(tr.id);
      await onRefresh();
      setNotice({ kind: "ok", text: `Đã xóa bản dịch ${label}.` });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Không thể xóa bản dịch.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteTrack() {
    if (
      !window.confirm(
        `Xóa hoàn toàn bài "${currentDetail.title}" và mọi bản dịch liên quan khỏi MySQL?`,
      )
    ) {
      return;
    }
    setBusyAction("del-track");
    try {
      await deleteTrack(currentDetail.id);
      onDeletedTrack();
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : "Không thể xóa bài hát.",
      });
      setBusyAction(null);
    }
  }

  const orderedLangs = (["vi", "en", "zh"] as TargetLanguage[]).filter((lang) =>
    translationsByLang.has(lang),
  );

  return (
    <section className="flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      {/* Track header */}
      <div className="border-b border-[var(--border-subtle)] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="truncate text-2xl font-bold tracking-tight text-[var(--ink-primary)]">
              {currentDetail.title}
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-secondary)]">
              {currentDetail.artist} · {currentDetail.lines.length} dòng lời · Gốc:{" "}
              <span className="text-[var(--ink-primary)]">
                {getLanguageDisplayName(detectedLang)}
              </span>
            </p>
            <p className="mt-1 font-mono text-xs text-[var(--ink-muted)]">
              {currentDetail.external_id}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {missingTargets.length > 0 && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runTranslate(missingTargets, false)}
                className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60 cursor-pointer"
              >
                {busyAction === "translate"
                  ? "Đang dịch AI..."
                  : `Dịch bổ sung (${missingTargets.map(getTargetShortLabel).join(" + ")})`}
              </button>
            )}

            {orderedLangs.length > 0 && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runTranslate(orderedLangs, true)}
                className="rounded-xl border border-[var(--border-strong)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-60 cursor-pointer"
              >
                {busyAction === "retranslate" ? "Đang dịch lại..." : "Dịch lại bằng AI"}
              </button>
            )}

            {detectedLang === "zh" && !translationsByLang.has("vi") && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runTranslate(["vi"], false)}
                className="rounded-xl border border-[var(--border-strong)] px-3.5 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
              >
                Thêm dịch VI
              </button>
            )}

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleDeleteTrack()}
              className="rounded-xl border border-rose-500/35 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/10 cursor-pointer"
            >
              Xóa bài
            </button>
          </div>
        </div>

        {/* Active translation packages bar */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {orderedLangs.length === 0 ? (
            <span className="text-xs text-[var(--ink-muted)]">
              Chưa có bản dịch nào lưu trong MySQL cho bài này.
            </span>
          ) : (
            orderedLangs.map((lang) => {
              const tr = translationsByLang.get(lang)!;
              return (
                <div
                  key={tr.id}
                  className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs"
                >
                  <span
                    className={
                      lang === "zh"
                        ? "font-semibold text-[var(--accent-amber)]"
                        : "font-semibold text-[var(--accent-sky)]"
                    }
                  >
                    {getTargetShortLabel(lang)}
                  </span>
                  <span className="text-[var(--ink-muted)]">{tr.model}</span>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleDeleteTranslation(tr)}
                    title={`Xóa bản dịch ${getTargetShortLabel(lang)}`}
                    className="ml-1 text-[var(--ink-muted)] hover:text-rose-400 cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              );
            })
          )}
        </div>

        {notice && (
          <p
            className={`mt-3 rounded-xl px-3.5 py-2 text-xs ${
              notice.kind === "ok"
                ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border border-rose-500/30 bg-rose-500/10 text-rose-300"
            }`}
          >
            {notice.text}
          </p>
        )}
      </div>

      {/* 3-layer lyrics table/editor */}
      <div className="divide-y divide-[var(--border-subtle)] px-6 py-2">
        {currentDetail.lines.map((line, index) => {
          const directChinesePinyin =
            detectedLang === "zh" ? renderPinyinFromChinese(line.text) : "";

          return (
            <div key={line.id} className="py-4">
              <div className="flex items-baseline gap-3">
                <span className="w-8 shrink-0 font-mono text-xs text-[var(--ink-muted)]">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <p className="text-base font-semibold leading-snug text-[var(--ink-primary)]">
                  {line.text}
                </p>
              </div>

              <div className="mt-2 space-y-1.5 pl-11">
                {directChinesePinyin && (
                  <div className="flex items-baseline gap-2.5 text-sm">
                    <span className="w-14 shrink-0 text-xs font-semibold text-[var(--accent-amber)]">
                      Pinyin
                    </span>
                    <span className="text-[var(--ink-secondary)]">
                      {directChinesePinyin}
                    </span>
                  </div>
                )}

                {orderedLangs.map((lang) => {
                  const tr = translationsByLang.get(lang)!;
                  const row = lineMapsByLang.get(lang)?.get(line.id);
                  const isEditingThis =
                    editing?.translationId === tr.id && editing?.lineId === line.id;

                  const displayValue =
                    lang === "zh" && row
                      ? renderPinyinFromChinese(row.translation) || row.translation
                      : row?.translation ?? "";

                  return (
                    <div key={lang} className="group flex flex-wrap items-baseline gap-2.5 text-sm">
                      <span
                        className={`w-14 shrink-0 text-xs font-semibold ${
                          lang === "zh"
                            ? "text-[var(--accent-amber)]"
                            : "text-[var(--accent-sky)]"
                        }`}
                      >
                        {getTargetShortLabel(lang)}
                      </span>

                      {isEditingThis ? (
                        <div className="flex flex-1 flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={editing.value}
                            onChange={(e) =>
                              setEditing({ ...editing, value: e.target.value })
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void handleSaveEdit();
                              if (e.key === "Escape") setEditing(null);
                            }}
                            autoFocus
                            className="min-w-[220px] flex-1 rounded-lg border border-emerald-500/60 bg-[var(--bg-canvas)] px-2.5 py-1 text-sm text-[var(--ink-primary)] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => void handleSaveEdit()}
                            className="rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 cursor-pointer"
                          >
                            Lưu chỉnh sửa
                          </button>
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => setEditing(null)}
                            className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1 text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      ) : (
                        <>
                          <span className="flex-1 text-[var(--ink-secondary)]">
                            {displayValue || (
                              <span className="italic text-[var(--ink-muted)]">
                                (trống)
                              </span>
                            )}
                            {lang === "zh" && row?.translation && (
                              <span className="ml-2 text-xs text-[var(--ink-muted)]">
                                {row.translation}
                              </span>
                            )}
                          </span>

                          {row?.is_manual_edit && (
                            <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-300">
                              Đã sửa tay
                            </span>
                          )}

                          {row && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditing({
                                  translationId: tr.id,
                                  lineId: line.id,
                                  targetLang: lang,
                                  value: row.translation,
                                })
                              }
                              className="rounded-md px-2 py-0.5 text-xs text-[var(--ink-muted)] opacity-0 transition group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--bg-elevated)] hover:text-[var(--ink-primary)] cursor-pointer"
                            >
                              Sửa
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
