# Quy ước dự án & Nhật ký ngữ cảnh (Conventions & Session Log)

Tài liệu này là quy chuẩn chung cho toàn bộ mã nguồn, Git, API, cơ sở dữ liệu và lưu lại các quyết định kỹ thuật trọng yếu theo từng phiên làm việc của **Spotify Translate**.

---

## Phần 1 — Quy ước kỹ thuật (Conventions)

### 1. Git & Quản lý phiên bản
- **Nhánh (Branch)**:
  - `main`: nhánh ổn định.
  - `dev`: nhánh tích hợp.
  - `feat/<tên-tính-năng>`: ví dụ `feat/project-setup`, `feat/synced-lyrics`, `feat/pinyin`, `feat/gemini-translation`, `feat/translation-library`.
  - `fix/<mô-tả-ngắn>`, `chore/<mô-tả-ngắn>`, `docs/<mô-tả-ngắn>`.
- **Commit (Conventional Commits)**:
  - `feat(scope): mô tả ngắn`
  - `fix(scope): mô tả ngắn`
  - `chore(scope): mô tả ngắn`
  - `docs(scope): mô tả ngắn`
  - `refactor(scope): mô tả ngắn`
  - `test(scope): mô tả ngắn`
- **Phiên bản (Semantic Versioning)**:
  - File [`VERSION`](VERSION) ở thư mục gốc là nguồn chuẩn duy nhất (`MAJOR.MINOR.PATCH`).
  - Đồng bộ khi phát hành với `package.json`, `backend/pyproject.toml`, `backend/src/spotify_translate_api/__init__.py` và cập nhật [`CHANGELOG.md`](CHANGELOG.md).

### 2. Cấu trúc & Ranh giới kiến trúc
- **Web (`apps/web`)**: Next.js App Router + React 19 + Tailwind CSS v4 + TypeScript. Không dùng code đặc thù của Next.js trong `apps/spicetify`.
- **Spicetify (`apps/spicetify`)**: Build bằng `esbuild`, **không đóng gói React/ReactDOM** mà dùng trực tiếp `Spicetify.React` / `Spicetify.ReactDOM` của Spotify. Mọi CSS phải nằm trong scope `.st-root` và ưu tiên biến màu `--spice-*`.
- **Python Workspace (`backend/`, `ai/`, `db/`)**: Dùng `uv` workspace ở root `pyproject.toml` (chia sẻ 1 `.venv` + 1 `uv.lock`). `backend/` là nơi duy nhất gọi `db/` và `ai/`.
- **Shared JS/TS (`packages/`)**: Chỉ tách module vào `packages/` khi có ít nhất 2 workspace JS/TS thực sự dùng chung (ví dụ `packages/romanization` ở Giai đoạn 3).

### 3. Quy ước Code
- **TypeScript**:
  - Bật `strict: true` và `noUncheckedIndexedAccess: true`.
  - Không dùng `any`; dùng `unknown` rồi narrow kiểu.
  - Tên file: `kebab-case` cho lib/components (`api-client.ts`, `health-card.tsx`), `PascalCase` cho component/type export.
- **Python**:
  - Tuân thủ PEP 8, kiểm tra bằng `ruff check` (`line-length = 100`).
  - Khai báo đầy đủ type annotations (`Mapped[...]`, Pydantic `BaseModel`).
  - Không đọc `os.environ` rải rác — đọc tập trung qua `spotify_translate_api.config.get_settings()`.
- **Biến môi trường & Bảo mật**:
  - Tuyệt đối không commit `.env`, `.env.local`, khóa API, token hay dữ liệu lời nhạc không có quyền phân phối.
  - Không đặt bí mật dưới tiền tố `NEXT_PUBLIC_`.

### 4. Quy ước API & Cơ sở dữ liệu
- **API**: Tiền tố `/api/v1/...` cho endpoint nghiệp vụ, `GET /health` ở gốc để giám sát. Payload JSON trả về dùng nhất quán `snake_case` hoặc quy định rõ trong schema Pydantic/TypeScript.
- **Database (MySQL 8.4)**:
  - Toàn bộ bảng dùng `utf8mb4` / `utf8mb4_unicode_ci` để lưu chữ Hán và tiếng Việt có dấu.
  - Mọi thay đổi schema **bắt buộc** đi qua Alembic migration (`make db-revision msg="..."` -> `make db-migrate`).
  - Lưu từng dòng dịch trong bảng `translation_lines` (kèm `is_manual_edit`, `updated_at`) để hỗ trợ chỉnh sửa và bảo toàn bản sửa tay khi dịch lại.

