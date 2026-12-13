# Spa: xoay tua kỹ thuật viên, kỹ năng, liệu trình đôi, tip (Phase 125)

## Kỹ năng theo dịch vụ

- Mỗi kỹ thuật viên có danh sách dịch vụ được làm (`spa_therapist_skills`). **Danh sách rỗng = làm được mọi dịch vụ** (giữ nguyên cách làm cũ khi chưa khai).
- Sửa ở **Spa → Kỹ thuật viên, hoa hồng → Kỹ năng** (quản lý, `SPA.CONFIG`). Ghi nhật ký `spa.therapist.skills` (trước / sau).
- Khi đặt lịch, máy chỉ xếp người đủ kỹ năng. Chọn tay người chưa có kỹ năng: `409 SPA_THERAPIST_UNQUALIFIED`. Trigger `spa_appt_skill_guard` chặn thêm lần nữa ở cơ sở dữ liệu.

## Xoay tua

- Bảng tua trong ngày: `GET properties/:pid/spa/rotation?date=` (màn **Spa → Xoay tua kỹ thuật viên**).
- Thứ tự nhận khách kế tiếp (đặt lịch "Tự xếp"): **ít tua thường nhất** → bằng tua thì **ít phút hơn** → bằng nữa thì **tua gần nhất sớm hơn** (chưa nhận tua lên trước) → theo tên.
- Lịch **khách yêu cầu đích danh** (`requested`) không tính vào tua: kỹ thuật viên được khách chọn không mất lượt.
- Ai trong ca: lịch phân ca (roster loại SHIFT) của nhân viên gắn với kỹ thuật viên (`spa_therapists.user_id` → nhân viên). Ngày chưa có lịch phân ca nào thì mọi kỹ thuật viên đang làm đều tính là trong ca (màn hình ghi rõ). Kỹ thuật viên chưa gắn nhân viên luôn tính là trong ca.
- Tự xếp chỉ chọn người trong ca; chọn tay một người cụ thể thì không kiểm ca (quản lý điều phối).
- Độ lệch tua = nhiều nhất − ít nhất số tua thường của người trong ca.

## Liệu trình đôi và phòng VIP

- Dịch vụ có `pax` (1 hoặc 2) và `vipOnly`. Phòng trị liệu có `capacity` (số giường, 1–4) và `isVip`.
- Migration đặt sẵn `capacity = 2` cho các phòng tên bắt đầu "Phòng đôi". Dịch vụ nào là liệu trình đôi / VIP, phòng nào là VIP: quản lý khai (chưa đặt sẵn).
- Đặt liệu trình đôi tạo **2 lịch cùng `pair_id`**, cùng giờ, cùng phòng (phòng có `capacity ≥ 2`), 2 kỹ thuật viên khác nhau. Mỗi lịch một giá dịch vụ (giá là giá mỗi khách). Khách thứ hai không bắt buộc tên ("(khách 2)").
- Ràng buộc chống trùng phòng (`spa_appt_no_overlap_resource`) cho phép đúng hai lịch cùng `pair_id` dùng chung phòng; lịch khác vẫn bị chặn.
- Xếp phòng: đủ giường cho số khách, VIP nếu dịch vụ yêu cầu; dịch vụ thường dùng phòng nhỏ nhất, không VIP trước.

## Tip

- Ghi khi hoàn tất (`POST spa-appointments/:id/complete` thêm `tipAmount`, `tipMethod`) hoặc sau đó (`POST spa-appointments/:id/tip`, quyền `SPA.BOOK`).
- Hình thức: tiền mặt khách đưa trực tiếp, quẹt thẻ tại quầy spa, chuyển khoản / QR. Tối đa 20.000.000 đ một lịch.
- Đã ghi rồi thì chỉ quản lý sửa (nhật ký `spa.tip`, đánh dấu nhạy cảm).
- **Tip không vào folio, không phải doanh thu spa, không ghi sổ cái.** Tip qua thẻ / chuyển khoản là tiền công ty giữ hộ: kế toán chọn tài khoản (ví dụ 3388) khi chi trả cho kỹ thuật viên.

## Bảng kê hoa hồng và tip

- `GET properties/:pid/spa/therapist-statement?from&to&therapistId` và `/export` (Excel / CSV, module `BANG_KE_HOA_HONG_TIP_SPA`). Quyền quản lý / kế toán có `SPA.COMMISSION`.
- Màn **Spa → Bảng kê hoa hồng, tip** (in có ô ký: người lập, kế toán, quản lý spa).
- Từng lịch đã hoàn tất: ngày, giờ, dịch vụ, đôi, khách yêu cầu, giá khách trả, tỷ lệ và tiền hoa hồng, tip, hình thức. **Không có tên khách.**
- Lịch thu tại spa chưa thu đủ tiền: chưa có hoa hồng, ghi "chờ thu" (tip vẫn hiện). Phải trả = hoa hồng đã ghi nhận + tip.
