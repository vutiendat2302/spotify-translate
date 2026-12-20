# Kiến trúc hệ thống — Spotify Translate

## 1. Tổng quan thành phần

```mermaid
flowchart TD
  S["Spotify Desktop (Spicetify 2.46+)"] --> C["apps/spicetify (TS + Spicetify.React + esbuild)"]
  W["apps/web (Next.js 16.5 + React 19.3 + Tailwind 4.3)"] --> B["backend (Python 3.14 + FastAPI + SQLAlchemy 2.1)"]
  C --> B
  B --> A["Gemini API (google-genai Python SDK — GĐ 4)"]
  B --> D["MySQL 8.4 LTS (utf8mb4, Docker Compose)"]
  C -.-> P["pinyin-pro (chạy tại client — GĐ 3)"]
```

| Thành phần | Công nghệ | Ranh giới trách nhiệm |
|---|---|---|
| `apps/spicetify` | TypeScript, `Spicetify.React`, `esbuild` | FE Spotify: đọc bài đang phát & tiến độ, hiển thị lời đồng bộ + Pinyin + bản dịch, gọi Backend API |
| `apps/web` | Next.js 16.5, React 19.3, Tailwind CSS 4.3, TS | FE Web: quản lý thư viện bản dịch, tìm kiếm, sửa tay từng dòng, đồng bộ cấu hình |
| `backend` | Python (`uv` workspace), FastAPI, Uvicorn | BE API: xác thực, điều phối dịch AI và truy vấn DB |
| `ai` | Python (`spotify-translate-ai`), Pydantic, `google-genai` | AI: prompt có phiên bản, structured output, kiểm tra khớp ID dòng (dễ tách worker) |
| `db` | Python (`spotify-translate-db`), SQLAlchemy 2.1, Alembic 1.20, PyMySQL | DB: định nghĩa 6 bảng `utf8mb4`, repositories và migration có phiên bản |
| `infra` | Docker Compose (`mysql:8.4`) | Vận hành MySQL local (`utf8mb4_unicode_ci`, địa chỉ `127.0.0.2:3306`) |

## 2. Ranh giới runtime quan trọng

- **Next.js vs Spicetify**: `apps/spicetify` chạy trong tiến trình CEF của Spotify Desktop, vì vậy **không đưa Next.js runtime vào bundle Spicetify** và **không đóng gói bản React thứ hai** (map `react` -> `Spicetify.React`, `react-dom` -> `Spicetify.ReactDOM` qua `esbuild`).
- **Tập trung dữ liệu tại Backend**: Cả `apps/spicetify` và `apps/web` chỉ giao tiếp qua HTTP API của `backend`. Không client nào kết nối trực tiếp tới MySQL hay giữ `GEMINI_API_KEY`.

## 3. Lược đồ cơ sở dữ liệu (MySQL 8.4 — `utf8mb4`)

```mermaid
erDiagram
  users ||--o| user_settings : has
  users ||--o{ translations : owns
  tracks ||--o{ lyric_versions : has
  lyric_versions ||--o{ translations : translated_by
  translations ||--o{ translation_lines : contains
```

- `users`: thông tin tài khoản và `token_hash`.
- `tracks`: định danh bài hát duy nhất theo `(source, external_id)`.
- `lyric_versions`: phiên bản lời theo `(track_id, content_hash)` để tránh lệch dòng khi lời gốc thay đổi.
- `translations`: khóa cache duy nhất theo `(user_id, lyric_version_id, target_language, model, prompt_version)`.
- `translation_lines`: từng dòng dịch `(translation_id, line_id)` kèm `is_manual_edit` để giữ lại bản sửa thủ công khi dịch lại.
- `user_settings`: cấu hình ngôn ngữ đích và bật/tắt Pinyin, bản dịch.
