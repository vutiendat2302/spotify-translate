# Tài liệu bàn giao dự án — Spotify Translate

- **Ngày bàn giao**: `2026-12-20`
- **Phiên bản**: `0.1.0` ([`VERSION`](VERSION))
- **Nhánh hiện tại**: `feat/project-setup`
- **Mục tiêu bàn giao**: Chuyển toàn bộ **Backend (FastAPI) + AI (Gemini) + MySQL + Web quản lý (Next.js)** lên **Server**; máy cá nhân chỉ chạy **Spotify Desktop + Spicetify Extension** và gọi trực tiếp API từ Server.

---

## 1. Tổng quan hiện trạng dự án

### Các hạng mục đã hoàn thành & kiểm chứng
| Giai đoạn | Hạng mục | Trạng thái |
|---|---|---|
| **GĐ 1 — Khung dự án** | Monorepo hybrid (`npm workspaces` + `uv` workspace Python `3.14`), `Makefile`, `.env.example`, `.gitignore`, `CONVENTIONS.md`, `CHANGELOG.md`, `SECURITY.md`, Docker Compose MySQL `8.4` (`utf8mb4`). | Hoàn thành |
| **GĐ 2 — Lời đồng bộ & 3 tầng lời** | Quy tắc **1 lời gốc + 2 lời phụ**: Việt → `EN + Pinyin`, Anh → `VI + Pinyin`, Trung → `Pinyin + EN` (đổi nhanh sang `VI`). Parser LRC, binary search sync, unit test Node 24 (`16/16` pass). | Hoàn thành |
| **GĐ 3 — Pinyin** | Gói dùng chung [`packages/romanization`](packages/romanization/src/index.ts) dùng `pinyin-pro@3.29.5` (có dấu thanh, giữ dấu câu & nội dung không phải chữ Hán; `3/3` test pass). | Hoàn thành |
| **GĐ 4 — Gemini AI & Cache MySQL** | SDK `google-genai@3.11.1` (model mặc định **`gemini-3.5-flash-lite`**), structured JSON output, validate 1-1 ID dòng, retry 429/5xx, dịch song song 2 ngôn ngữ (`/batch`), lưu từng dòng vào `translation_lines` (bảo toàn `is_manual_edit=True`), hỗ trợ `cache_only: true`. | Hoàn thành |
| **Native Spotify Overlay (`🎤`)** | Chuyển sang **Spicetify Extension thuần** (`spotify-translate.js`, đã gỡ icon `文A` góc trên trái, giữ nguyên `marketplace`). Thanh điều khiển **3 chế độ**: `AI: Tự động` \| `Chỉ đã lưu` \| `Tắt` + nút `Dịch bài này` khi miss cache. | Hoàn thành |
| **GĐ 5 — Web quản lý thư viện** | Next.js `16.5.3` + React `19.3.1` + Tailwind CSS `4.3.3` ([`apps/web`](apps/web/src/features/library/LibraryStudio.tsx)): bố cục split-pane studio, tìm kiếm, lọc trạng thái/ngôn ngữ, xem 3 tầng (có Pinyin), sửa tay từng dòng, dịch bổ sung/dịch lại, xóa bài/bản dịch, modal `+ Thêm bài hát`. | Hoàn thành |
| **Chuẩn bị đồng bộ Playlist** | Đã tạo bảng `playlists` và `playlist_tracks` (migration `0002_playlists`). Phần API sync + UI tab Playlist ở mục [Backlog](#8-việc-còn-lại-backlog). | Đã xong Schema DB |

### Hiện trạng dữ liệu MySQL đã export vào source
File dump đầy đủ (`utf8mb4`, đã bao gồm schema tới `0002_playlists` và toàn bộ dữ liệu thật):
- **Đường dẫn**: [`db/dumps/spotify_translate_latest.sql`](db/dumps/spotify_translate_latest.sql) (~147 KB)
- **Thống kê dữ liệu tại thời điểm bàn giao**:
  - `users`: `1`
  - `tracks`: `8` bài hát
  - `lyric_versions`: `13` phiên bản lời
  - `translations`: `26` bản dịch
  - `translation_lines`: `1,106` dòng đã dịch

> [!WARNING]
> **Lưu ý về Git khi đưa file dump SQL vào source**: File `db/dumps/spotify_translate_latest.sql` chứa dữ liệu bài hát & bản dịch cá nhân của bạn. **Hãy giữ repository ở chế độ Private** nếu push file này lên GitHub/GitLab, hoặc xóa khỏi Git sau khi đã import xong lên server. **Tuyệt đối không commit file `.env`** (đã bị `.gitignore` chặn).

---

## 2. Kiến trúc & Bản đồ mã nguồn (Hybrid Monorepo)

```text
spotify-translate/
├── apps/
│   ├── spicetify/                        # Spicetify Extension (TypeScript + esbuild)
│   │   ├── src/
│   │   │   ├── extension.ts              # Overlay màn hình Lyrics mặc định 🎤 + thanh 3 chế độ
│   │   │   ├── features/
│   │   │   │   ├── lyrics/               # language-layers.ts, lrc-parser.ts, sync.ts
│   │   │   │   └── translation/          # translation-client.ts (đọc ST_API_BASE_URL + LocalStorage)
│   │   │   └── spicetify.d.ts
│   │   ├── scripts/
│   │   │   ├── build.mjs                 # Build dist/spotify-translate.js (nhận ST_API_BASE_URL)
│   │   │   └── install-local.mjs         # Copy sang ~/.config/spicetify/Extensions/
│   │   └── tests/                        # 16 unit tests (node --test)
│   └── web/                              # Next.js 16.5 + React 19.3 + Tailwind CSS 4.3
│       └── src/
│           ├── app/                      # layout.tsx, globals.css, page.tsx
│           ├── features/library/         # LibraryStudio.tsx, TrackDetailPane.tsx, AddTrackModal.tsx
│           └── lib/                      # api-client.ts, lyrics-helper.ts
├── packages/
│   └── romanization/                     # Gói Pinyin dùng chung (pinyin-pro@3.29.5) cho cả web & spicetify
├── backend/                              # BE Python (FastAPI 0.168 + Uvicorn 0.58)
│   └── src/spotify_translate_api/
│       ├── main.py                       # FastAPI app, CORS, handler 503 khi MySQL tắt
│       ├── config.py                     # Đọc .env bằng pydantic-settings
│       ├── api/v1/
│       │   ├── health.py                 # GET /health
│       │   ├── tracks.py                 # GET/POST/DELETE /api/v1/tracks, GET /api/v1/tracks/{id}
│       │   └── translations.py           # POST /translations, /batch (có cache_only), GET/PATCH/DELETE
│       ├── modules/
│       │   ├── auth.py                   # Xác thực Bearer / X-Access-Token
│       │   └── translations/service.py   # Hash lời, cache key, in-flight lock, giữ bản sửa tay
│       └── integrations/ai_client.py     # Khởi tạo GeminiProvider
├── ai/                                   # AI Python package độc lập (spotify-translate-ai)
│   └── src/spotify_translate_ai/
│       ├── providers/gemini.py           # google-genai SDK, structured JSON, chunking, retry 429
│       ├── prompts/__init__.py           # PROMPT_VERSION = "v1"
│       ├── schemas.py                    # TargetLanguage = "vi" | "en" | "zh", validate 1-1 ID
│       └── translate.py
├── db/                                   # DB Python package độc lập (spotify-translate-db)
│   ├── src/spotify_translate_db/
│   │   ├── base.py                       # SQLAlchemy engine, SessionLocal, get_db
│   │   └── models.py                     # 8 bảng utf8mb4 (6 bảng lõi + playlists, playlist_tracks)
│   ├── alembic/versions/
│   │   ├── 0001_initial_schema.py
│   │   └── 0002_playlists.py
│   └── dumps/
│       └── spotify_translate_latest.sql  # Dump toàn bộ MySQL để khôi phục trên server
├── infra/
│   └── compose.yaml                      # MySQL 8.4 LTS (utf8mb4, healthcheck, volume mysql_data)
├── Makefile                              # Bộ lệnh chuẩn hóa (make help)
├── pyproject.toml                        # uv workspace gốc cho backend, ai, db
├── package.json                          # npm workspaces gốc cho apps/*, packages/*
└── HANDOFF.md                            # Tài liệu này
```

---

## 3. Danh sách API Backend hiện có

Mặc định chạy tại `http://127.0.0.1:4000` (tài liệu Swagger tự động tại `/docs`).

| Method | Endpoint | Chức năng | Ghi chú |
|---|---|---|---|
| `GET` | `/health` | Trạng thái API & kết nối MySQL (`database: "up" \| "down"`) | Không yêu cầu token |
| `GET` | `/api/v1/tracks` | Danh sách bài hát + thống kê thư viện | Query: `q`, `status` (`all`/`translated`/`untranslated`), `target_language`, `page`, `page_size` |
| `GET` | `/api/v1/tracks/{id}` | Chi tiết bài hát gồm lời gốc & toàn bộ các bản dịch từng dòng | Dùng cho `TrackDetailPane` |
| `POST` | `/api/v1/tracks` | Thêm bài hát + lời mới vào MySQL | Dùng cho modal `+ Thêm bài hát` trên web |
| `DELETE` | `/api/v1/tracks/{id}` | Xóa bài hát (cascade xóa `lyric_versions`, `translations`, `translation_lines`) | |
| `POST` | `/api/v1/translations` | Tra cache hoặc dịch 1 ngôn ngữ đích (`vi`/`en`/`zh`) | Hỗ trợ `force_retranslate` |
| `POST` | `/api/v1/translations/batch` | Tra cache hoặc dịch song song nhiều ngôn ngữ (`["en","zh"]`, `["vi","zh"]`) | Hỗ trợ **`cache_only: true`** (không gọi Gemini, chỉ trả bản đã lưu) |
| `GET` | `/api/v1/translations` | Tìm kiếm danh sách bản dịch | Query: `q`, `target_language`, `page`, `page_size` |
| `PATCH` | `/api/v1/translations/{id}` | Lưu chỉnh sửa thủ công từng dòng | Đánh dấu `is_manual_edit=True` (không bị ghi đè khi dịch lại) |
| `DELETE` | `/api/v1/translations/{id}` | Xóa 1 bản dịch cụ thể | |

### Cơ chế xác thực (`modules/auth.py`)
- Ở local dev (`APP_ENV=development` và `APP_ACCESS_TOKEN` để trống hoặc mặc định `change_me_personal_access_token`): cho phép gọi không cần header để tiện phát triển.
- **Trên Server (`APP_ENV=production` hoặc khi đổi `APP_ACCESS_TOKEN` sang chuỗi bí mật thật)**: **bắt buộc** mọi request `/api/v1/*` phải gửi header `Authorization: Bearer <APP_ACCESS_TOKEN>` (hoặc `X-Access-Token: <APP_ACCESS_TOKEN>`).

---

## 4. Hướng dẫn triển khai trọn bộ lên Server

### Bước 1 — Yêu cầu trên Server (Ubuntu/Debian Linux)
Cài đặt các công cụ sau:
- **Docker + Docker Compose** (`docker`, `docker compose`) — nhớ chạy `sudo systemctl enable --now docker`
- **Node.js `>= 24`** & `npm >= 11`
- **Python `>= 3.12`** (khuyến nghị `3.14`) & **`uv`** (`curl -LsSf https://astral.sh/uv/install.sh | sh`)
- **GNU Make** (`sudo apt install -y make`)
- **Reverse Proxy HTTPS** (khuyến nghị **Caddy** vì tự động cấp SSL Let's Encrypt)

### Bước 2 — Clone source & cài dependencies trên Server
```bash
git clone <repo-url> spotify-translate
cd spotify-translate
make init
```

### Bước 3 — Cấu hình file `.env` Production trên Server
Chỉnh file `.env` ở thư mục gốc trên server:

```dotenv
APP_ENV=production
LOG_LEVEL=INFO

# MySQL (chỉ lắng nghe loopback trên server, KHÔNG mở cổng 3306 ra Internet)
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_DATABASE=spotify_translate
MYSQL_USER=spotify_user
MYSQL_PASSWORD=<MAT_KHAU_MYSQL_MANH>
MYSQL_ROOT_PASSWORD=<MAT_KHAU_ROOT_MANH>

# Backend FastAPI (đứng sau Reverse Proxy HTTPS)
API_HOST=127.0.0.1
API_PORT=4000
DATABASE_URL=mysql+pymysql://spotify_user:<MAT_KHAU_MYSQL_MANH>@127.0.0.1:3306/spotify_translate?charset=utf8mb4

# Token bí mật để bảo vệ API khi đưa lên Internet (tạo bằng: openssl rand -hex 32)
APP_ACCESS_TOKEN=<CHUOI_TOKEN_BI_MAT_64_KY_TU>

# Cho phép domain Web của bạn và origin của Spotify Desktop
CORS_ORIGINS=https://lyrics.your-domain.com,https://xpui.app.spotify.com

# Gemini AI
GEMINI_API_KEY=<GEMINI_API_KEY_CUA_BAN>
GEMINI_MODEL=gemini-3.5-flash-lite

# Web Next.js (trỏ về domain API HTTPS)
NEXT_PUBLIC_API_BASE_URL=https://api-lyrics.your-domain.com
```

> Lưu ý: Cập nhật luôn `apps/web/.env.local` với `NEXT_PUBLIC_API_BASE_URL=https://api-lyrics.your-domain.com` trước khi build Next.js!

### Bước 4 — Khởi động MySQL & nạp toàn bộ dữ liệu đã dump
```bash
make db-up
make db-restore
make db-migrate
```
Kiểm tra nhanh dữ liệu đã vào đủ trên server:
```bash
docker exec spotify-translate-mysql mysql --default-character-set=utf8mb4 \
  -uspotify_user -p"<MAT_KHAU_MYSQL_MANH>" spotify_translate \
  -e "SELECT COUNT(*) AS tracks FROM tracks; SELECT COUNT(*) AS lines_cnt FROM translation_lines;"
```

### Bước 5 — Build Web & chạy Backend + Web bằng `systemd`

Build bản production cho Next.js:
```bash
make build-web
```

**Mẫu service Backend (`/etc/systemd/system/spotify-translate-api.service`)**:
```ini
[Unit]
Description=Spotify Translate FastAPI Backend
After=network.target docker.service

[Service]
Type=simple
WorkingDirectory=/path/to/spotify-translate
ExecStart=/path/to/spotify-translate/.venv/bin/uvicorn spotify_translate_api.main:app --host 127.0.0.1 --port 4000 --workers 2
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

**Mẫu service Web (`/etc/systemd/system/spotify-translate-web.service`)**:
```ini
[Unit]
Description=Spotify Translate Next.js Web
After=network.target spotify-translate-api.service

[Service]
Type=simple
WorkingDirectory=/path/to/spotify-translate/apps/web
ExecStart=/usr/bin/npm run start -- --hostname 127.0.0.1 --port 3000
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

Kích hoạt 2 service:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now spotify-translate-api spotify-translate-web
```

### Bước 6 — Reverse Proxy HTTPS mẫu bằng Caddy (`/etc/caddy/Caddyfile`)
```caddyfile
api-lyrics.your-domain.com {
    reverse_proxy 127.0.0.1:4000
}

lyrics.your-domain.com {
    reverse_proxy 127.0.0.1:3000
}
```

> [!IMPORTANT]
> **Bắt buộc dùng HTTPS trên server**: Spotify Desktop chạy ở origin `https://xpui.app.spotify.com`. Trình duyệt Chromium trong Spotify cho phép gọi `http://127.0.0.1` khi chạy local, nhưng khi gọi sang **server từ xa** sẽ yêu cầu **HTTPS** (nếu dùng HTTP trần sang IP/domain ngoài sẽ bị Mixed Content chặn).

---

## 5. Cấu hình máy cá nhân (chỉ chạy Spotify Desktop gọi API từ Server)

Sau khi server đã chạy xanh (`curl https://api-lyrics.your-domain.com/health` trả `{"status":"ok",...,"database":"up"}`), máy cá nhân **không cần chạy Docker hay `make dev-api` nữa**:

### Cách 1 — Build Extension trỏ sẵn URL server (Khuyên dùng)
```bash
ST_API_BASE_URL=https://api-lyrics.your-domain.com make apply-spicetify
```
Sau đó bấm `Ctrl + Shift + R` trong Spotify Desktop.

### Cách 2 — Đổi URL server & nhập Access Token ngay trong Spotify (không cần build lại)
Mở DevTools trong Spotify (`Ctrl + Shift + I` → tab **Console**) và chạy 2 dòng sau (lưu bền trong `Spicetify.LocalStorage`, không bao giờ bị lộ trong bundle JS):

```js
Spicetify.LocalStorage.set("st:api:base_url", "https://api-lyrics.your-domain.com");
Spicetify.LocalStorage.set("st:api:access_token", "<APP_ACCESS_TOKEN_TREN_SERVER>");
```
*(Nếu muốn quay lại gọi local: `Spicetify.LocalStorage.remove("st:api:base_url")`.)*

Với trang Web `https://lyrics.your-domain.com`, nếu bật `APP_ACCESS_TOKEN` trên server, mở Console trình duyệt lưu 1 lần:
```js
localStorage.setItem("st:web:access_token", "<APP_ACCESS_TOKEN_TREN_SERVER>");
```

---

## 6. Lệnh vận hành nhanh (`Makefile`)

| Lệnh | Tác dụng |
|---|---|
| `make doctor` | Kiểm tra Node, npm, Python, uv, Docker, Spicetify, `.env` |
| `make db-up` / `make db-down` | Bật / tắt MySQL 8.4 |
| `make db-migrate` | Chạy Alembic migration mới nhất |
| `make db-dump` | Xuất toàn bộ dữ liệu MySQL ra `db/dumps/spotify_translate_latest.sql` |
| `make db-restore` | Nạp lại dữ liệu từ `db/dumps/spotify_translate_latest.sql` |
| `make dev-api` / `make dev-web` | Chạy dev server FastAPI (`:4000`) và Next.js (`:3000`) |
| `make apply-spicetify` | Build `spotify-translate.js`, cài vào Spicetify Extensions và apply |
| `make check` | Chạy toàn bộ kiểm tra: ESLint, Ruff, TypeScript (3 workspaces), pytest (9 tests), node --test (19 tests), esbuild |
| `make build-web` | Build production Next.js `16.5.3` |

---

## 7. Lưu ý kỹ thuật quan trọng đã rút kinh nghiệm

1. **Model Gemini**: Dùng **`gemini-3.5-flash-lite`** (`~1.7–4s` cho 1 bài 2 ngôn ngữ). Đã kiểm chứng thực tế `gemini-3.8-flash` & `gemini-3.5-flash` bị `504 DEADLINE_EXCEEDED`, còn `gemini-2.5-flash` trả `404 NOT_FOUND` cho tài khoản mới.
2. **MySQL trên máy dev cũ**: Trên máy dev hiện tại chạy ở `127.0.0.2:3306` để tránh trùng `vsico-zalo-mysql` (`127.0.0.1:3306`). Khi đưa lên server riêng có thể đổi lại `MYSQL_HOST=127.0.0.1` bình thường trong `.env`.
3. **Spotify Desktop trên Linux (bản `apt`)**:
   - Nếu Spotify tự thoát (`exit 1`) sau khi đổi hostname: xóa 3 file `~/.cache/spotify/SingletonLock`, `SingletonSocket`, `SingletonCookie`.
   - Khi Spotify cập nhật phiên bản mới: chạy lại `sudo chmod a+wr /usr/share/spotify && sudo chmod a+wr /usr/share/spotify/Apps -R && spicetify backup apply`.
4. **3 chế độ trên thanh toolbar màn hình Lyrics `🎤`**:
   - **`AI: Tự động`**: ưu tiên MySQL, chưa có mới gọi Gemini.
   - **`Chỉ đã lưu`**: gửi `cache_only: true`, tuyệt đối không gọi Gemini, vẫn hiển thị mọi bài đã dịch trong MySQL + nút `Dịch bài này` khi cần dịch lẻ.
   - **`Tắt`**: ẩn toàn bộ lời dịch.

---

## 8. Việc còn lại (Backlog)

1. **Hoàn thiện tính năng thống kê & đồng bộ Playlist Spotify** *(đã xong phần DB schema `0002_playlists`)*:
   - Viết `backend/src/spotify_translate_api/api/v1/playlists.py` (`POST /api/v1/playlists/sync`, `GET /api/v1/playlists`, `GET /api/v1/playlists/{id}`).
   - Bổ sung logic đọc `Spicetify.Platform.RootlistAPI.getContents()` + `PlaylistAPI.getPlaylist()` (+ `LibraryAPI.getTracks()` cho Liked Songs) trong `apps/spicetify/src/extension.ts` gửi về `/api/v1/playlists/sync`.
   - Thêm tab **Playlist Spotify** trên `apps/web` hiển thị tổng số playlist, danh sách bài trong từng playlist và tỷ lệ bài đã dịch trong MySQL.
2. **Màn hình nhập Token/Cài đặt trên Web (`apps/web`)**: Thêm modal nhập `APP_ACCESS_TOKEN` trực tiếp trên UI thay vì dùng `localStorage.setItem` qua Console khi bật `APP_ENV=production`.
3. **Đồng bộ `user_settings` qua API (`GET/PUT /api/v1/settings`)**: Cho phép đồng bộ chế độ mặc định và tùy chọn hiển thị giữa Web & Spotify.
4. **Sao lưu DB định kỳ trên Server**: Thiết lập cronjob chạy `make db-dump` mỗi ngày và lưu bản sao ra ngoài server.
