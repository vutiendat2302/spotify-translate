# Hướng dẫn phát triển & Vận hành (Linux)

## 1. Yêu cầu môi trường

| Công cụ | Phiên bản khuyến nghị | Kiểm tra |
|---|---|---|
| Node.js / npm | `>= 24.0` / `>= 11.0` | `node -v && npm -v` |
| Python / `uv` | `>= 3.12` (khuyến nghị `3.14`) / `uv` | `python3 --version && uv --version` |
| Docker & Compose | Docker Engine + Compose v2 | `docker compose version` |
| GNU Make | `>= 4.0` | `make --version` |
| Spotify Desktop | Bản `.deb` (APT), **không dùng Snap** | `which spotify` (`/usr/bin/spotify`) |
| Spicetify CLI | `>= 2.46` | `~/.spicetify/spicetify --version` |
| `cloudflared` | Mới nhất (trên máy Server) | `cloudflared --version` |

---

## 2. Chuyển Spotify từ Snap sang bản APT (Linux)

Bản Snap của Spotify gắn hệ thống tệp chỉ đọc (squashfs) nên Spicetify không vá được. Dùng script có sẵn trong repo:

```bash
./infra/scripts/install-spotify-apt.sh
```

Sau khi cài xong:
1. Mở Spotify bản APT và đăng nhập tài khoản 1 lần (tạo `~/.config/spotify/prefs`).
2. Chạy backup và gắn Extension:
   ```bash
   ~/.spicetify/spicetify backup apply
   ST_API_BASE_URL=https://spotify.vtdat.com make apply-spicetify
   ```

---

## 3. Chạy phát triển cục bộ (Local Dev)

```bash
make doctor          # Kiểm tra toàn bộ công cụ & .env
make init            # Tạo .env từ .env.example và cài deps (npm + uv)
make db-up           # Bật MySQL 8.4 local
make db-migrate      # Áp dụng Alembic migration mới nhất
```

Mở terminal riêng cho từng tiến trình:

```bash
make dev-api         # FastAPI tại http://127.0.0.1:4000 (Swagger: /docs)
make dev-web         # Next.js tại http://localhost:3000
make apply-spicetify # Build & cài Extension vào Spotify Desktop
```

Chạy kiểm tra toàn dự án trước khi commit:

```bash
make check           # ESLint, Ruff, tsc (3 workspace), pytest, node --test, esbuild
```

---

## 4. Vận hành Server Production (`https://spotify.vtdat.com`)

Trên máy Server, các dịch vụ chạy bằng `systemd --user` (`spotify-translate-api`, `spotify-translate-web`, `spotify-translate-cloudflared`) và dùng chung MySQL 8.4 (`vsico-zalo-mysql` tại `127.0.0.1:3306`, database `spotify_translate`).

```bash
spotify-on           # Bật API (:4000), Web (:3200) và Cloudflare Tunnel
spotify-on --build   # Rebuild Extension + Web Studio rồi khởi động lại
spotify-status       # Xem trạng thái Docker MySQL, 3 service systemd và HTTP status
spotify-logs         # Xem log tổng hợp (hoặc: spotify-logs api | web | tunnel)
spotify-restart      # Restart nhanh API, Web và Tunnel
spotify-off          # Dừng API, Web, Tunnel (KHÔNG tắt container MySQL dùng chung)
```

Sao lưu & khôi phục MySQL (đọc `MYSQL_CONTAINER` từ `.env`):

```bash
make db-dump         # Xuất ra db/dumps/spotify_translate_latest.sql
make db-restore      # Nạp lại từ db/dumps/spotify_translate_latest.sql
```

---

## 5. Kết nối từ thiết bị khác

- **Trình duyệt (Laptop / PC / iPhone)**: Mở **`https://spotify.vtdat.com`** → nhập `APP_ACCESS_TOKEN` 1 lần vào modal đăng nhập.
- **Spotify Desktop trên Laptop / PC khác**:
  - Vào tab **Quản lý Server** trên `https://spotify.vtdat.com` → copy lệnh 1 dòng (Linux/macOS hoặc Windows PowerShell) để tải trực tiếp `spotify-translate.js` và `spicetify apply`.
  - Mở Spotify → Lyrics (`🎤`) → bấm **⚙** → dán `APP_ACCESS_TOKEN` → **Kiểm tra & Lưu**.
  - Lưu ý: `spicetify` **không chạy ngầm** — chỉ cần chạy 1 lần lúc cài hoặc khi app Spotify tự cập nhật phiên bản mới.

---

## 6. Xử lý lỗi thường gặp trên Linux

- **Spotify APT mở lên tự thoát (`exit 1`)**: Xóa file lock cũ rồi mở lại:
  ```bash
  rm -f ~/.cache/spotify/SingletonLock ~/.cache/spotify/SingletonSocket ~/.cache/spotify/SingletonCookie
  ```
- **Spotify mất giao diện sau khi tự cập nhật phiên bản mới**:
  ```bash
  sudo chmod a+wr /usr/share/spotify && sudo chmod a+wr /usr/share/spotify/Apps -R
  ~/.spicetify/spicetify backup apply
  ```
- **Spotify trên Laptop không đăng nhập / không tải nhạc khi bật song song nhiều VPN (WARP + Tailscale)**: Tắt 1 VPN gây đụng DNS (ví dụ `warp-cli disconnect`) rồi bấm `Ctrl + Shift + R` trong Spotify. Dự án Spotify Translate chỉ dùng HTTPS bình thường qua `https://spotify.vtdat.com`, không yêu cầu VPN hay Tailscale.