---

## Phần 2 — Nhật ký ngữ cảnh & Quyết định theo phiên (Session Log)

> Sau mỗi phiên có thay đổi kiến trúc hoặc hoàn thành giai đoạn, thêm một mục mới lên đầu danh sách theo mẫu dưới đây để giữ liền mạch ngữ cảnh.

### Mẫu ghi chép phiên
```markdown
### YYYY-MM-DD — <Tên ngắn phiên / Giai đoạn>
- **Mục tiêu**: ...
- **Quyết định đã chốt**: ...
- **Đã hoàn thành**: ...
- **Mở / Bước tiếp theo**: ...
```

### 2026-12-18 — Giai đoạn 2: Lời đồng bộ & Kiến trúc 3 tầng lời
- **Mục tiêu**: Hiển thị lời đồng bộ theo tiến độ Spotify với mô hình 1 lời gốc + 2 lớp lời phụ cho mọi bài hát.
- **Quyết định đã chốt**:
  1. Quy tắc 2 lời phụ theo ngôn ngữ gốc: `vi -> [en, pinyin]`, `en -> [vi, pinyin]`, `zh -> [pinyin, en]` (có nút chuyển nhanh sang `vi` cho lớp 2 của nhạc Trung).
  2. **Phương án A cho tầng Pinyin trên nhạc Việt/Anh**: Hiển thị gọn dòng Pinyin thuần, lưu ngầm `hanzi` trung gian để sinh Pinyin ở Pha 3–4.
  3. Mở rộng `TargetLanguage = Literal["vi", "en", "zh"]` ở gói `ai/` để sẵn sàng dịch `vi/en -> zh`.
  4. Unit test TypeScript cho `apps/spicetify` chạy bằng `node --test` tích hợp sẵn của Node 24 (không thêm devDependency test runner).
- **Bước tiếp theo**: **Giai đoạn 3 — Pinyin** (`pinyin-pro` trong `packages/romanization`, tự sinh Pinyin tức thì cho lời chữ Hán và hỗ trợ sửa tay).

### 2026-12-18 — Khởi tạo môi trường Spotify/Spicetify & Giai đoạn 1 (Khung dự án)
- **Mục tiêu**: Kết nối Spotify Desktop + Spicetify trên Linux và dựng trọn bộ khung dự án Giai đoạn 1.
- **Quyết định đã chốt**:
  1. Lưu từng dòng bản dịch trực tiếp vào bảng `translation_lines` (`is_manual_edit`, `updated_at`) thay vì lưu JSON nguyên khối.
  2. Chuyển phần Python sang kiến trúc **hybrid với `uv` workspace** gồm 3 gói độc lập ở cấp gốc: `backend/` (FastAPI), `ai/` (Gemini adapter, prompt, schema), `db/` (SQLAlchemy 2.1 + Alembic 1.20 + PyMySQL).
  3. Dùng phiên bản mới ổn định cho toàn stack: Next.js `16.5.3` (sinh bằng `create-next-app`), React `19.3.1`, Tailwind CSS `4.3.3`, esbuild `0.28.2`, Python `3.14.4`, MySQL `8.4` LTS.
  4. Container `spotify-translate-mysql` chạy ở địa chỉ **`127.0.0.2:3306`** (đúng cổng `3306` trên IP loopback riêng) để chạy song song không xung đột với `vsico-zalo-mysql` (`127.0.0.1:3306`, giữ nguyên tuyệt đối) và `productivity-mysql` (`127.0.0.1:3307`).
  5. Gộp quy ước kỹ thuật và nhật ký ngữ cảnh phiên vào file duy nhất `CONVENTIONS.md`.
- **Xử lý môi trường đã làm**:
  - Sửa lỗi Spotify `apt` (`1.3.4`) tự thoát (`exit 1`) bằng cách xóa `SingletonLock`/`SingletonSocket`/`SingletonCookie` cũ do đổi hostname.
  - Cài Spicetify `2.46.7`, cấp quyền `/usr/share/spotify`, bật DevTools (`Ctrl+Shift+I`).
- **Bước tiếp theo**: Sang **Giai đoạn 2 — Lời đồng bộ** (theo dõi bài/tiến độ trên Spicetify, parser LRC, đồng bộ dòng theo `startMs` bằng tìm kiếm nhị phân).
