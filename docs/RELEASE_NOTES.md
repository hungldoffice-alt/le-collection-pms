# Ghi chú phát hành ("Có gì mới")

Sau mỗi lần cập nhật máy, mỗi tài khoản thấy hộp "Có gì mới" **một lần** khi mở PMS, chỉ các mục liên quan đến vai trò của mình.
Xem lại toàn bộ ở menu tài khoản > Có gì mới (`/whats-new`). Đã xem tới đâu lưu theo tài khoản (`users.last_seen_release`),
nên đổi máy hay trình duyệt không hiện lại.

## Mỗi PR có thay đổi người dùng thấy được

1. Thêm một mục ở **đầu** `RELEASE_NOTES` trong `apps/web/lib/release-notes.ts`.
2. `id` dạng `YYYY-MM-DD-<số>`, lớn hơn mục trước. Máy so theo ngày rồi theo SỐ thứ tự (`compareReleaseId` trong `@lc/shared`), nên `-33` mới hơn `-7`; đừng so chuỗi. Không sửa `id` của mục đã phát hành.
3. Viết cho nhân viên: tiếng Việt, câu ngắn, nói việc họ làm khác đi thế nào. Không tên bảng, API, mã PR trong nội dung.
4. `kind`: `Mới` (tính năng mới), `Thay đổi` (cách làm cũ đổi), `Lưu ý` (việc phải nhớ, dễ sai).
5. `roles`: chỉ ghi khi mục dành riêng cho một số vai trò. Quản trị, quản lý, người xem luôn thấy hết.
6. PR chỉ sửa lỗi nội bộ, không đổi cách dùng: không cần mục mới.

Phiên bản đang chạy: `GET /api/health` trả `version` (biến `APP_VERSION` khi build / deploy); trang "Có gì mới" hiện số này.
