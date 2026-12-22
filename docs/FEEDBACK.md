# Phản hồi thao tác

Mọi thao tác gọi server action đều có phản hồi chung, do `FeedbackProvider` (apps/web/components/pms/feedback.tsx) bọc toàn ứng dụng trong `app/layout.tsx`. Màn hình mới không phải viết thêm gì.

| Lúc | Nhân viên thấy |
|---|---|
| Đang chạy | Thanh tiến trình mảnh trên cùng. Nút vừa bấm tự khoá và hiện vòng quay (chống bấm 2 lần). Quá 0,4 giây hiện "Đang xử lý…" |
| Thành công | Thông báo xanh nói rõ việc vừa làm (xem "Câu báo cụ thể"), tự ẩn sau 3 giây (di chuột vào thì dừng đếm). Chỉ hiện khi action có ghi dữ liệu (gọi `revalidatePath`) hoặc chuyển trang, nên các action chỉ đọc không báo |
| Lỗi | Thông báo đỏ, giữ đến khi bấm × (thao tác sau thành công thì tự xoá); ô nhập sai giữ viền đỏ. Kết quả `{ error }` được dịch sang câu dễ hiểu (Forbidden → chưa có quyền, Conflict → người khác vừa sửa, mất mạng, máy chủ lỗi…) |

Câu riêng cho thao tác: `const toast = useToast(); toast.success('Đã nhận phòng 203')`. Gọi trong lúc action vừa xong thì câu chung tự bỏ, không hiện 2 lần.

Thêm câu dịch lỗi: bảng `FRIENDLY` trong feedback.tsx.
Trang `/login` không hiện thông báo tự động.

## Đợt 2

- **Câu riêng theo thao tác**: server action trả `notice` (`lib/notice.ts`), ví dụ "Đã nhận phòng 101 cho khách Nguyễn Văn A", "Phòng 103: Sạch → Đã kiểm", "Đã thanh toán 1.250.000 đ, trả lại khách 50.000 đ". Đã có cho lễ tân, folio, buồng phòng, POS, bếp, kiểm toán đêm.
- **Hoàn tác**: `notice.undo` + `components/pms/undo-registry.ts`. Hiện có: trả phòng (cần quyền FO.CHECKOUT.UNDO), huỷ đặt phòng → Khôi phục (FO.RES.REINSTATE), trạng thái buồng phòng (API `revert: true`: chỉ lần đổi gần nhất của chính mình trong 10 phút). Di chuột vào thông báo để giữ nút lâu hơn 3 giây.
- **Lỗi theo ô**: lỗi kiểm dữ liệu "email must be an email" được gắn vào ô `name="email"` (hoặc `data-field`) trong form / hộp thoại chứa nút vừa bấm, viền đỏ + dòng chữ dưới ô, con trỏ nhảy tới ô đầu tiên. Ô mới cần `name` trùng tên trường của API.
- **Thao tác dài**: `useLongTask()` (`components/pms/long-task.tsx`) hiện các bước và bảng kết quả. Đang dùng cho kiểm toán đêm và thêm cơ sở.
- **Chuyển trang**: thanh tiến trình trên cùng khi bấm liên kết nội bộ.
- **Âm báo**: `NewWorkAlert` trên màn hình bếp (phiếu mới) và buồng phòng (phòng mới cần dọn), bật/tắt và âm lượng lưu theo từng máy.

## Câu báo cụ thể (23/12/2026)

Anh Hưng yêu cầu: thông báo phải nói rõ đã làm việc gì, với cái gì. Câu đủ ý gồm **động từ + đối tượng + số liệu chính**; lý do, hệ quả để ở câu phụ.

- "Đã thu 8.550.000 đ tiền mặt vào folio Khách, phòng A202" · "Đặt phòng LC-0012, phòng A202, khách Nguyễn Văn A. Đã thu đủ, folio hết nợ."
- Action mới bọc `withNotice(run(...), (d) => [câu chính, câu phụ])` (`lib/notice.ts`). `d` là dữ liệu máy chủ trả. Hàm ghép chữ: `tag(d, body)` mã và tên, `span(body)` khoảng ngày, `dayOf`, `monthOf`, `timeOf`, `vnd`, `methodVi`, `deptVi`.
- Câu chính chưa nhắc tới đối tượng thì khung chung tự thêm: đối tượng trong hộp xác nhận (`ask({ subject })`), hoặc hai ô đầu của dòng bảng chứa nút.
- Action không có câu riêng: "Đã thực hiện: <tên nút>" kèm tên trang, không còn "Đã lưu" trống.
- Không đưa mã nội bộ (uuid), số giấy tờ, số điện thoại khách vào câu báo.
