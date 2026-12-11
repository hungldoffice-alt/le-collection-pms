# Phản hồi thao tác

Mọi thao tác gọi server action đều có phản hồi chung, do `FeedbackProvider` (apps/web/components/pms/feedback.tsx) bọc toàn ứng dụng trong `app/layout.tsx`. Màn hình mới không phải viết thêm gì.

| Lúc | Nhân viên thấy |
|---|---|
| Đang chạy | Thanh tiến trình mảnh trên cùng. Nút vừa bấm tự khoá và hiện vòng quay (chống bấm 2 lần). Quá 0,4 giây hiện "Đang xử lý…" |
| Thành công | Thông báo xanh "Đã lưu", tự ẩn sau 3,5 giây. Chỉ hiện khi action có ghi dữ liệu (gọi `revalidatePath`) hoặc chuyển trang, nên các action chỉ đọc không báo |
| Lỗi | Thông báo đỏ, không tự ẩn. Kết quả `{ error }` được dịch sang câu dễ hiểu (Forbidden → chưa có quyền, Conflict → người khác vừa sửa, mất mạng, máy chủ lỗi…) |

Câu riêng cho thao tác: `const toast = useToast(); toast.success('Đã nhận phòng 203')`. Gọi trong lúc action vừa xong thì câu chung tự bỏ, không hiện 2 lần.

Thêm câu dịch lỗi: bảng `FRIENDLY` trong feedback.tsx.
Trang `/login` không hiện thông báo tự động.
