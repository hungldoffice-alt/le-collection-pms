# Thẻ thao tác nhanh (Phase 72)

In mỗi thẻ ra một trang A5, dán tại quầy / phòng làm việc. Mỗi thẻ chỉ ghi việc hằng ngày và việc phải làm khi có sự cố.
Đường dẫn là trang trong PMS (mở bằng Ctrl K rồi gõ tên trang).

Quy tắc chung cho mọi bộ phận:
- Mỗi người một tài khoản. Không dùng chung, không đưa mật khẩu cho người khác.
- Máy dùng chung (quầy, xưởng): đăng xuất cuối ca. Quên đăng xuất thì vào **Của tôi > Bảo mật đăng nhập** ở máy khác và bấm **Thu hồi** máy đó.
- Mất điện thoại có cài PMS: báo quản lý ngay để thu hồi phiên ở **Quản trị > Tài khoản > Thiết bị**.
- Ngày tháng trên mọi màn hình và giấy in là dd/mm/yyyy.

---

## 1. Lễ tân (Front Desk)

**Đầu ca**
1. Mở **Lễ tân** (`/front-desk`): xem khách đến, khách đi, phòng chưa sạch.
2. Chấm công vào ca (`/hr` > Chấm công). Cơ sở yêu cầu mã: nhập mã 6 số đang hiện trên màn hình mã chấm công.

**Nhận phòng**
1. Chỉ giao phòng **Sạch** hoặc **Đã kiểm**. Phòng bẩn cần quản lý duyệt và lý do.
2. Quét CCCD / hộ chiếu (nút Quét trên form) thay vì gõ tay.
3. Kiểm tra bữa sáng (RO / BB / HB / FB) đã ghi trên đặt phòng.

**Trả phòng**
1. Buồng phòng đã kiểm minibar (cột "Đã kiểm phòng").
2. Không còn sự cố mở trên phòng (hoặc ghi nhận đã biết).
3. Thu đủ, số dư folio bằng 0 hoặc chuyển công nợ đúng đại lý.

**Khi có sự cố**
- Bão, huỷ chuyến bay / tàu: quản lý khai báo ở **Bất khả kháng** (`/force-majeure`) trước, lễ tân mới miễn phí huỷ được.
- Hết phòng: xem **Bán vượt** (`/overbook`), ghi chuyển khách sang cơ sở khác kèm lý do.
- Mất mạng / mất điện: dùng bản danh sách khách in sẵn (Dự phòng, `deploy/contingency`), ghi tay, nhập lại khi có mạng.

---

## 2. Thu ngân (Cashier)

**Mỗi giao dịch**
1. Thu tiền đúng hình thức (tiền mặt / thẻ / chuyển khoản / VietQR). VietQR tự khớp khi ngân hàng báo.
2. Huỷ dòng, giảm giá, hoàn tiền: luôn ghi lý do (từ 10 ký tự). Mọi thao tác được ghi nhật ký.
3. Thẻ quốc tế: ghi đúng loại thẻ (Visa / Master / JCB / Amex) để đối soát phí ngân hàng.

**Cuối ca**
1. Đóng ca (`/fnb` hoặc Lễ tân > Ca thu ngân): đếm tiền mặt, nhập số thực tế, giải trình chênh lệch.
2. Ca đã đóng không sửa được. Sai thì báo kế toán lập bút toán điều chỉnh.

**Không bao giờ**
- Ghi số thẻ đầy đủ ra giấy hoặc vào ô ghi chú (hệ thống tự che, nhưng giấy thì không).
- Thu tiền vào tài khoản cá nhân.

---

## 3. Buồng phòng (Housekeeping)

**Đầu ca**
1. Mở **Buồng phòng** (`/hk`) trên điện thoại: danh sách phòng được giao.
2. Phòng khách đi trước, phòng khách đến hôm nay ưu tiên.

