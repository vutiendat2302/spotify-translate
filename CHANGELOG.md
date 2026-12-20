# Changelog

Mọi thay đổi đáng chú ý của dự án **Spotify Translate** đều được ghi nhận tại đây.

Định dạng tuân theo [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) và [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Triển khai Production Server tại `https://spotify.vtdat.com` & Cơ chế kết nối đa máy**:
  - Cloudflare Tunnel riêng (`spotify-translate`) định tuyến 1 domain duy nhất (`^/(api|health)(/|$)` → FastAPI `:4000`, phần còn lại → Next.js Web Studio `:3200`, ẩn `/docs` khỏi Internet công khai).
  - Bộ script vận hành `infra/scripts/spotify-ctl.sh` cùng các lệnh `~/.local/bin/spotify-on`, `spotify-off`, `spotify-status`, `spotify-logs`, `spotify-restart` chạy qua `systemd --user` (`--workers 1`).
  - Script `infra/scripts/install-spotify-apt.sh` tự động chuyển Spotify từ bản Snap sang bản APT chính thức, cấp quyền `/usr/share/spotify` cho Spicetify và bật `loginctl enable-linger`.
  - Dùng chung container MySQL 8.4 `vsico-zalo-mysql` (`127.0.0.1:3306`) với database riêng `spotify_translate`, user riêng `spotify_user` và cấu hình DataGrip Data Source.
- **Backend API mở rộng (`backend/src/spotify_translate_api/api/v1/`)**:
  - `server.py`: `GET /api/v1/server/status` (giám sát uptime, MySQL latency, thống kê bản ghi, trạng thái Gemini/RPM/fallback), `GET /api/v1/server/extension.js` (phục vụ bundle Spicetify công khai cho máy khách cài 1 lệnh), `GET /api/v1/server/export` (sao lưu JSON).
  - `playlists.py`: `POST /api/v1/playlists/sync`, `GET /api/v1/playlists`, `GET /api/v1/playlists/{id}`, `DELETE /api/v1/playlists/{id}`, và `POST /api/v1/playlists/{id}/tracks/{position}/translate` (tự lấy lời từ **LRCLIB** và dịch Gemini trực tiếp từ Web).
  - `settings.py`: `GET / PUT /api/v1/settings` đồng bộ `user_settings`.
  - `integrations/lrclib.py`: tìm kiếm & phân tích lời synced/plain từ `lrclib.net`, phân biệt nhạc không lời (`instrumental`), tự nhận diện ngôn ngữ gốc và cặp ngôn ngữ dịch đề xuất.
  - Khớp cache chéo giữa các `LyricVersion` của cùng bài hát (`find_cross_version_translation`) giúp bài đã dịch từ LRCLIB trên Web tự động khớp cache khi mở trên Spotify Desktop.
  - Unit tests mới: `test_server.py`, `test_playlists.py`, `test_settings.py`, `conftest.py` (`14/14` pytest pass).
- **Chống Rate Limit Gemini (`ai/src/spotify_translate_ai/providers/gemini.py`)**:
  - Bộ điều tiết tốc độ toàn cục theo từng model (`GEMINI_MAX_RPM=10`, `GEMINI_MIN_INTERVAL_SECONDS=4.5`) + cooldown `65s` khi gặp HTTP `429`.
  - Cơ chế **Auto-Fallback** sang danh sách model dự phòng (`GEMINI_FALLBACK_MODELS=gemini-3.1-flash-lite,gemini-2.5-flash-lite`), tăng `MAX_LINES_PER_CHUNK` từ `80 → 140`, và tra cache độc lập theo model.
- **Spotify Desktop Extension (`apps/spicetify/src/extension.ts`)**:
  - Thêm nút **Thu gọn thanh công cụ (`▾ Thu gọn`)** và phím tắt **`Alt + H`**: thu nhỏ thanh công cụ thành nút pill bán trong suốt `● ST ▸` ở góc dưới phải trong khi vẫn tiếp tục dịch lời bình thường.
  - Thêm popover **Cài đặt Server (`⚙`)**: chỉnh sửa Server URL + Access Token, kiểm tra kết nối, và nút **Đồng bộ Playlist lên Web** trực tiếp trên giao diện Spotify.
- **Web Studio (`apps/web`)**:
  - Giao diện 3 tab (**Thư viện** · **Playlist** · **Quản lý Server**) cùng Modal nhập Access Token (`AuthTokenModal`) tự bật khi gặp `401`.
  - Tab **Playlist** (`PlaylistsView`): dịch lẻ từng bài (`Dịch bài này`) hoặc dịch hàng loạt cả Playlist (`Dịch cả Playlist`) với chọn nhịp nghỉ (`3s / 6s / 10s`), thanh tiến độ, nút dừng và tự đếm ngược chờ hồi quota khi đụng `rate_limited`.
  - Tab **Quản lý Server** (`ServerDashboard`): theo dõi sức khỏe server/MySQL/Gemini, xuất sao lưu JSON, cấu hình kết nối trình duyệt, đồng bộ `user_settings`, và lệnh copy 1-click để nối máy khác vào server.
  - Cập nhật nhận diện logo & favicon theo bộ **`dat-theme`**.
- **Giai đoạn 2–5 trước đó**:
  - Gói `packages/romanization` (`pinyin-pro`), overlay native màn hình Lyrics `🎤` với 3 chế độ `AI: Tự động | Chỉ đã lưu | Tắt`, `LibraryStudio` split-pane quản lý & sửa tay từng câu.

## [0.1.0] - 2026-12-18

### Added
- **Cấu hình monorepo & môi trường**: `VERSION`, `.env.example`, `apps/web/.env.example`, `backend/.env.example`, `.gitignore`, `.gitattributes`, `.editorconfig`, `.nvmrc`, `.python-version`, `package.json` (`npm workspaces`), `tsconfig.base.json`.
- **Makefile chuẩn hóa**: Đầy đủ nhóm lệnh `help`, `doctor`, `version`, `init`, `install`, `db-*`, `dev-*`, `build-*`, `install-spicetify`, `apply-spicetify`, `lint`, `typecheck`, `test`, `check`, `clean`.
- **Web (`apps/web`)**: Next.js `16.5.3`, React `19.3.1`, Tailwind CSS `4.3.3`, TypeScript.
- **Spicetify (`apps/spicetify`)**: TypeScript + `esbuild 0.28.2`, unit tests Node `node --test`.
- **Backend Python (`backend/`)**: FastAPI `0.168+`, Uvicorn `0.58+`, SQLAlchemy `2.1+`, Alembic `1.20+`, PyMySQL, `pydantic-settings`, `GET /health`.
- **Database (`infra/compose.yaml` & Alembic `0001_initial_schema`, `0002_playlists`)**: MySQL `8.4` LTS (`utf8mb4_unicode_ci`) với 8 bảng.
- **Tài liệu quản trị dự án**: `README.md`, `CONVENTIONS.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/architecture.md`, `docs/development.md`.
