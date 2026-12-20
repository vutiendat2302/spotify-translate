# Kế hoạch phát triển Spotify Translate

## 1. Mục tiêu

Xây dựng tiện ích xem lời nhạc trong Spotify Desktop qua Spicetify. Mỗi câu lời hiển thị đủ **1 lời gốc + 2 lớp lời phụ** theo ngôn ngữ bài hát:
- **Nhạc Việt (`vi`)**: Lời gốc Việt + **Tiếng Anh (`en`)** + **Pinyin** *(dịch sang Trung lưu ngầm để tạo Pinyin thuần)*.
- **Nhạc Anh (`en`)**: Lời gốc Anh + **Tiếng Việt (`vi`)** + **Pinyin** *(dịch sang Trung lưu ngầm để tạo Pinyin thuần)*.
- **Nhạc Trung (`zh`)**: Lời gốc Trung + **Pinyin** + **Tiếng Anh (`en`)** *(kèm nút gạt nhanh đổi lớp 2 sang Tiếng Việt)*.

Bản dịch được lưu vào MySQL để dùng lại khi nghe lại bài hát.

Phạm vi đầu tiên là ứng dụng cá nhân trên Linux. Trang Next.js dùng để xem thư viện bản dịch và quản lý cài đặt. Tiện ích Spotify hoạt động khi dịch vụ backend đang chạy. Bản dịch đã lưu chỉ dùng được khi backend và MySQL truy cập được.

### Tiêu chí hoàn thành bản đầu

- Mở trang tiện ích từ thanh bên Spicetify và nhận biết bài đang phát.
- Hiển thị lời có timestamp, cuộn theo nhạc và đổi dòng khi tua.
- Với lời tiếng Trung, hiện Pinyin ngay cả khi chưa gọi Gemini.
- Dịch cả bài sang Việt hoặc Anh bằng Gemini, giữ đúng thứ tự dòng.
- Mở lại bài đã dịch thì lấy từ MySQL, không gọi Gemini lần nữa nếu cấu hình và lời gốc chưa đổi.
- Có trạng thái đang tải, thiếu lời, lỗi mạng, hết hạn mức và nút thử lại.
- Trang quản lý xem, tìm, sửa và xóa bản dịch của người dùng đã xác thực.

## 2. Quyết định kiến trúc

| Thành phần | Công nghệ | Trách nhiệm |
|---|---|---|
| Spotify | Spicetify Custom App, TypeScript, `Spicetify.React` | Theo dõi bài và tiến độ, hiển thị lời |
| Build tiện ích | esbuild | Đóng gói JavaScript và CSS cho Spicetify |
| Web | Next.js 16.5, React 19, TypeScript, Tailwind CSS v4 | Trang quản lý bản dịch và cấu hình |
| Backend | Python 3.14 (`uv`), FastAPI, Uvicorn | API, xác thực, điều phối dịch và lưu dữ liệu |
| AI | Python, Gemini SDK `google-genai` | Tạo bản dịch có cấu trúc theo ngữ cảnh |
| Phiên âm | `pinyin-pro` | Chuyển chữ Hán sang Pinyin tại máy |
| Database | MySQL 8.4 (`utf8mb4`), SQLAlchemy 2.x, Alembic, PyMySQL | Lưu bài, phiên bản lời và từng dòng bản dịch |
| Quản lý gói | npm workspaces (JS/TS) + `uv` (Python) + `Makefile` | Đồng nhất lockfile, môi trường và lệnh vận hành |
| Môi trường | Docker Compose | Chạy MySQL và dịch vụ khi cần |

Next.js phục vụ trang web riêng. Spicetify nạp bundle JavaScript theo cơ chế Custom App, vì vậy không đưa Next.js runtime vào Spotify. Có thể dùng chung component React thuần và kiểu dữ liệu. Component dùng `next/navigation`, server components hoặc tính năng riêng của Next.js không dùng trực tiếp trong bundle Spicetify.

