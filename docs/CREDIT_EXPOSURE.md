# Hạn mức tín dụng tổng của đối tác (Phase 146)

Trang **Công nợ → Hạn mức tín dụng tổng** (`/ar?tab=exposure`), tài khoản cấp chuỗi (quản lý, kế toán, kinh doanh) hoặc quản trị. Áp cho đối tác (đại lý, lữ hành, OTA, công ty) **có đặt hạn mức** (`creditLimit`); đối tác không đặt hạn mức không bị chặn.

## Dư nợ tổng (trên mọi cơ sở)

```
công nợ chưa thu   = hoá đơn công nợ còn mở − tiền đối tác đã nộp chưa cấn trừ (có thể âm)
khách đang ở       = số dư dương các folio đang mở của đặt phòng ĐANG Ở thuộc đối tác
đặt phòng sắp tới  = tiền phòng các đêm chưa ghi (từ ngày kinh doanh của cơ sở, giá từng đêm + giường phụ)
                     của đặt phòng ĐÃ XÁC NHẬN / ĐANG Ở, trừ tiền cọc đã thu trên folio (số dư âm)
dư nợ tổng         = max(0, công nợ chưa thu + khách đang ở + đặt phòng sắp tới)
```

- Không tính đặt phòng nội bộ / khách mời, đặt phòng huỷ, không đến, chờ xác nhận.
- Công nợ âm (đối tác nộp trước) bù vào hai phần còn lại: đây là cách "thu cọc trước" ở cấp đối tác.
- Trạng thái: Trong hạn mức, Sắp chạm hạn mức (từ `CREDIT_EXPOSURE_WARN_PCT` = 80%), Vượt hạn mức.

## Chặn đặt phòng trả sau

- Khi tạo đặt phòng có đối tác thanh toán (đặt theo hợp đồng giá, đặt từ sự kiện / đoàn, đặt có đối tác), sau khi tạo folio, trong cùng giao dịch, máy tính lại dư nợ **đã gồm đặt phòng mới** dưới khoá theo đối tác (`ar-agent:<id>`, dùng chung với chuyển công nợ). Vượt hạn mức thì huỷ cả giao dịch, trả `409 CREDIT_EXPOSURE_EXCEEDED` kèm con số từng phần.
- Mở lại: thu cọc trên đặt phòng cũ, thu nợ / nhận phiếu thu đối tác nộp trước, tăng hạn mức, hoặc **quản trị cho vượt có thời hạn** (`POST ar/accounts/:id/credit-override`, có lý do, tối đa 30 ngày, dùng chung với khoá tín dụng Phase 89).
- Khoá tín dụng do nợ quá hạn (Phase 89) vẫn kiểm trước như cũ.
- Chưa kiểm khi gia hạn ngày ở hoặc thêm phòng vào đặt phòng có sẵn (xem ngoại lệ trong SIGNOFF).

## API

`GET ar/credit-exposure` (danh sách, xếp vượt hạn mức lên đầu) · `GET ar/accounts/:id/exposure` (chi tiết từng đặt phòng).
