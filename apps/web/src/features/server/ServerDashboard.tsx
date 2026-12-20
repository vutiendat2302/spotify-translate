"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ApiAuthError,
  fetchLibraryExport,
  fetchServerStatus,
  fetchUserSettings,
  getDisplayServerOrigin,
  getSavedWebApiBaseUrl,
  getSavedWebToken,
  setSavedWebApiBaseUrl,
  setSavedWebToken,
  updateUserSettings,
  type ServerStatusResponse,
  type TargetLanguage,
  type UserSettingsResponse,
} from "@/lib/api-client";

interface ServerDashboardProps {
  onRequireAuth: (reason?: string) => void;
  onConfigChanged: () => void;
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m ${seconds % 60}s`;
}

function formatBytes(bytes: number | null): string {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function ServerDashboard({
  onRequireAuth,
  onConfigChanged,
}: ServerDashboardProps) {
  const [status, setStatus] = useState<ServerStatusResponse | null>(null);
  const [settings, setSettings] = useState<UserSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [apiUrlInput, setApiUrlInput] = useState(() => getSavedWebApiBaseUrl());
  const [tokenInput, setTokenInput] = useState(() => getSavedWebToken());
  const [showToken, setShowToken] = useState(false);
  const [savingConn, setSavingConn] = useState(false);
  const [connMsg, setConnMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null,
  );

  const [clientTab, setClientTab] = useState<"linux" | "windows" | "console">("linux");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsMsg, setPrefsMsg] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const triggerReload = useCallback(() => {
    setLoading(true);
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetchServerStatus(controller.signal),
      fetchUserSettings(controller.signal),
    ])
      .then(([srv, usr]) => {
        if (controller.signal.aborted) return;
        setStatus(srv);
        setSettings(usr);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiAuthError) {
          setError(err.message);
          onRequireAuth(err.message);
        } else {
          setError(
            err instanceof Error ? err.message : "Không thể tải trạng thái server.",
          );
        }
        setLoading(false);
      });
    return () => controller.abort();
  }, [onRequireAuth, refreshTick]);

  async function handleCopy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleSaveConnection(e: React.FormEvent) {
    e.preventDefault();
    setSavingConn(true);
    setConnMsg(null);
    try {
      const checked = await fetchServerStatus(undefined, {
        baseUrl: apiUrlInput.trim(),
        token: tokenInput.trim(),
      });
      setSavedWebApiBaseUrl(apiUrlInput.trim());
      setSavedWebToken(tokenInput.trim());
      setStatus(checked);
      setError(null);
      setConnMsg({
        kind: "ok",
        text: `Kết nối thành công tới ${checked.hostname} (${checked.counts.tracks} bài trong MySQL).`,
      });
      onConfigChanged();
    } catch (err) {
      setConnMsg({
        kind: "err",
        text: err instanceof Error ? err.message : "Không thể kết nối tới Server.",
      });
    } finally {
      setSavingConn(false);
    }
  }

  async function handleExportBackup() {
    setExporting(true);
    try {
      const data = await fetchLibraryExport();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `spotify-translate-backup-${dateStr}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xuất bản sao lưu.");
    } finally {
      setExporting(false);
    }
  }

  async function handleSaveSettings(next: {
    target_language: TargetLanguage;
    show_pinyin: boolean;
    show_translation: boolean;
  }) {
    setSavingPrefs(true);
    setPrefsMsg(null);
    try {
      const updated = await updateUserSettings(next);
      setSettings(updated);
      setPrefsMsg("Đã lưu cài đặt đồng bộ vào MySQL.");
    } catch (err) {
      setPrefsMsg(err instanceof Error ? err.message : "Không lưu được cài đặt.");
    } finally {
      setSavingPrefs(false);
    }
  }

  const publicUrl = status?.public_base_url || getDisplayServerOrigin();
  const extDownloadUrl = `${publicUrl}/api/v1/server/extension.js`;

  const linuxOneLiner = `mkdir -p ~/.config/spicetify/Extensions && curl -fsSL "${extDownloadUrl}" -o ~/.config/spicetify/Extensions/spotify-translate.js && spicetify config extensions spotify-translate.js && spicetify apply`;
  const windowsOneLiner = `New-Item -ItemType Directory -Force -Path "$env:APPDATA\\spicetify\\Extensions" | Out-Null; Invoke-WebRequest "${extDownloadUrl}" -OutFile "$env:APPDATA\\spicetify\\Extensions\\spotify-translate.js"; spicetify config extensions spotify-translate.js; spicetify apply`;
  const consoleSnippet = `Spicetify.LocalStorage.set("st:api:base_url", "${publicUrl}");\nSpicetify.LocalStorage.set("st:api:access_token", "<DAN_APP_ACCESS_TOKEN_VAO_DAY>");`;

  return (
    <div className="mx-auto max-w-[1380px] space-y-6 px-5 py-6">
      {/* Top actions & error */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[var(--ink-primary)]">
            Quản lý Server &amp; Kết nối thiết bị
          </h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Máy chủ trung tâm chạy FastAPI + Gemini AI + MySQL — chia sẻ đồng bộ cho mọi máy
            tính &amp; Laptop kết nối vào.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => triggerReload()}
            disabled={loading}
            className="rounded-xl border border-[var(--border-strong)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            {loading ? "Đang tải..." : "Làm mới trạng thái"}
          </button>
          <button
            type="button"
            onClick={() => void handleExportBackup()}
            disabled={exporting || !status}
            className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
          >
            {exporting ? "Đang xuất..." : "Tải sao lưu JSON"}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => onRequireAuth(error)}
            className="rounded-lg bg-rose-500/25 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/40 cursor-pointer"
          >
            Nhập Access Token
          </button>
        </div>
      )}

      {/* Health cards */}
      {status && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <p className="text-xs text-[var(--ink-muted)]">Server Backend</p>
            <div className="mt-2 flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <span className="text-base font-bold text-[var(--ink-primary)]">
                v{status.version} · {status.app_env}
              </span>
            </div>
            <p className="mt-1.5 font-mono text-xs text-[var(--ink-muted)]">
              Host: {status.hostname} · Uptime: {formatUptime(status.uptime_seconds)}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <p className="text-xs text-[var(--ink-muted)]">MySQL Database (3306)</p>
            <div className="mt-2 flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  status.database.status === "up" ? "bg-emerald-400" : "bg-rose-400"
                }`}
              />
              <span className="text-base font-bold text-[var(--ink-primary)]">
                {status.database.name}
              </span>
            </div>
            <p className="mt-1.5 font-mono text-xs text-[var(--ink-muted)]">
              Trạng thái: {status.database.status.toUpperCase()}
              {status.database.latency_ms != null ? ` · ${status.database.latency_ms} ms` : ""}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <p className="text-xs text-[var(--ink-muted)]">Gemini AI Engine</p>
            <div className="mt-2 flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  status.gemini_configured ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              <span className="truncate text-base font-bold text-[var(--ink-primary)]">
                {status.gemini_model}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
              {status.gemini_configured
                ? `Giới hạn ${status.gemini_max_rpm} RPM${
                    status.gemini_fallback_models.length > 0
                      ? ` · Dự phòng: ${status.gemini_fallback_models.join(", ")}`
                      : ""
                  }`
                : "Chưa cấu hình GEMINI_API_KEY"}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <p className="text-xs text-[var(--ink-muted)]">Bảo mật &amp; Domain</p>
            <div className="mt-2 flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  status.strict_auth ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              <span className="text-base font-bold text-[var(--ink-primary)]">
                {status.strict_auth ? "Bảo vệ Bearer Token" : "Dev Mode (Mở)"}
              </span>
            </div>
            <p className="mt-1.5 truncate font-mono text-xs text-emerald-300">
              {status.public_base_url}
            </p>
          </div>
        </div>
      )}

      {/* DB Counts strip */}
      {status && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Bài hát", value: status.counts.tracks },
            { label: "Phiên bản lời", value: status.counts.lyric_versions },
            { label: "Bản dịch", value: status.counts.translations },
            { label: "Dòng đã dịch", value: status.counts.translation_lines },
            { label: "Dòng sửa tay", value: status.counts.manual_edits },
            { label: "Playlist đồng bộ", value: status.counts.playlists },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3"
            >
              <p className="text-[11px] text-[var(--ink-muted)]">{item.label}</p>
              <p className="mt-1 font-mono text-xl font-bold text-[var(--ink-primary)]">
                {item.value.toLocaleString("vi-VN")}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Main 2-column management layout */}
      <div className="grid gap-6 lg:grid-cols-[1.25fr_0.95fr]">
        {/* Left: Connect other machines (Laptop / PC) */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[var(--ink-primary)]">
                Kết nối máy khác (Laptop / PC) vào Server này
              </h3>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                Các máy khác không cần chạy Docker, MySQL hay lưu Gemini API Key — chỉ cần tải
                Extension đã gắn sẵn <span className="font-mono text-emerald-300">{publicUrl}</span>{" "}
                và nhập Access Token 1 lần.
              </p>
            </div>

            {status?.extension_bundle.available && (
              <a
                href={extDownloadUrl}
                download="spotify-translate.js"
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
              >
                Tải spotify-translate.js ({formatBytes(status.extension_bundle.size_bytes)})
              </a>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-1.5">
            {(
              [
                { id: "linux", label: "Linux / macOS (1 dòng)" },
                { id: "windows", label: "Windows PowerShell" },
                { id: "console", label: "Đổi nhanh qua DevTools" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setClientTab(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  clientTab === tab.id
                    ? "bg-[var(--bg-elevated)] text-[var(--ink-primary)] ring-1 ring-[var(--border-strong)]"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="mt-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-center justify-between gap-2 pb-2">
              <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                {clientTab === "linux"
                  ? "Bước 1 — Chạy lệnh trên Laptop Linux/macOS (đã có Spicetify):"
                  : clientTab === "windows"
                    ? "Bước 1 — Chạy lệnh trong PowerShell trên Windows (đã có Spicetify):"
                    : "Nếu máy đã cài Extension sẵn, mở Ctrl+Shift+I trong Spotify và dán:"}
              </span>
              <button
                type="button"
                onClick={() =>
                  void handleCopy(
                    clientTab,
                    clientTab === "linux"
                      ? linuxOneLiner
                      : clientTab === "windows"
                        ? windowsOneLiner
                        : consoleSnippet,
                  )
                }
                className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
              >
                {copiedId === clientTab ? "Đã copy!" : "Copy lệnh"}
              </button>
            </div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-[var(--ink-secondary)]">
              {clientTab === "linux"
                ? linuxOneLiner
                : clientTab === "windows"
                  ? windowsOneLiner
                  : consoleSnippet}
            </pre>
          </div>

          <ol className="mt-4 space-y-2 text-xs text-[var(--ink-secondary)]">
            <li>
              <span className="font-semibold text-emerald-400">Bước 2:</span> Mở Spotify trên máy
              client → bấm icon Lyrics (<span className="font-mono">🎤</span>) → bấm nút{" "}
              <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono">⚙</span>{" "}
              trên thanh công cụ.
            </li>
            <li>
              <span className="font-semibold text-emerald-400">Bước 3:</span> Địa chỉ Server đã tự
              điền <span className="font-mono text-emerald-300">{publicUrl}</span>. Dán{" "}
              <span className="font-mono">APP_ACCESS_TOKEN</span> vào rồi bấm{" "}
              <strong className="text-[var(--ink-primary)]">Kiểm tra &amp; Lưu</strong>.
            </li>
            <li>
              <span className="font-semibold text-emerald-400">Mẹo gọn màn hình:</span> Bấm nút{" "}
              <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono">▾</span>{" "}
              hoặc nhấn <span className="font-mono">Alt + H</span> để thu gọn thanh công cụ vào góc
              trong khi lời dịch 3 tầng vẫn tự động chạy.
            </li>
          </ol>

          <div className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3 text-xs text-[var(--ink-muted)]">
            <p className="font-semibold text-[var(--ink-secondary)]">
              Lệnh điều khiển nhanh trên máy Server:
            </p>
            <p className="mt-1 font-mono text-[11px] text-[var(--ink-secondary)]">
              spotify-on [--build] · spotify-off · spotify-status · spotify-logs · spotify-restart
            </p>
          </div>
        </section>

        {/* Right: Browser connection config + synced user settings */}
        <div className="space-y-6">
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
            <h3 className="text-base font-bold text-[var(--ink-primary)]">
              Cấu hình kết nối của trình duyệt này
            </h3>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Lưu cục bộ trong trình duyệt hiện tại để gọi API quản lý thư viện.
            </p>

            <form onSubmit={(e) => void handleSaveConnection(e)} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[var(--ink-secondary)]">
                  Server API URL (để trống = cùng domain hiện tại)
                </label>
                <input
                  type="url"
                  value={apiUrlInput}
                  onChange={(e) => setApiUrlInput(e.target.value)}
                  placeholder={publicUrl}
                  className="mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--ink-secondary)]">
                  Access Token
                </label>
                <div className="mt-1 flex gap-2">
                  <input
                    type={showToken ? "text" : "password"}
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder="APP_ACCESS_TOKEN..."
                    className="flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((s) => !s)}
                    className="rounded-xl border border-[var(--border-strong)] px-3 py-2 text-xs text-[var(--ink-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                  >
                    {showToken ? "Ẩn" : "Hiện"}
                  </button>
                </div>
              </div>

              {connMsg && (
                <p
                  className={`rounded-xl px-3 py-2 text-xs ${
                    connMsg.kind === "ok"
                      ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                      : "border border-rose-500/35 bg-rose-500/10 text-rose-300"
                  }`}
                >
                  {connMsg.text}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={savingConn}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60 cursor-pointer"
                >
                  {savingConn ? "Đang kiểm tra..." : "Kiểm tra & Lưu"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSavedWebToken("");
                    setTokenInput("");
                    setConnMsg({ kind: "ok", text: "Đã xóa Token khỏi trình duyệt này." });
                    onConfigChanged();
                  }}
                  className="rounded-xl border border-rose-500/35 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                >
                  Xóa Token
                </button>
              </div>
            </form>
          </section>

          {/* Synced user_settings */}
          {settings && (
            <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
              <h3 className="text-base font-bold text-[var(--ink-primary)]">
                Cài đặt mặc định (Lưu trên MySQL)
              </h3>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                Đồng bộ tùy chọn hiển thị lời dịch qua API <span className="font-mono">/api/v1/settings</span>.
              </p>

              <div className="mt-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[var(--ink-secondary)]">Ngôn ngữ đích ưu tiên</span>
                  <div className="flex gap-1.5">
                    {(["vi", "en", "zh"] as TargetLanguage[]).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        disabled={savingPrefs}
                        onClick={() =>
                          void handleSaveSettings({
                            ...settings,
                            target_language: lang,
                          })
                        }
                        className={`rounded-lg px-2.5 py-1 font-semibold uppercase cursor-pointer ${
                          settings.target_language === lang
                            ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                            : "border border-[var(--border-strong)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        {lang}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-[var(--ink-secondary)]">Mặc định hiển thị Pinyin</span>
                  <input
                    type="checkbox"
                    checked={settings.show_pinyin}
                    disabled={savingPrefs}
                    onChange={(e) =>
                      void handleSaveSettings({
                        ...settings,
                        show_pinyin: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-[var(--ink-secondary)]">
                    Mặc định hiển thị tầng dịch nghĩa
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.show_translation}
                    disabled={savingPrefs}
                    onChange={(e) =>
                      void handleSaveSettings({
                        ...settings,
                        show_translation: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>

                {prefsMsg && (
                  <p className="text-emerald-300">{prefsMsg}</p>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
