# Spotify Translate

> Phiên bản hiện tại: **`0.1.0`** (xem [`VERSION`](VERSION) và [`CHANGELOG.md`](CHANGELOG.md))

Tiện ích xem lời nhạc đồng bộ trong **Spotify Desktop** (qua Spicetify Custom App) hỗ trợ **Pinyin có dấu thanh** cho tiếng Trung, **dịch AI Việt / Anh** theo ngữ cảnh, lưu cache từng dòng vào **MySQL**, kèm trang web **Next.js** quản lý thư viện bản dịch và cài đặt.

## Ngăn xếp công nghệ

- **Web (`apps/web`)**: Next.js `16.5` + React `19.3` + Tailwind CSS `4.3` + TypeScript
- **Spicetify (`apps/spicetify`)**: TypeScript + `Spicetify.React` + `esbuild 0.28`
- **Backend (`backend/`)**: Python `3.14` (`uv` workspace) + FastAPI + Uvicorn
- **AI (`ai/`)**: Gói dịch độc lập (`spotify-translate-ai`: prompt có phiên bản, kiểm tra khớp ID dòng, adapter Gemini)
- **Database (`db/` & `infra/`)**: Gói `spotify-translate-db` (SQLAlchemy `2.1` + Alembic `1.20` + PyMySQL) & MySQL `8.4` LTS (`utf8mb4`, địa chỉ `127.0.0.2:3306`)

## Khởi chạy nhanh (Quickstart)

```bash
make doctor          # 1. Kiểm tra công cụ & file .env
make init            # 2. Tạo .env từ .env.example và cài deps (npm + uv)
make db-up           # 3. Khởi động MySQL 8.4 bằng Docker Compose
make db-migrate      # 4. Chạy Alembic migration tạo 6 bảng utf8mb4
```

Sau đó mở 2 terminal cho BE & Web, và cài Custom App vào Spotify:

```bash
make dev-api         # http://127.0.0.1:4000 (Swagger: /docs, Health: /health)
make dev-web         # http://localhost:3000
make apply-spicetify # Build + cài Custom App vào Spotify Desktop
```

Chạy `make help` để xem đầy đủ danh sách lệnh.

## Cấu trúc thư mục

```text
spotify-translate/
├── apps/
│   ├── spicetify/        # FE: Spicetify Custom App (esbuild -> dist/)
│   └── web/              # FE: Next.js 16.5 + Tailwind CSS 4.3
├── backend/              # BE: FastAPI HTTP API
├── ai/                   # AI: Adapter Gemini, prompt & schema
├── db/                   # DB: SQLAlchemy models, repositories & Alembic
├── infra/                # Docker Compose (MySQL 8.4)
├── docs/                 # Tài liệu kiến trúc & phát triển
├── pyproject.toml        # uv workspace gốc (backend, ai, db)
├── package.json          # npm workspaces gốc (apps/*, packages/*)
├── Makefile              # Bộ lệnh chuẩn hóa toàn dự án
├── VERSION               # Phiên bản hiện tại (0.1.0)
├── CHANGELOG.md          # Lịch sử thay đổi
├── CONVENTIONS.md        # Quy ước code/Git/API/DB & Nhật ký phiên
├── CONTRIBUTING.md       # Hướng dẫn đóng góp
├── SECURITY.md           # Chính sách bảo mật
└── SPOTIFY_TRANSLATE_PLAN.md
```

## Tài liệu liên quan

- [Kế hoạch tổng thể](SPOTIFY_TRANSLATE_PLAN.md)
- [Kiến trúc hệ thống](docs/architecture.md)
- [Hướng dẫn phát triển trên Linux](docs/development.md)
- [Quy ước & Nhật ký ngữ cảnh](CONVENTIONS.md)
- [Lịch sử thay đổi](CHANGELOG.md)
- [Chính sách bảo mật](SECURITY.md)
