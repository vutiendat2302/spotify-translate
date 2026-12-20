# Spotify Translate

> Phiên bản hiện tại: **`0.1.0`** (xem [`VERSION`](VERSION) và [`CHANGELOG.md`](CHANGELOG.md))  
> Production Server: **`https://spotify.vtdat.com`**

Hệ thống **dịch lời bài hát 3 tầng** (Lời gốc + Dịch nghĩa + Pinyin có dấu thanh) cho **Spotify Desktop** (Spicetify Extension) kết hợp **Web Studio (Next.js)** quản lý thư viện, đồng bộ & dịch cả **Playlist Spotify** tự động qua **LRCLIB + Gemini AI**, lưu cache tập trung trong **MySQL 8.4**, chạy mô hình **1 máy chủ trung tâm ↔ nhiều máy khách** (Laptop, PC Windows/macOS/Linux, Web trên iPhone).

---

## Tính năng chính

- **Spotify Desktop Overlay (`🎤`)**:
  - Tự động hiển thị **1 lời gốc + 2 lời phụ**: Việt → `EN + Pinyin`, Anh → `VI + Pinyin`, Trung → `Pinyin + EN` (đổi nhanh sang `VI`).
  - Thanh công cụ **3 chế độ**: `AI: Tự động` | `Chỉ đã lưu` | `Tắt` + nút `Dịch bài này` khi chưa có cache.
  - **Nút Thu gọn (`▾ Thu gọn` / phím tắt `Alt + H`)**: thu nhỏ thanh công cụ thành nút pill `● ST ▸` ở góc màn hình trong khi lời dịch vẫn chạy bình thường.
  - **Popover Cài đặt Server (`⚙`)**: cấu hình Server URL & Access Token, kiểm tra kết nối và **Đồng bộ Playlist lên Web** ngay trong app Spotify (không cần DevTools).
- **Web Studio (`https://spotify.vtdat.com`)**:
  - **Tab Thư viện**: tìm kiếm, lọc trạng thái/ngôn ngữ, xem 3 tầng (có Pinyin), sửa tay từng câu (bảo toàn khi dịch lại), dịch bổ sung/dịch lại, thêm/xóa bài.
  - **Tab Playlist**: xem tiến độ đã dịch theo từng playlist Spotify, bấm **`Dịch bài này`** hoặc **`Dịch cả Playlist`** (server tự lấy lời từ **LRCLIB**, chọn tốc độ nghỉ `3s / 6s / 10s` giữa các bài, tự chờ hồi quota khi đụng rate-limit).
  - **Tab Quản lý Server**: giám sát trạng thái FastAPI / MySQL / Gemini / RPM, tải sao lưu JSON, cấu hình `user_settings`, và **trung tâm kết nối máy khác** (tải file `spotify-translate.js` đã gắn sẵn URL server + lệnh cài 1 dòng cho Linux/macOS/Windows).
