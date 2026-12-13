# Giữ lại tiền bảo hành công trình (Phase 163)

Mỗi dự án (trang `/capex`) có mức **giữ lại** trên từng hoá đơn nhà thầu: 0 (không giữ) hoặc 5–10% tổng hoá đơn (gồm thuế), mặc định `CAPEX_RETENTION_BP` (500 = 5%), và **thời hạn bảo hành** tính bằng tháng (mặc định 12).

## Cách tính

- Khi gắn hoá đơn vào mốc: tiền giữ lại = tổng hoá đơn × tỉ lệ, làm tròn xuống đồng; lưu trên mốc, không đổi sau khi mốc đã nghiệm thu (trigger `RETENTION_LOCKED`).
- Khi trả nhà thầu (thanh toán công nợ 331): số trả được = số dư 331 − hoá đơn lệch đối chiếu − hoá đơn của mốc chưa nghiệm thu − **tiền giữ lại của mốc đã nghiệm thu chưa trả**.
- Thời hạn bảo hành bắt đầu ở ngày **nghiệm thu hoàn thành** (dự án có cổng) hoặc ngày chuyển **Hoàn tất** (dự án không cổng).

## Lỗi công trình

- Quản lý, kế toán, buồng phòng (có `FA.CAPEX` hoặc `HK.MAINT`) ghi lỗi: mô tả, phòng hoặc vị trí, mức độ.
- Quản lý có `FA.CAPEX.CERTIFY` đóng lỗi: **Đã sửa** hoặc **Miễn** (miễn ghi nhật ký nhạy cảm), ghi chú ≥ 5 ký tự. Lỗi không xoá được, lỗi đã đóng không mở lại (`SNAG_LOCKED`).

## Trả tiền giữ lại

Người có `FA.CAPEX.RETENTION` (quản lý, kế toán) bấm **Trả tiền giữ lại** kèm lý do ≥ 10 ký tự khi:

- mọi mốc đã nghiệm thu, đã qua ngày hết bảo hành (`RETENTION_NOT_DUE`);
- không còn lỗi công trình đang mở (`RETENTION_OPEN_SNAGS`).

Trả một lần cho cả dự án, ghi nhật ký nhạy cảm `capex.retention_release`; sau đó phần giữ lại được tính vào số trả được và kế toán lập phiếu chi như bình thường. Đã trả thì không đặt lại được (`RETENTION_LOCKED`).

## Giới hạn

- Không ghi bút toán riêng cho tiền giữ lại: khoản này vẫn nằm trong 331 của nhà thầu, chỉ bị chặn khi trả.
- Bảo lãnh bảo hành của ngân hàng thay cho giữ lại tiền chưa được hỗ trợ: đặt mức giữ lại 0 và lưu bảo lãnh ở kho hồ sơ.
- Dự án lập trước bản này có mức giữ lại 0.