Backend là nơi duy nhất gọi Gemini và MySQL. Toàn bộ phần Python được tổ chức theo cấu trúc hybrid bằng `uv` workspace gồm 3 gói độc lập ở cấp gốc: `backend/` (FastAPI API), `ai/` (Gemini SDK, prompt, schema — sẵn sàng tách worker khi cần) và `db/` (SQLAlchemy models, repositories và Alembic migrations).

```mermaid
flowchart TD
  S["Spotify Desktop"] --> C["Spicetify Custom App"]
  C --> B["Backend API"]
  W["Next.js Web"] --> B
  B --> A["AI Gemini"]
  B --> D["MySQL"]
  C --> P["pinyin-pro"]
```

### Luồng xử lý

1. Spicetify báo bài hiện tại và tiến độ phát. Custom App cập nhật trạng thái và hủy yêu cầu của bài trước.
2. Provider tìm lời mà ứng dụng có quyền sử dụng. Chuẩn hóa thành các dòng có timestamp. Nếu thiếu timestamp, hiển thị lời tĩnh và báo rõ.
3. Với tiếng Trung, tạo Pinyin bằng pinyin-pro ngay tại máy.
4. Client gửi định danh bài, ngôn ngữ đích và các dòng lời qua API đã xác thực, nếu quyền sử dụng nguồn lời cho phép gửi đến dịch vụ AI.
5. Backend tính hash lời và khóa bản dịch. Nếu có kết quả phù hợp, trả bản lưu.
6. Nếu chưa có, backend gọi Gemini với toàn bộ ngữ cảnh và mã dòng. Kiểm tra kết quả, lưu MySQL rồi trả về.
7. Client ghép bản dịch theo mã dòng và cập nhật giao diện. Khi chuyển bài, bỏ qua kết quả của yêu cầu cũ.

## 3. Cấu trúc thư mục hybrid

Chia theo ứng dụng và trách nhiệm ở cấp cao. Trong mỗi ứng dụng, tổ chức theo tính năng. Chỉ đưa mã vào packages khi có ít nhất hai nơi thực sự dùng chung.

```text
spotify-translate/
├── apps/
│   ├── spicetify/
│   │   ├── src/
│   │   │   ├── app/                 # Khởi động và dọn tài nguyên
│   │   │   ├── features/
│   │   │   │   ├── now-playing/     # Bài đang phát, tiến độ
│   │   │   │   ├── lyrics/          # Hiển thị và đồng bộ dòng
│   │   │   │   └── translation/     # Gọi API, trạng thái dịch
│   │   │   ├── providers/            # Nguồn lời được phép
│   │   │   └── styles/              # CSS cho Spotify
│   │   ├── public/manifest.json     # Metadata Custom App
│   │   ├── scripts/build.mjs        # Build bằng esbuild
│   │   └── package.json
│   └── web/
│       ├── src/
│       │   ├── app/                 # Next.js App Router
│       │   ├── features/
│       │   │   ├── library/         # Thư viện bản dịch
│       │   │   └── settings/        # Cấu hình
│       │   └── lib/api-client.ts
│       ├── postcss.config.mjs
│       └── package.json
├── backend/
│   ├── src/spotify_translate_api/
│   │   ├── main.py                  # Tạo ứng dụng FastAPI và CORS
│   │   ├── config.py                # Đọc biến môi trường bằng pydantic-settings
│   │   ├── api/v1/                  # Router HTTP (/health, /api/v1/...)
│   │   ├── modules/                 # Nghiệp vụ tracks, translations, auth, settings
│   │   └── integrations/ai_client.py
│   ├── tests/                       # Kiểm thử pytest cho API
│   └── pyproject.toml
├── ai/
│   ├── src/spotify_translate_ai/
│   │   ├── providers/gemini.py      # Adapter Gemini (google-genai)
│   │   ├── prompts/                 # Mẫu prompt có phiên bản
│   │   ├── schemas.py               # Kiểm tra đầu ra & khớp ID dòng
│   │   └── translate.py             # Điều phối dịch
│   ├── tests/                       # Kiểm thử schema & alignment
│   └── pyproject.toml
├── db/
│   ├── alembic/                     # Migration SQLAlchemy/Alembic có phiên bản
│   ├── src/spotify_translate_db/
│   │   ├── base.py                  # Engine, SessionLocal, kiểm tra kết nối MySQL
│   │   ├── models.py                # 6 bảng utf8mb4
│   │   └── repositories/            # Truy vấn dùng chung
│   ├── alembic.ini
│   └── pyproject.toml
├── pyproject.toml                   # uv workspace gốc cho Python (backend, ai, db)
├── packages/
│   ├── contracts/src/               # Kiểu chia sẻ giữa các workspace JS/TS nếu cần
│   ├── romanization/src/            # Pinyin dùng chung
│   └── ui/src/                      # React thuần nếu cần
├── infra/
│   └── compose.yaml
├── docs/
│   ├── architecture.md
│   └── development.md
├── .env.example
├── .gitignore
├── .gitattributes
├── .editorconfig
├── .nvmrc
├── .python-version
├── VERSION
├── CHANGELOG.md
├── CONVENTIONS.md
├── CONTRIBUTING.md
├── SECURITY.md
├── Makefile
├── package.json                    # npm workspaces (JS/TS) và lệnh gốc
├── package-lock.json
├── tsconfig.base.json
└── README.md
```