- **Chống Rate Limit & Cache thông minh**:
  - Bộ điều tiết tốc độ toàn cục (**RPM Pacer**, mặc định `10 RPM / model`, giãn tối thiểu `4.5s`) + **Auto-Fallback** (`gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → `gemini-2.5-flash-lite`).
  - Khớp cache chéo giữa lời **LRCLIB (Web)** và **Spotify DOM (Desktop)** theo nội dung dòng chuẩn hóa, giúp bài đã dịch trên Web hiển thị ngay trên Spotify Desktop không tốn thêm lượt gọi AI.

---

## Ngăn xếp công nghệ

- **Web (`apps/web`)**: Next.js `16.5` + React `19.3` + Tailwind CSS `4.3` + TypeScript (`dat-theme` branding)
- **Spicetify (`apps/spicetify`)**: TypeScript + `esbuild 0.28` + `@spotify-translate/romanization` (`pinyin-pro`)
- **Backend (`backend/`)**: Python `3.14` (`uv` workspace) + FastAPI + Uvicorn + LRCLIB integration
- **AI (`ai/`)**: Gói `spotify-translate-ai` (`google-genai` SDK, structured JSON output, RPM pacer & model fallback)
- **Database (`db/` & `infra/`)**: SQLAlchemy `2.1` + Alembic `1.20` + PyMySQL + MySQL `8.4` (`utf8mb4`, 8 bảng)
- **Triển khai (`infra/scripts/`)**: `systemd --user` + Cloudflare Tunnel (`spotify.vtdat.com`) + CLI `spotify-on/off/status/logs/restart`

---

## Khởi chạy nhanh

### 1. Phát triển cục bộ (Local Dev)
```bash
make doctor          # Kiểm tra công cụ & file .env
make init            # Tạo .env từ .env.example và cài deps (npm + uv)
make db-up           # Khởi động MySQL 8.4 bằng Docker Compose
make db-migrate      # Chạy Alembic migration (8 bảng utf8mb4)
make dev-api         # Backend FastAPI tại http://127.0.0.1:4000
make dev-web         # Web Studio tại http://localhost:3000
make apply-spicetify # Build & cài Extension vào Spotify Desktop
```

### 2. Vận hành trên máy Server (`https://spotify.vtdat.com`)
```bash
spotify-on --build   # Build Web + Extension và bật API (:4000), Web (:3200), Cloudflare Tunnel
spotify-status       # Kiểm tra trạng thái MySQL, 3 service systemd và HTTP code
spotify-logs [api|web|tunnel]
spotify-restart
spotify-off          # Tắt API/Web/Tunnel (giữ nguyên MySQL dùng chung)
```

### 3. Kết nối từ Laptop / máy tính khác (chỉ cần Spotify Desktop + Spicetify)
- **Linux / macOS** (1 dòng lệnh):
  ```bash
  mkdir -p ~/.config/spicetify/Extensions && curl -fsSL "https://spotify.vtdat.com/api/v1/server/extension.js" -o ~/.config/spicetify/Extensions/spotify-translate.js && spicetify config extensions spotify-translate.js && spicetify apply
  ```
- **Windows (PowerShell)**:
  ```powershell
  New-Item -ItemType Directory -Force -Path "$env:APPDATA\spicetify\Extensions" | Out-Null; Invoke-WebRequest "https://spotify.vtdat.com/api/v1/server/extension.js" -OutFile "$env:APPDATA\spicetify\Extensions\spotify-translate.js"; spicetify config extensions spotify-translate.js; spicetify apply
  ```
- Sau đó mở Spotify → màn hình Lyrics (`🎤`) → bấm **⚙** → dán `APP_ACCESS_TOKEN` → **Kiểm tra & Lưu**.

---

## Cấu trúc thư mục

```text
spotify-translate/
├── apps/
│   ├── spicetify/            # FE: Spicetify Extension overlay 🎤 (esbuild -> dist/)
│   └── web/                  # FE: Next.js 16.5 Web Studio (Thư viện, Playlist, Server)
├── packages/
│   └── romanization/         # Gói chuyển Pinyin dùng chung (pinyin-pro)
├── backend/                  # BE: FastAPI HTTP API (tracks, translations, playlists, server, settings, lrclib)
├── ai/                       # AI: GeminiProvider (structured output, RPM pacer, model fallback)
├── db/                       # DB: SQLAlchemy models (8 bảng), Alembic migrations & dumps
├── infra/
│   ├── compose.yaml          # MySQL 8.4 Docker Compose (local dev)
│   └── scripts/              # spotify-ctl.sh (on/off/status/logs/restart), install-spotify-apt.sh
├── docs/                     # Tài liệu kiến trúc & phát triển
├── Makefile                  # Bộ lệnh chuẩn hóa (make help)
├── VERSION                   # Phiên bản hiện tại (0.1.0)
├── CHANGELOG.md              # Lịch sử thay đổi
├── CONVENTIONS.md            # Quy ước kỹ thuật & Nhật ký phiên
├── HANDOFF.md                # Tài liệu vận hành & bàn giao server
└── SECURITY.md               # Chính sách bảo mật
```

## Tài liệu liên quan

- [Tài liệu vận hành & bàn giao Server](HANDOFF.md)
- [Kiến trúc hệ thống](docs/architecture.md)
- [Hướng dẫn phát triển & cài đặt trên Linux](docs/development.md)
- [Quy ước & Nhật ký ngữ cảnh](CONVENTIONS.md)
- [Lịch sử thay đổi](CHANGELOG.md)
- [Chính sách bảo mật](SECURITY.md)
