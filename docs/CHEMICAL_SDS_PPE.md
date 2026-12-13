# Phiếu an toàn hoá chất (SDS) và cấp phát đồ bảo hộ (Phase 171)

Thẻ **Hoá chất, đồ bảo hộ** (`/hse?tab=chemicals`). Xem: quản lý, nhân sự, buồng phòng, thủ kho. Ghi: quyền `HSE.CHEM` (mặc định quản lý, buồng phòng, thủ kho; mẫu chức danh Giám sát buồng, Kỹ thuật, Thủ kho, Buồng phòng kiêm kỹ thuật).

## Phiếu an toàn

Mỗi hoá chất một phiếu (gắn mặt hàng kho nếu có): tên, nhà cung cấp, số CAS, **nguy hại theo nhãn GHS**, **khu dùng** (giặt là, buồng phòng, hồ bơi, xưởng nước, bếp, kỹ thuật, spa), **đồ bảo hộ bắt buộc**, nơi lưu phiếu (đường dẫn tệp hoặc vị trí bản giấy), ngày soát xét trên phiếu, sơ cứu, bảo quản.

- Hoá chất ăn mòn hoặc độc phải ghi ít nhất một loại đồ bảo hộ.
- Một mặt hàng kho chỉ có một phiếu đang dùng (`HSE_SDS_EXISTS`).
- Phiếu không sửa được. Có bản mới: lưu phiếu mới rồi **Ngừng dùng** phiếu cũ (lý do bắt buộc); phiếu ngừng dùng vẫn giữ để tra cứu.
- Phiếu cũ hơn `SDS_REVIEW_MONTHS` tháng (mặc định 36) → nhắc xin bản mới (`SDS_REVIEW_DUE`).

**Hoá chất chưa có phiếu**: mặt hàng nhóm hoá chất tẩy rửa hoặc spa đang tồn kho > 0 ở kho của cơ sở mà chưa có phiếu đang dùng.

## Đồ bảo hộ

Đồ bắt buộc của mỗi nhân viên = hợp các loại đồ trên phiếu đang dùng của khu bộ phận họ dùng hoá chất (buồng phòng → buồng phòng; giặt là; kỹ thuật → kỹ thuật + hồ bơi; xưởng nước; bếp và nhà hàng → bếp; spa).

Ghi cấp phát: nhân viên của cơ sở, ngày cấp trong 30 ngày gần nhất, nhiều loại một lần (mỗi loại một dòng), số lượng, cỡ, đã ký nhận trên sổ hay chưa. Phiếu cấp chỉ thêm.

Hạn thay mặc định: găng tay hoá chất 1 tháng; mặt nạ phòng độc, tạp dề, nút tai 6 tháng; kính, tấm che mặt, ủng, giày, mũ 12 tháng. Còn 7 ngày là "Sắp đến hạn thay"; cảnh báo `PPE_DUE` mỗi tháng một lần cho cơ sở.

Đối chiếu Luật Hoá chất 2025 (số 69/2025/QH15) và văn bản hướng dẫn, Luật An toàn, vệ sinh lao động 2015 về trang bị phương tiện bảo vệ cá nhân. Hạn thay trên là mặc định nội bộ, không phải quy định.
