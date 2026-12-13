# Ngân sách trước khai trương và cổng nghiệm thu (Phase 161)

Trang **Dự án cải tạo, trước khai trương** (`/capex`).

## Hai loại ngân sách

| Loại | Dùng cho | Mốc |
|---|---|---|
| Cải tạo | sửa chữa lớn, nâng cấp phòng của cơ sở đang hoạt động | tự đặt tên; gắn cổng nghiệm thu nếu muốn |
| Trước khai trương | xây dựng, hoàn thiện cơ sở mới trước ngày mở cửa | mỗi mốc phải gắn một cổng (`CAPEX_GATE_REQUIRED`) |

Cả hai loại nằm ngoài P&L vận hành: hoá đơn nhà thầu gắn vào mốc phải ghi tài khoản **241** (XDCB dở dang), **242** (chi phí trả trước), **211** hoặc **213** (TSCĐ). Hoá đơn ghi vào tài khoản chi phí (vd 642) không gắn được (`CAPEX_OPERATING_ACCOUNT`): huỷ hoá đơn và nhập lại đúng tài khoản. `CAPEX_GL_GUARD=off` tắt kiểm tra này.

## Bốn cổng nghiệm thu chuẩn

1. Bàn giao mặt bằng (`SITE_HANDOVER`)
2. Hoàn thiện 50% (`FIT_OUT_50`)
3. Chạy thử cơ điện, MEP (`MEP_COMMISSIONED`)
4. Nghiệm thu hoàn thành (`FINAL_ACCEPTANCE`)

- Mỗi cổng chỉ một mốc trong một dự án (`CAPEX_GATE_DUPLICATE`, ràng buộc duy nhất ở CSDL).
- Cổng sau chỉ nghiệm thu khi mọi cổng trước đã nghiệm thu; nghiệm thu hoàn thành cần **mọi** mốc khác (kể cả mốc không gắn cổng) đã nghiệm thu (`CAPEX_GATE_ORDER`).
- Dự án có cổng chỉ chuyển **Hoàn tất** khi mốc Nghiệm thu hoàn thành đã nghiệm thu (`CAPEX_FINAL_ACCEPTANCE_REQUIRED`).
- Nghiệm thu vẫn cần bản scan biên bản ký hai bên như Phase 85; hoá đơn của mốc chưa nghiệm thu vẫn không trả được.

## Giải ngân

Mỗi dự án hiển thị: ngân sách, đã chia mốc, hoá đơn đã gắn, chờ nghiệm thu, được trả, tiền giữ lại bảo hành (xem `CONTRACTOR_RETENTION.md`). API: `GET /properties/:pid/capex/:id/drawdown`.

## Giới hạn

- Không tự kết chuyển 241 sang 211 khi hoàn thành: kế toán lập bút toán ghi tăng tài sản như hiện nay.
- Ngân sách trước khai trương của cơ sở mới đang ở trạng thái Đang chuẩn bị vẫn ghi theo cơ sở đó; báo cáo vận hành không tính các tài khoản trên.