Đây là cấu trúc đích. Các thư mục chưa có mã sẽ được tạo khi triển khai chức năng tương ứng.

## 4. Tích hợp Spicetify

- Dùng Custom App để có trang riêng trong Spotify. Kiểm tra tài liệu Spicetify trước khi dùng API vì giao diện nội bộ có thể thay đổi.
- Build entry TypeScript bằng esbuild thành `index.js`, kèm `manifest.json` và CSS trong thư mục phát hành. Giữ React và ReactDOM theo cơ chế được Spicetify hỗ trợ, tránh đóng gói thêm một bản React gây lỗi hook.
- Script build tạo `dist/spicetify/`. Script cài local liên kết hoặc sao chép thư mục này vào CustomApps theo hệ điều hành, sau đó chạy lệnh cấu hình và apply.
- Đăng ký sự kiện thay đổi bài và tiến độ qua API được hỗ trợ. Dọn listener và timer khi component unmount. Nếu API tiến độ không phát liên tục, dùng một timer có giới hạn tần suất.
- Kiểm tra timestamp theo mili giây, tìm dòng hiện tại bằng tìm kiếm nhị phân. Khi tua hoặc đổi bài, tính lại chỉ số dòng.
- Tôn trọng thiết lập giảm chuyển động. Cho phép tắt cuộn tự động khi người dùng đang cuộn thủ công.

### Nguồn lời

Tạo interface `LyricsProvider` trả về các dòng gồm `id`, `text`, `startMs` và `endMs` nếu có. Tách provider khỏi UI để thay nguồn sau này.

Spotify Web API không cung cấp endpoint công khai để lấy đầy đủ lời bài hát. Cần xác định nguồn được cấp quyền cho mục đích sử dụng, lưu trữ và gửi dịch vụ AI. Bản đầu có thể dùng tệp LRC do người dùng cung cấp và có quyền sử dụng để phát triển luồng đồng bộ. Chỉ tích hợp nguồn khác sau khi kiểm tra điều kiện sử dụng. Không dựa vào endpoint nội bộ như một hợp đồng ổn định.

### Máy Linux hiện tại

Spotify đã được báo là bản Snap. Spicetify thường không sửa được bản Snap. Trước khi cài, đối chiếu hướng dẫn chính thức về bản Spotify tương thích. Việc chuyển bản cài là bước riêng, cần lưu ý dữ liệu cục bộ và không gỡ bản đang dùng trước khi bản mới hoạt động.

