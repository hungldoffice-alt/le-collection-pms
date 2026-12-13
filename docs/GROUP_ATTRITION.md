# Hụt phòng và ăn uống của đoàn (Phase 153)

Trang **Sự kiện → chi tiết → Hụt phòng / ăn uống** (`/mice/<id>/attrition`). Kinh doanh và quản lý có quyền `SM.ATTRITION` lập điều khoản; lễ tân, kế toán xem được.

## Điều khoản

- **Cam kết đêm phòng**: bỏ trống thì lấy tổng phòng-đêm của khối phòng hiện tại.
- **Được hụt**: phần trăm (điểm cơ bản, mặc định `GROUP_ATTRITION_ALLOWABLE_BP` = 2000 = 20%). Mức bảo đảm = cam kết × (1 − được hụt), làm tròn lên.
- **Giá phạt mỗi đêm hụt**: bỏ trống thì lấy giá đoàn bình quân theo số phòng của khối phòng.
- **Doanh thu ăn uống tối thiểu** (tuỳ chọn) và phần trăm được hụt riêng. Doanh thu thực tế lấy theo BEO (các buổi chưa huỷ, đồ ăn / đồ uống / rượu), đã gồm phí phục vụ và VAT.
- **Mốc soát**: số ngày trước ngày đến (mặc định `GROUP_ATTRITION_MILESTONES` = 30,14,7, tối đa 6 mốc). Nếu sự kiện chưa có hạn nhả khối phòng thì hệ thống đặt hạn nhả bằng mốc cuối.
- Chỉ đặt điều khoản trước ngày đến, sự kiện chưa huỷ / mất / hoàn tất. Từ khi có mốc soát đầu tiên thì điều khoản **khoá** (`ATTRITION_LOCKED`, trigger CSDL): thay đổi bằng phụ lục hợp đồng và điều chỉnh trên folio.

## Soát ở mỗi mốc

Night Audit (sau bước ghi BEO) soát mọi sự kiện **đã chốt có folio tổng** đến mốc ở ngày kinh doanh. Quản lý bấm "Soát ngay" để soát các mốc đã đến hạn trong ngày (không soát trước mốc).

1. Đêm phòng đã đặt = đêm có khách của các đặt phòng gắn sự kiện (huỷ, trả sớm tự trừ).
2. Hụt = bảo đảm − đã đặt; phí = hụt × giá phạt. **Chỉ ghi phần tăng thêm** so với các mốc trước, nên khách đặt thêm sau mốc trước không bị ghi trùng; phí đã ghi không tự hoàn khi đoàn đặt thêm (quản lý điều chỉnh trên folio nếu hợp đồng cho phép).
3. Ghi vào folio tổng của sự kiện, bộ phận **Phí huỷ / không đến** (`CANCEL_FEE`, không VAT), mã nguồn `ATTR:<sự kiện>:<mốc>:R|C` để không ghi hai lần.
4. Mốc trùng hạn nhả khối phòng ghi phí trước, phòng chưa đặt nhả từ ngày kinh doanh sau.
5. Mỗi mốc lưu một biên bản (`event_attrition_reviews`, chỉ thêm, `APPEND_ONLY`): cam kết, bảo đảm, đã đặt, hụt, phí, ăn uống, phòng còn giữ. Folio tổng đã đóng thì biên bản ghi chú để kế toán lập hoá đơn công nợ riêng.

## Mã lỗi

`ATTRITION_NO_TERMS`, `ATTRITION_NOT_DEFINITE`, `ATTRITION_EVENT_STARTED`, `ATTRITION_EVENT_CLOSED`, `ATTRITION_LOCKED`.