**Trong ca**
1. Dọn xong bấm **Sạch**. Giám sát kiểm thì bấm **Đã kiểm**.
2. Bấm nhầm trạng thái: bấm hoàn tác trong 10 phút.
3. Phòng hỏng (điện, nước, máy lạnh): báo kỹ thuật, đặt **OOO / OOS** kèm lý do và ngày dự kiến xong.
4. Kiểm minibar khi khách trả phòng, ghi số lượng đã dùng.
5. Đồ thất lạc: ghi ngay vào **Đồ thất lạc**, chụp ảnh, cất tủ khoá.

**Đồ vải**
- Giao xưởng giặt / nhận về: **Giao nhận đồ vải** (`/hk/linen`). Thiếu, hỏng ghi rõ trên phiếu nhận.

---

## 4. Kỹ thuật (Engineering)

1. Nhận việc từ phiếu sự cố / yêu cầu bảo trì; cập nhật trạng thái khi bắt đầu và khi xong.
2. Phòng đặt OOO / OOS: chỉ mở lại khi đã sửa xong và buồng phòng đã dọn.
3. Ghi chỉ số điện, nước, dầu hằng ngày ở **Chi phí cơ sở** (`/property-costs`). Tiêu thụ trên mỗi phòng có khách vượt ngưỡng sẽ có cảnh báo.
4. Giấy phép PCCC, kiểm định thang máy, hợp đồng bảo trì: xem hạn ở **Giấy phép** (`/licenses`), hệ thống báo trước 60 / 30 / 7 ngày.
5. Tài sản chuyển phòng / chuyển cơ sở: báo kế toán tài sản ghi **điều chuyển**, không tự mang đi.

---

## 5. Xưởng giặt / xưởng nước (Laundry / Water plant)

**Mỗi mẻ** (`/production`)
1. Chọn xưởng, sản phẩm, nhập **thành phẩm** và **phế phẩm** (bình lỗi, đồ giặt lại / hỏng).
2. Nguyên liệu lấy từ kho (phôi PET, nắp, nhãn, hoá chất): chọn mặt hàng và kho, hệ thống tự lập phiếu xuất kho.
3. Mẻ dưới mục tiêu (nước 98%, giặt 97%) hiện màu đỏ và được báo cho quản lý: ghi chú nguyên nhân.

**Vỏ bình 20L**
1. Giao bình đầy: chọn nơi nhận, **Giao bình**, nhập số lượng và số phiếu.
2. Nhận vỏ rỗng: **Nhận vỏ**. Không nhận nhiều hơn số vỏ nơi đó đang giữ.
3. Vỏ mất / vỡ: **Mất / vỡ vỏ** có lý do; ký quỹ của vỏ đó giữ lại, không hoàn.
4. Cuối tháng đối chiếu cột **Đang giữ** với nơi nhận, ký biên bản.

---

## 6. Kế toán (Accounting)

**Hằng ngày**
1. Kiểm tra Night Audit đã chạy và **Ngoại lệ kiểm soát** (`/audit-exceptions`): giá 0, nợ sau trả phòng, giảm trừ chia nhỏ. Giải trình hoặc chuyển người phụ trách.
2. Đối soát sao kê ngân hàng (`/accounting/bank-recon`): nhập sao kê, xử lý khoản treo.
3. Duyệt chênh lệch đơn mua / nhập kho / hoá đơn trước khi thanh toán nhà cung cấp.

**Cuối tháng**
1. Đối soát thẻ (phí ngân hàng), thuế nhà thầu OTA nước ngoài, ký quỹ vỏ bình (ghi sổ theo chứng từ).
2. Chạy khấu hao, phân bổ; quyết toán chủ sở hữu (nếu có).
3. Khoá kỳ. Kỳ có giao dịch ngân hàng chưa khớp không khoá được.

**Hai người kiểm soát**
- Đảo bút toán: người lập không tự đảo.
- Duyệt lương: người tính / sửa lương không tự duyệt.

---

## Ký duyệt

| Bộ phận | Trưởng bộ phận | Ngày |
|---|---|---|
| Lễ tân | | |
| Thu ngân | | |
| Buồng phòng | | |
| Kỹ thuật | | |
| Xưởng giặt / nước | | |
| Kế toán | | |
