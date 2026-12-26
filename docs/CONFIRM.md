# Quy định hỏi lại trước thao tác quan trọng

Nguồn duy nhất: `packages/shared/src/confirm.ts` (`CONFIRM_RULES`). Giao diện dùng `useConfirm()` trong `apps/web/components/pms/confirm.tsx`.

| Mức | Hỏi lại thế nào |
|---|---|
| 1 | Hộp xác nhận: tên thao tác, đối tượng, hệ quả. Enter để đồng ý. |
| 2 | Như mức 1, nút đỏ, bắt buộc lý do (ít nhất 3 ký tự), không nhận Enter. |
| 3 | Như mức 2, thêm gõ lại mã xác nhận (ngày, kỳ, số lượng). Không hoàn tác được. |

## Mức 1

- `fo.checkin`: Nhận phòng
- `fo.checkout`: Trả phòng
- `fo.move_room`: Đổi phòng
- `pay.pay`: Ghi sổ chi lương
- `pos.check_cancel`: Huỷ order chưa có món (mở nhầm, khách không gọi món)
- `fo.group_checkin`: Nhận phòng cả đoàn
- `fo.group_checkout`: Trả phòng cả đoàn
- `ch.close_folio`: Đóng folio
- `ch.transfer`: Chuyển phí sang folio khác
- `ch.route`: Đặt quy tắc định tuyến folio
- `ch.route_end`: Kết thúc quy tắc định tuyến folio
- `ar.transfer`: Chuyển sang công nợ
- `ar.receipt_adopt`: Nhận khoản thu ghi ở Kế toán thành phiếu thu công nợ
- `pos.shift_close`: Đóng ca thu ngân
- `pos.settle_room`: Chuyển bill vào phòng hoặc công nợ
- `fnb.kitchen_clear`: Dọn phiếu bếp cũ của hoá đơn đã thanh toán
- `fnb.breakfast_uncheck`: Bỏ lượt ăn sáng đã soát
- `ap.supplier_toggle`: Ngừng dùng, dùng lại nhà cung cấp
- `ap.settle`: Trả nhà cung cấp theo hoá đơn đã chọn
- `ap.settle_unlinked`: Trả nhà cung cấp, không gắn hoá đơn
- `ap.settle_attach`: Ghi nhận hoá đơn đã trả bằng khoản chi đã ghi từ trước
- `sys.room_toggle`: Ngừng dùng, dùng lại phòng
- `sys.room_type_house_use`: Chuyển loại phòng sang Nội bộ hoặc mở bán lại
- `sys.user_unlock`: Mở khoá tài khoản
- `sys.discard_changes`: Bỏ thay đổi chưa lưu (đóng hộp sửa chức danh, tài khoản)

## Mức 2

- `fo.house_use`: Đặt phòng Nội bộ / Khách mời (giá 0); lý do lưu vào nhật ký `reservation.house_use`
- `fo.cancel`: Huỷ đặt phòng
- `fo.no_show`: Đánh không đến
- `fo.fee_waive`: Miễn, giảm phí huỷ
- `fo.rate_override`: Đổi giá phòng thủ công
- `fo.checkout_undo`: Huỷ trả phòng
- `fo.guest_merge`: Gộp hồ sơ khách
- `ch.void`: Huỷ dòng phí, dòng thanh toán
- `ch.rebate`: Điều chỉnh giảm
- `pos.discount`: Giảm giá hoá đơn
- `pos.void`: Huỷ món
- `pos.check_void`: Huỷ cả order đã có món (còn món đã báo bếp thì chỉ quản lý)
- `pos.reopen`: Mở lại hoá đơn đã thanh toán
- `pos.voucher_void`: Huỷ phiếu quà tặng
- `hk.ooo`: Khoá phòng hỏng
- `gl.reverse`: Đảo chứng từ
- `sys.user_lock`: Khoá tài khoản

## Mức 3

- `fo.night_audit`: Chạy kiểm toán đêm
- `einv.issue`: Phát hành hoá đơn điện tử
- `einv.adjust`: Thay thế, điều chỉnh hoá đơn điện tử
- `gl.period_close`: Khoá sổ kỳ kế toán
- `gl.period_reopen`: Mở lại kỳ kế toán
- `pay.approve`: Duyệt, chi, huỷ bảng lương
- `hr.sc_post`: Ghi sổ chia quỹ phí phục vụ
- `privacy.anonymize`: Ẩn danh dữ liệu khách

Thêm thao tác mới: khai báo trong `CONFIRM_RULES`, rồi gọi `const ok = await ask({ action, subject }); if (!ok) return;` trước khi gửi lệnh. Với mức 2 trở lên, nên gửi `ok.reason` lên máy chủ để lưu nhật ký.

## Kiểm soát hai người (maker-checker)

Quy tắc trong `packages/shared/src/permissions.ts` (`validateMakerChecker`), áp ở API qua `apps/api/src/common/maker-checker.ts`. So theo tài khoản, nên quản trị và người kiêm nhiều chức danh cũng không tự duyệt được việc của mình.

Đang bắt buộc (quyết định 12/2026):

- Đảo chứng từ sổ cái (`GL_ENTRY_REVERSE`): người lập chứng từ không tự đảo; một người khác có quyền `GL.REVERSE` thực hiện.
- Duyệt bảng lương (`PAYROLL_APPROVE`): ai đã tính, tính lại bảng lương hoặc sửa thưởng trên phiếu thì không tự duyệt; một người khác có quyền `PAY.APPROVE` duyệt.

Chưa bắt buộc (lễ tân, thu ngân trực một mình ca đêm; vẫn hỏi lại, ghi lý do và ghi nhật ký): huỷ dòng phí, hoàn tiền, đổi giá vượt ngưỡng.