## 5. Phiên âm Pinyin

- Dùng `pinyin-pro` với dấu thanh, giữ dấu câu và nội dung không phải tiếng Trung.
- Xử lý theo dòng có ngữ cảnh từ để giảm lỗi chữ đa âm. Cho phép sửa thủ công khi cách đọc phụ thuộc ngữ cảnh.
- Phiên âm chạy ở client, không gọi Gemini và không phát sinh phí API.
- Tách phiên âm và dịch nghĩa thành hai lớp hiển thị. Bật hoặc tắt từng lớp trong cài đặt.
- Không tự chuyển chữ phồn thể thành giản thể trên lời gốc. Nếu cần, thêm tùy chọn chuyển đổi riêng và giữ nguyên nguồn.

## 6. Dịch bằng Gemini

Dùng SDK Python chính thức `google-genai` trong gói độc lập `ai/` (`spotify-translate-ai`). Model đặt trong biến môi trường `GEMINI_MODEL` để có thể đổi khi model ngừng hỗ trợ. Khóa chỉ nằm ở backend.

### Đầu vào và đầu ra

Gửi ngôn ngữ đích, ngôn ngữ nguồn nếu biết, và danh sách dòng có ID. Đưa lời vào trường dữ liệu riêng trong prompt. Yêu cầu dịch tự nhiên theo ngữ cảnh toàn bài, giữ ý và cách xưng hô nhất quán, không thêm dòng.

```json
{
  "targetLanguage": "vi",
  "lines": [
    {"id": "l001", "text": "你好"},
    {"id": "l002", "text": "再见"}
  ]
}
```

Đầu ra mong muốn

```json
{
  "lines": [
    {"id": "l001", "translation": "Xin chào"},
    {"id": "l002", "translation": "Tạm biệt"}
  ]
}
```

Dùng structured output theo khả năng của model và kiểm tra schema ở backend. Xác nhận đủ ID, không trùng, không có ID lạ. Giữ timestamp gốc, không yêu cầu AI tạo lại. Với bài dài, chia theo đoạn và gửi ngữ cảnh lân cận. Chỉ lưu khi kết quả hợp lệ.

### Chi phí và giới hạn

Gemini có hạn mức và mức giá tùy model, khu vực và loại tài khoản. Kiểm tra trang giá và rate limit chính thức trước khi chọn model. Không giả định mọi lượt gọi đều miễn phí.

- Ghi số token đầu vào và đầu ra nếu API trả về.
- Ước tính chi phí bằng token thực tế và bảng giá theo model.
- Tra cache trước khi gọi AI. Gộp yêu cầu trùng nhau để giảm phí.
- Giới hạn kích thước yêu cầu, thời gian chờ và số lần thử lại.
- Khi gặp 429 hoặc lỗi tạm thời, thử lại có khoảng chờ tăng dần và giới hạn số lần. Hiển thị lỗi khi hết lượt thử.
- Không ghi API key hoặc toàn bộ lời vào log mặc định.

## 7. MySQL và lưu bản dịch

Dùng SQLAlchemy 2.x với PyMySQL và Alembic trong gói độc lập `db/` (`spotify-translate-db`). Đặt model trong `db/src/spotify_translate_db/` và migration trong `db/alembic/`. Dùng migration có phiên bản cho mọi thay đổi schema. Bật utf8mb4 để lưu chữ Hán và tiếng Việt.

| Bảng | Dữ liệu chính |
|---|---|
| users | id, thông tin xác thực, created_at |
| tracks | id, source, external_id, title, artist, duration_ms |
| lyric_versions | id, track_id, source, content_hash, lines_json, created_at |
| translations | id, user_id, lyric_version_id, target_language, model, prompt_version, status, created_at |
| translation_lines | id, translation_id, line_id, translated_text, is_manual_edit, updated_at |
| user_settings | user_id, target_language, show_pinyin, show_translation |

