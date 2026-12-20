# Changelog

Mọi thay đổi đáng chú ý của dự án **Spotify Translate** đều được ghi nhận tại đây.

Định dạng tuân theo [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) và [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Giai đoạn 2 — Lời đồng bộ & Kiến trúc 3 tầng lời (`apps/spicetify`)**:
  - `useNowPlaying`: theo dõi bài đang phát, play/pause, tiến độ `onprogress` (100ms), fallback khi pause và `seekTo(ms)`.
  - `lrc-parser`, `language-layers`, `sync`: phân tích LRC (1 tầng, đa tầng 3 dòng cùng timestamp, `[offset]`, nhiều timestamp/dòng, lời tĩnh), tự nhận diện ngôn ngữ `vi`/`en`/`zh` và ánh xạ đúng 2 lớp lời phụ (`vi -> en + pinyin`, `en -> vi + pinyin`, `zh -> pinyin + en/vi`), tìm kiếm nhị phân theo `startMs`.
  - `LyricsProvider` (`LocalUserLrcProvider` lưu `Spicetify.LocalStorage` theo `trackUri` + 4 bộ mẫu test Việt/Anh/Trung/tĩnh).
  - Giao diện `LyricsViewport` 3 tầng (highlight active, bấm dòng để tua, tự tắt auto-scroll khi cuộn tay + nút "Về dòng đang hát", tôn trọng `prefers-reduced-motion`) và `LrcImportPanel`.
  - Unit tests bằng Node 24 `node --test` tích hợp vào `make test` và `make check`.
- **AI Schema (`ai/`)**: Mở rộng `TargetLanguage` thêm `"zh"` phục vụ pipeline dịch `vi/en -> zh -> pinyin`.

## [0.1.0] - 2026-12-18

### Added
- **Cấu hình monorepo & môi trường**: `VERSION`, `.env.example`, `apps/web/.env.example`, `backend/.env.example`, `.gitignore`, `.gitattributes`, `.editorconfig`, `.nvmrc`, `.python-version`, `package.json` (`npm workspaces`), `tsconfig.base.json`.
- **Makefile chuyên nghiệp**: Đầy đủ nhóm lệnh `help`, `doctor`, `version`, `init`, `install`, `db-*`, `dev-*`, `build-*`, `install-spicetify`, `apply-spicetify`, `lint`, `typecheck`, `test`, `check`, `clean`.
- **Web (`apps/web`)**: Khởi tạo bằng `create-next-app@16.5.3` (Next.js `16.5.3`, React `19.3.1`, Tailwind CSS `4.3.3`, TypeScript) cùng giao diện khởi động kiểm tra trạng thái Backend API & MySQL (`/health`).
- **Spicetify Custom App (`apps/spicetify`)**: Khung TypeScript + `Spicetify.React` + `esbuild 0.28.2`, `manifest.json`, CSS scoped `.st-root`, trang khởi động theo dõi bài đang phát & kiểm tra `/health`, script cài local `install-local.mjs`.
- **Backend Python (`backend/`)**: FastAPI `0.168+`, Uvicorn `0.58+`, SQLAlchemy `2.1+`, Alembic `1.20+`, PyMySQL, `pydantic-settings`, quản lý bằng `uv`; endpoint `GET /health` kèm kiểm tra kết nối MySQL và unit tests bằng `pytest`.
- **Database (`infra/compose.yaml` & Alembic `0001_initial_schema`)**: MySQL `8.4` LTS (`utf8mb4_unicode_ci`, địa chỉ `127.0.0.2:3306`) với 6 bảng: `users`, `tracks`, `lyric_versions`, `translations`, `translation_lines`, `user_settings`.
- **Tài liệu quản trị dự án**: `README.md`, `CONVENTIONS.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/architecture.md`, `docs/development.md`.

### Changed
- Chốt kiến trúc Backend sang Python (FastAPI + SQLAlchemy + Alembic) và lưu từng dòng dịch vào bảng `translation_lines` trong `SPOTIFY_TRANSLATE_PLAN.md`.
