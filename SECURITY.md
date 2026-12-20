# Chính sách bảo mật (Security Policy)

## Nguyên tắc bảo mật của dự án

1. **Quản lý bí mật (Secrets)**:
   - `GEMINI_API_KEY`, `APP_ACCESS_TOKEN`, mật khẩu MySQL **chỉ** tồn tại trong file `.env` cục bộ (bị chặn bởi `.gitignore`).
   - Tuyệt đối không đặt bí mật trong biến `NEXT_PUBLIC_*` hoặc đóng gói vào bundle `apps/spicetify/dist/index.js`.
2. **Giới hạn mạng mặc định (Localhost-first)**:
   - Backend mặc định lắng nghe `127.0.0.1:4000`.
   - MySQL Docker chỉ bind loopback `127.0.0.2:3306:3306`, không mở công khai ra Internet.
   - CORS chỉ cho phép các origin cần thiết (`http://localhost:3000`, `https://xpui.app.spotify.com`).
3. **Dữ liệu & Bản quyền lời bài hát**:
   - Không đưa lời bài hát chưa có quyền phân phối hoặc file dump cơ sở dữ liệu vào Git.
   - Không ghi khóa API hoặc toàn bộ nội dung lời bài hát vào log mặc định.

## Báo cáo lỗ hổng

Nếu phát hiện lỗi bảo mật (rò rỉ token, lỗi xác thực, SQL injection, CORS sai cấu hình), vui lòng tạo báo cáo riêng tư cho chủ kho mã nguồn kèm bước tái hiện tối thiểu thay vì đăng công khai kèm thông tin nhạy cảm.
