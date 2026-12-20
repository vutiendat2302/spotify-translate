# Hướng dẫn phát triển (Development Guide — Linux)

## 1. Yêu cầu môi trường

| Công cụ | Phiên bản khuyến nghị | Kiểm tra |
|---|---|---|
| Node.js / npm | `>= 24.0` / `>= 11.0` | `node -v && npm -v` |
| Python / `uv` | `>= 3.12` (khuyến nghị `3.14`) / `uv` | `python3 --version && uv --version` |
| Docker & Compose | Docker Engine + Compose v2/v5 | `docker compose version` |
| GNU Make | `>= 4.0` | `make --version` |
| Spotify Desktop | Bản `.deb` (apt), **không dùng Snap** | `dpkg -l \| grep spotify-client` |
| Spicetify CLI | `>= 2.46` | `spicetify --version` |

## 2. Khởi tạo lần đầu

```bash
# Kiểm tra toàn bộ công cụ
make doctor

# Tạo .env từ .env.example và cài dependencies JS + Python
make init

# Bật MySQL 8.4 (địa chỉ 127.0.0.2:3306) và chạy migration đầu tiên
make db-up
make db-migrate
```

## 3. Chạy dịch vụ phát triển (mỗi dịch vụ 1 terminal)

```bash
# Terminal 1 — Backend FastAPI (http://127.0.0.1:4000, Swagger tại /docs)
make dev-api

# Terminal 2 — Web Next.js (http://localhost:3000)
make dev-web

# Terminal 3 — Build & cài Custom App vào Spotify Desktop
make apply-spicetify
```

## 4. Làm việc với Migration (Alembic)

```bash
# Tạo migration mới sau khi sửa db/src/spotify_translate_db/models.py
make db-revision msg="mo_ta_thay_doi"

# Áp dụng migration lên MySQL
make db-migrate
```

## 5. Xử lý lỗi thường gặp trên Linux

- **Spotify cài bằng `apt` mở lên tự thoát ngay (`exit 1`)**: Thường do file `SingletonLock` trong `~/.cache/spotify/` lưu hostname cũ. Xóa 3 file lock rồi mở lại:
  ```bash
  rm -f ~/.cache/spotify/SingletonLock ~/.cache/spotify/SingletonSocket ~/.cache/spotify/SingletonCookie
  ```
- **Spicetify không ghi được vào `/usr/share/spotify`**:
  ```bash
  sudo chmod a+wr /usr/share/spotify
  sudo chmod a+wr /usr/share/spotify/Apps -R
  ```
- **Mở DevTools trong Spotify để debug Custom App**: Chạy `spicetify enable-devtools`, sau đó bấm `Ctrl + Shift + I` trong cửa sổ Spotify.
- **Docker daemon chưa chạy**: Chạy `sudo systemctl start docker` trước khi gọi `make db-up`.
