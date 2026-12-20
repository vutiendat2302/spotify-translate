# Hướng dẫn đóng góp (Contributing)

Cảm ơn bạn đã đóng góp cho **Spotify Translate**. Trước khi bắt đầu, hãy đọc qua [`CONVENTIONS.md`](CONVENTIONS.md) để nắm rõ quy ước nhánh, commit và chuẩn mã nguồn.

## Quy trình làm việc

1. **Kiểm tra môi trường**:
   ```bash
   make doctor
   make init
   ```
2. **Tạo nhánh từ `dev` (hoặc nhánh tính năng hiện tại)**:
   ```bash
   git checkout -b feat/<ten-tinh-nang>
   ```
3. **Thay đổi mã nguồn & migration (nếu đụng DB)**:
   - Không sửa tay schema MySQL; luôn tạo migration bằng:
     ```bash
     make db-revision msg="mo_ta_thay_doi"
     make db-migrate
     ```
4. **Chạy trọn bộ kiểm tra trước khi commit**:
   ```bash
   make check
   make build-web
   ```
5. **Cập nhật tài liệu**:
   - Ghi tóm tắt thay đổi vào mục `## [Unreleased]` trong [`CHANGELOG.md`](CHANGELOG.md).
   - Nếu có quyết định kiến trúc mới, bổ sung vào phần Nhật ký phiên của [`CONVENTIONS.md`](CONVENTIONS.md).
6. **Commit theo Conventional Commits**:
   ```bash
   git commit -m "feat(spicetify): add synced LRC parser"
   ```

## Lưu ý bảo mật trước khi push

- Chạy `git status` để chắc chắn không commit `.env`, `.env.local`, khóa Gemini, token cá nhân hoặc dữ liệu bản sao DB.
