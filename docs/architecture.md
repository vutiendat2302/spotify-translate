# Kiến trúc hệ thống — Spotify Translate

## 1. Tổng quan triển khai Production (1 Server trung tâm ↔ Đa thiết bị)

```mermaid
flowchart LR
  subgraph Clients["Các máy Client (Bất kỳ đâu có Internet)"]
    L["Laptop / PC khác\nSpotify Desktop + Spicetify"]
    W["Trình duyệt Web\n(PC / Laptop / iPhone)"]
    S["Máy Server này\nSpotify APT + Spicetify"]
  end

  CF["Cloudflare Edge (HTTPS)\nhttps://spotify.vtdat.com"]

  subgraph Server["Máy Server (Ubuntu)"]
    CFD["cloudflared tunnel\n(spotify-translate)"]
    WEB["apps/web (Next.js 16.5)\n127.0.0.1:3200"]
    API["backend (FastAPI, 1 worker)\n127.0.0.1:4000"]
    MYSQL[("MySQL 8.4 (utf8mb4)\n127.0.0.1:3306\nDB: spotify_translate")]
  end

  LRCLIB["LRCLIB Public API\nlrclib.net"]
  GEMINI["Google Gemini API\n3.5-flash-lite -> 3.1-flash-lite -> 2.5-flash-lite"]

  L -- "HTTPS + Bearer Token" --> CF
  W -- "HTTPS (same-origin)" --> CF
  S -- "HTTPS + Bearer Token" --> CF

  CF --> CFD
  CFD -- "path: ^/(api|health)(/|$)" --> API
  CFD -- "mọi đường dẫn khác" --> WEB

  API --> MYSQL
  API --> LRCLIB
  API --> GEMINI
```

| Thành phần | Công nghệ | Ranh giới trách nhiệm |
|---|---|---|
| `apps/spicetify` | TypeScript, `esbuild`, `@spotify-translate/romanization` | Extension overlay màn hình Lyrics `🎤` của Spotify Desktop: 3 tầng lời, 3 chế độ, nút thu gọn `Alt+H`, popover cấu hình Server & đồng bộ Playlist |
| `apps/web` | Next.js 16.5, React 19.3, Tailwind CSS 4.3, TS | Web Studio 3 tab (`Thư viện`, `Playlist`, `Quản lý Server`), sửa tay từng câu, dịch từng bài/cả Playlist, quản lý Token & hướng dẫn nối máy khác |
| `packages/romanization` | TypeScript, `pinyin-pro` | Chuyển chữ Hán sang Pinyin có dấu thanh dùng chung giữa `apps/web` và `apps/spicetify` |
| `backend` | Python 3.14 (`uv`), FastAPI, Uvicorn (`--workers 1`) | Xác thực `Bearer / X-Access-Token`, API tracks/translations/playlists/server/settings, lấy lời LRCLIB, khớp cache chéo phiên bản lời |
| `ai` | Python (`spotify-translate-ai`), `google-genai` | Prompt có phiên bản (`v1`), structured JSON output, validate 1-1 ID dòng, bộ điều tiết RPM sliding-window & tự fallback model khi đụng 429 |
| `db` | Python (`spotify-translate-db`), SQLAlchemy 2.1, Alembic 1.20 | Định nghĩa 8 bảng `utf8mb4` và migration có phiên bản |
| `infra` | `systemd --user`, Cloudflare Tunnel, MySQL 8.4 | Vận hành production (`spotify-ctl.sh`: `spotify-on/off/status/logs/restart`), cài Spotify APT (`install-spotify-apt.sh`) |

---

## 2. Ranh giới bảo mật & hiệu năng

- **Tập trung bí mật tại Server**: `GEMINI_API_KEY` và `MYSQL_PASSWORD` chỉ tồn tại trong `.env` trên máy Server. Không client nào kết nối trực tiếp tới MySQL hay chứa khóa AI.
- **Bảo vệ API công khai**: Khi `APP_ENV=production`, mọi endpoint `/api/v1/*` bắt buộc gửi `Authorization: Bearer <APP_ACCESS_TOKEN>` (ngoại trừ `GET /health` và `GET /api/v1/server/extension.js` vốn không chứa bí mật). `/docs` và `/redoc` không được route ra Cloudflare Tunnel.
- **Kiểm soát Rate Limit Gemini**: Backend chạy `--workers 1` để toàn bộ request đi qua 1 bộ đếm RPM duy nhất (`GEMINI_MAX_RPM=10`, giãn tối thiểu `4.5s`/request/model, chunk 140 dòng). Khi một model chạm HTTP `429`, nó vào cooldown `65s` và request lập tức fallback sang model kế tiếp (`gemini-3.1-flash-lite`, `gemini-2.5-flash-lite`).
- **Khớp cache chéo LRCLIB ↔ Spotify DOM**: Khi Web dịch một bài từ lời LRCLIB và sau đó Spotify Desktop phát cùng `spotify:track:*` với lời DOM hơi khác dấu câu, `find_cross_version_translation` chuẩn hóa văn bản từng dòng (ngưỡng khớp ≥ 80%) để tái sử dụng bản dịch sẵn có trong MySQL mà không gọi lại Gemini.

---

## 3. Lược đồ cơ sở dữ liệu (MySQL 8.4 — `utf8mb4`)

```mermaid
erDiagram
  users ||--o| user_settings : has
  users ||--o{ translations : owns
  users ||--o{ playlists : owns
  playlists ||--o{ playlist_tracks : contains
  tracks ||--o{ lyric_versions : has
  lyric_versions ||--o{ translations : translated_by
  translations ||--o{ translation_lines : contains
```

- `users`: thông tin tài khoản chủ sở hữu và `token_hash`.
- `tracks`: định danh bài hát duy nhất theo `(source, external_id)`.
- `lyric_versions`: phiên bản lời theo `(track_id, content_hash)` (hỗ trợ cả nguồn `spotify-native-dom`, `lrclib-synced`, `lrclib-plain`, `web-manual`).
- `translations`: bản dịch theo `(user_id, lyric_version_id, target_language, model, prompt_version)`.
- `translation_lines`: từng dòng dịch `(translation_id, line_id)` kèm `is_manual_edit` để bảo toàn chỉnh sửa thủ công khi dịch lại.
- `user_settings`: cấu hình ngôn ngữ đích mặc định và bật/tắt Pinyin, dịch nghĩa.
- `playlists` & `playlist_tracks`: lưu danh sách playlist đồng bộ từ Spotify Desktop (kèm tên bài, nghệ sĩ, album, thời lượng) phục vụ thống kê & dịch hàng loạt trên Web.