Khóa duy nhất cho bài theo source và external_id khi nguồn có ID ổn định. Hash lời sau khi chuẩn hóa theo quy tắc có phiên bản. Khi lời thay đổi, tạo phiên bản mới để tránh ghép sai dòng.

Khóa cache gồm người dùng, phiên bản lời, ngôn ngữ đích, model và phiên bản prompt. Tạo unique index phù hợp để tránh trùng. Bản chỉnh sửa thủ công được đánh dấu và giữ lại khi người dùng yêu cầu dịch lại.

Các dòng đã dịch được lưu trực tiếp vào bảng `translation_lines` (khóa ngoại `translation_id`, đánh dấu `is_manual_edit` cho bản sửa thủ công) để hỗ trợ sửa, tìm kiếm, truy vấn từng dòng và giữ lại bản sửa tay khi người dùng yêu cầu dịch lại.

## 8. API dự kiến

| Phương thức | Đường dẫn | Chức năng |
|---|---|---|
| GET | /health | Trạng thái dịch vụ |
| POST | /api/v1/tracks/resolve | Đăng ký hoặc tìm bài và phiên bản lời |
| GET | /api/v1/translations | Tìm bản dịch của người dùng |
| POST | /api/v1/translations | Lấy cache hoặc tạo bản dịch |
| GET | /api/v1/translations/:id | Xem bản dịch |
| PATCH | /api/v1/translations/:id | Lưu chỉnh sửa thủ công |
| DELETE | /api/v1/translations/:id | Xóa bản dịch được chọn |
| GET / PUT | /api/v1/settings | Đọc và cập nhật cài đặt |

Dùng schema chung để kiểm tra request và response. Quy định mã lỗi cho thiếu lời, không xác thực, vượt hạn mức, lỗi AI và lỗi database. Phân trang thư viện. Với yêu cầu dịch lâu, MVP có thể dùng request có timeout; nếu cần tiếp tục sau khi đóng trang, bổ sung job và endpoint xem trạng thái.

### Xác thực và bảo vệ dữ liệu

Bản cá nhân có thể dùng token truy cập riêng, nhập trong cài đặt tiện ích và web. Backend kiểm tra token và gắn mọi truy vấn với chủ sở hữu. Không đóng gói token hoặc khóa Gemini vào bundle. Ưu tiên lắng nghe localhost khi chạy trên một máy, cấu hình CORS theo origin thực tế của Spotify và web. Nếu triển khai qua mạng, dùng HTTPS và cơ chế đăng nhập phù hợp. Không mở MySQL ra Internet.

## 9. Giao diện

### Trong Spotify

- Hiển thị tên bài, nghệ sĩ, lời gốc, Pinyin và bản dịch.
- Làm nổi dòng đang hát, bấm dòng để tua nếu nguồn có timestamp và API hỗ trợ.
- Chọn tiếng Việt hoặc tiếng Anh, bật tắt Pinyin, dịch lại có chủ đích.
- Hiển thị trạng thái bản dịch đã lưu, đang dịch và lỗi.
- Dùng CSS phù hợp màu nền Spotify. Giới hạn selector trong vùng tiện ích để tránh ảnh hưởng trang khác.

### Trang Next.js

- Trang thư viện có tìm theo bài và nghệ sĩ, lọc ngôn ngữ.
- Trang chi tiết cho phép xem và sửa từng dòng.
- Trang cài đặt quản lý ngôn ngữ và tùy chọn hiển thị.
- Tailwind CSS v4 dùng plugin PostCSS `@tailwindcss/postcss` và `@import "tailwindcss";` trong CSS chính.
- Nếu dùng lớp Tailwind trong Custom App, cấu hình bước biên dịch CSS riêng và kiểm tra đường dẫn quét nguồn. Hạn chế preflight toàn cục trong Spotify.

## 10. Cấu hình và lệnh dự kiến

