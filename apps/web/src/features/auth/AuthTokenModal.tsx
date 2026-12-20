"use client";

import { useState } from "react";
import {
  fetchServerStatus,
  getSavedWebApiBaseUrl,
  getSavedWebToken,
  setSavedWebApiBaseUrl,
  setSavedWebToken,
} from "@/lib/api-client";

interface AuthTokenModalProps {
  open: boolean;
  reason?: string | null;
  onClose: () => void;
  onConnected: () => void;
}

function AuthTokenDialogContent({
  reason,
  onClose,
  onConnected,
}: Omit<AuthTokenModalProps, "open">) {
  const [serverUrl, setServerUrl] = useState(() => getSavedWebApiBaseUrl());
  const [token, setToken] = useState(() => getSavedWebToken());
  const [showToken, setShowToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTesting(true);
    setError(null);
    try {
      await fetchServerStatus(undefined, {
        baseUrl: serverUrl.trim(),
        token: token.trim(),
      });
      setSavedWebApiBaseUrl(serverUrl.trim());
      setSavedWebToken(token.trim());
      onConnected();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể xác thực với Server.",
      );
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/logo_text_nang_den_full.png"
              alt="dat"
              className="mb-3 h-7 w-auto object-contain"
            />
            <h2 className="text-lg font-bold text-[var(--ink-primary)]">
              Kết nối &amp; Xác thực Server
            </h2>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              {reason ??
                "Server đang bật bảo vệ bằng Access Token. Nhập token 1 lần để lưu trên trình duyệt này."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm text-[var(--ink-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            ✕
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--ink-secondary)]">
              Access Token (APP_ACCESS_TOKEN)
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                type={showToken ? "text" : "password"}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Dán chuỗi Access Token của Server..."
                autoFocus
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

          <div>
            <label className="block text-xs font-medium text-[var(--ink-secondary)]">
              Địa chỉ Server API (để trống = tự động dùng domain hiện tại)
            </label>
            <input
              type="url"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="Mặc định: cùng domain (https://spotify.vtdat.com)"
              className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--border-strong)] px-4 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
            >
              Để sau
            </button>
            <button
              type="submit"
              disabled={testing}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60 cursor-pointer"
            >
              {testing ? "Đang kiểm tra..." : "Kiểm tra & Lưu"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AuthTokenModal({
  open,
  reason,
  onClose,
  onConnected,
}: AuthTokenModalProps) {
  if (!open) return null;
  return (
    <AuthTokenDialogContent
      reason={reason}
      onClose={onClose}
      onConnected={onConnected}
    />
  );
}