```dotenv
MYSQL_HOST=127.0.0.2
MYSQL_PORT=3306
DATABASE_URL=mysql+pymysql://spotify_user:123456@127.0.0.2:3306/spotify_translate?charset=utf8mb4
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
API_HOST=127.0.0.1
API_PORT=4000
CORS_ORIGINS=http://localhost:3000,https://xpui.app.spotify.com
APP_ACCESS_TOKEN=change_me_personal_access_token
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4000
```

Giữ `.env`, `.env.local`, khóa, token, `node_modules`, `.venv`, `.next`, `dist` và dữ liệu MySQL ngoài Git. Chỉ commit `.env.example` với giá trị mẫu. Không dùng biến `NEXT_PUBLIC_` cho bí mật.

Vận hành thống nhất qua `Makefile`:

```bash
make doctor
make init
make db-up
make db-migrate
make dev-api
make dev-web
make apply-spicetify
```

Chạy các dịch vụ dài hạn trong terminal riêng. Sau khi build, cài Custom App vào Spicetify và áp dụng cấu hình theo hướng dẫn chính thức. Đưa phiên bản Node và npm đã chọn vào README và khóa phiên bản trong repo.

## 11. Kế hoạch triển khai

### Giai đoạn 1 — Khung dự án

- [x] Tạo npm workspaces, cấu hình TypeScript, `Makefile`, bộ file môi trường & tài liệu chuẩn.
- [x] Tạo FastAPI (Python + `uv`), Next.js 16.5, Tailwind v4 và script esbuild.
- [x] Tạo manifest Custom App và trang khởi động.
- [x] Tạo Docker Compose cho MySQL 8.4 (`utf8mb4`, `127.0.0.2:3306`), schema SQLAlchemy và migration Alembic đầu tiên.
- [x] Viết README cài đặt, biến môi trường và lệnh chạy.

Kết quả mong đợi là web mở được, API trả health và Spicetify nạp được trang tiện ích.

### Giai đoạn 2 — Lời đồng bộ & Kiến trúc 3 tầng lời

- [x] Theo dõi bài và tiến độ qua Spicetify (`songchange`, `onplaypause`, `onprogress`, fallback polling khi pause).
- [x] Đọc LRC do người dùng cung cấp (hỗ trợ 1 tầng, LRC đa tầng 3 dòng cùng timestamp và lời tĩnh) qua `LyricsProvider`.
- [x] Tự nhận diện ngôn ngữ gốc (`vi`/`en`/`zh`) và hiển thị 3 tầng lời (Gốc + 2 lớp phụ) với tìm kiếm nhị phân, bấm tua, tự tắt auto-scroll khi cuộn tay và hủy request khi đổi bài.
- [x] Xử lý thiếu lời (kèm trình nhập `.lrc` + 4 mẫu test) và lời tĩnh không có timestamp.

Kết quả mong đợi là lời chạy đúng theo tiến độ và đổi bài không giữ dữ liệu cũ.

### Giai đoạn 3 — Pinyin

- [x] Tích hợp `pinyin-pro` vào gói dùng chung `packages/romanization`.
- [x] Hiển thị dấu thanh và giữ dấu câu (chạy tức thì tại client cho nhạc Trung và sinh Pinyin từ bản dịch `zh` cho nhạc Việt/Anh theo Phương án A).
- [x] Thêm tùy chọn bật tắt từng lớp lời trên cả màn hình Lyrics mặc định `🎤` và trang `文A`.

### Giai đoạn 4 — Gemini và lưu trữ

- [x] Tạo adapter Gemini (`google-genai`), schema và prompt có phiên bản (`v1`), model `gemini-3.5-flash-lite`.
- [x] Xây API dịch (`POST /api/v1/translations`, `/batch`), cache và kiểm tra khớp 1-1 ID dòng.
- [x] Lưu bản dịch từng dòng vào MySQL (`translation_lines`), bảo toàn `is_manual_edit`, xử lý yêu cầu trùng.
- [x] Bổ sung giới hạn, timeout, retry 429 và thông báo lỗi.
- [x] Kiểm tra nghe lại bài dùng bản lưu (0.011s) và không gọi AI.

### Giai đoạn 5 — Thư viện web

- [x] Xây danh sách bài hát & bản dịch, tìm kiếm, lọc trạng thái/ngôn ngữ và phân trang (`GET/POST/DELETE /api/v1/tracks`, `LibraryStudio`).
- [x] Cho phép xem 3 tầng (Gốc + Dịch + Pinyin), sửa tay từng dòng (`is_manual_edit`), xóa bản dịch/bài hát, thêm bài mới và yêu cầu dịch bổ sung/dịch lại.
- [x] Hoàn thiện xác thực token và kiểm tra quyền sở hữu.
- [ ] Đồng bộ cài đặt ngôn ngữ với tiện ích (nếu cần lưu settings chung qua API).

### Giai đoạn 6 — Hoàn thiện

- [ ] Kiểm tra build trên môi trường Spotify mục tiêu.
- [ ] Kiểm tra bài tiếng Trung, Việt, Anh và bài có lời tĩnh.
- [ ] Kiểm tra lỗi mạng, Gemini 429, database mất kết nối và chuyển bài nhanh.
- [ ] Kiểm tra migration trên database mới và quy trình sao lưu, khôi phục.
- [ ] Viết hướng dẫn cài, cập nhật và gỡ Custom App.

## 12. Kiểm tra nghiệm thu

| Tình huống | Kết quả mong đợi |
|---|---|
| Bài tiếng Trung | Có chữ gốc và Pinyin, bản dịch đúng ngôn ngữ |
| Bài tiếng Việt | Có lời gốc và bản dịch Anh khi chọn |
| Mở lại bài đã dịch | Đọc bản lưu nếu khóa cache còn phù hợp |
| Chuyển bài lúc AI đang xử lý | Kết quả cũ không xuất hiện trên bài mới |
| Tua về đầu bài | Dòng đang hát được tính lại |
| Lời gốc thay đổi | Tạo phiên bản lời mới |
| Gemini trả thiếu ID | Không lưu kết quả sai, hiển thị lỗi hoặc thử lại có giới hạn |
| MySQL ngừng hoạt động | Hiển thị lỗi lưu trữ và cho phép thử lại |
| Người dùng sửa bản dịch | Bản sửa được giữ khi mở lại |

## 13. Git và quản lý phiên bản

- Nhánh khởi tạo dùng `feat/project-setup` theo quy ước đã chọn.
- Nhánh tiếp theo có thể dùng `feat/synced-lyrics`, `feat/pinyin`, `feat/gemini-translation`, `feat/translation-library`.
- Commit theo Conventional Commits, ví dụ `chore: initialize monorepo`.
- Không đưa khóa API, token, lời chưa được phép phân phối hoặc bản sao database vào Git.
- Nếu tham khảo Tuna285, kiểm tra giấy phép tại đúng phiên bản mã nguồn trước khi tái sử dụng. Ghi nguồn và giữ thông báo bản quyền khi giấy phép yêu cầu.

## 14. Tài liệu tham khảo

- [Spicetify Custom Apps](https://spicetify.app/docs/development/custom-apps)
- [Spicetify Getting Started](https://spicetify.app/docs/getting-started)
- [Spicetify Creator](https://github.com/spicetify/spicetify-creator)
- [Dự án tham khảo Tuna285](https://github.com/Tuna285/custom-of-lyrics-plus)
- [Next.js](https://nextjs.org/docs)
- [Tailwind CSS với Next.js](https://tailwindcss.com/docs/installation/framework-guides/nextjs)
- [esbuild](https://esbuild.github.io/)
- [pinyin-pro](https://pinyin-pro.cn/en/guide/start.html)
- [Gemini API](https://ai.google.dev/gemini-api/docs)
- [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing)
- [Drizzle với MySQL](https://orm.drizzle.team/docs/get-started-mysql)
