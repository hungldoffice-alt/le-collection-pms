# Đo tốc độ thực tế và thử 10 thao tác chính (PR chuyển động 21/12/2026)

Mục đích: số đo trong CI và trên máy phát triển chạy mạng nội bộ, không phản ánh lễ tân dùng điện thoại 4G hay máy quầy cũ.
Tài liệu này để **người thật** đo lại trên máy HUNGLD sau khi cập nhật, và để ba bộ phận thử 10 thao tác hay dùng nhất.

## A. Chuẩn cần đạt (Core Web Vitals, mức "Tốt" của Google)

| Chỉ số | Ý nghĩa | Đạt | Cần sửa |
|---|---|---|---|
| LCP | Thời gian hiện phần lớn nhất (ảnh hero, tiêu đề) | ≤ 2,5 s | > 4 s |
| INP | Độ trễ từ lúc bấm tới lúc màn hình phản hồi | ≤ 200 ms | > 500 ms |
| CLS | Mức xô lệch bố cục khi tải | ≤ 0,1 | > 0,25 |

Kết quả máy phát triển (21/12, mạng nội bộ, không giả lập 4G): website trang chủ LCP 0,2–0,6 s, CLS ≤ 0,006 (xô lệch nhỏ do phông Montserrat tải sau, có từ trước); app khách CLS 0.

## B. Cách đo trên HUNGLD qua 4G (mỗi lần cập nhật lớn)

Chuẩn bị
- [ ] Máy HUNGLD đã cập nhật bản mới (`docker compose ... up -d --build` xong, :80, :8081 trả 200).
- [ ] Một điện thoại Android dùng 4G thật (tắt Wi-Fi) hoặc máy tính dùng Chrome giả lập: DevTools → Network → "Fast 4G", CPU → "4× slowdown".
- [ ] Mở Chrome ẩn danh (không tiện ích), xoá bộ nhớ đệm trước lượt đo đầu.

Đo (Chrome máy tính)
- [ ] DevTools → tab **Lighthouse** → Mode "Navigation", Device "Mobile", chọn "Performance" → Analyze. Ghi LCP, CLS, TBT.
- [ ] DevTools → tab **Performance** → bật "Web Vitals" → Record, thao tác như người dùng 30 giây (bấm, mở hộp thoại, đổi tab) → Stop. Ghi INP lớn nhất và thao tác gây ra.
- [ ] Đo 3 lần mỗi trang, lấy số giữa.

Đo (điện thoại thật)
- [ ] Mở `chrome://inspect` trên máy tính, cắm cáp điện thoại, đo như trên (Remote devices).
- [ ] Nếu không có cáp: ghi màn hình điện thoại, đếm thời gian từ lúc bấm tới lúc thấy kết quả.

Trang cần đo

| # | Trang | LCP | INP | CLS | Ghi chú |
|---|---|---|---|---|---|
| 1 | Website `http://<IP>:8081/vi` | | | | |
| 2 | Website `/vi/villa-jardin` | | | | |
| 3 | App khách `/app/vi` | | | | |
| 4 | Đặt phòng `/book` | | | | |
| 5 | PMS đăng nhập `/login` | | | | |
| 6 | PMS Quầy lễ tân `/front-desk` | | | | |
| 7 | PMS Lịch phòng `/tape-chart` | | | | |
| 8 | PMS Buồng phòng trên điện thoại `/hk` | | | | |
| 9 | PMS Sổ kế toán `/accounting` | | | | |
| 10 | Trang khách QR phòng `/stay/<mã>` | | | | |

Kiểm tra thêm
- [ ] Bật "Giảm chuyển động" (Windows: Cài đặt → Trợ năng → Hiệu ứng hình ảnh → tắt Hiệu ứng hoạt ảnh; Android: Hỗ trợ tiếp cận → Xoá hoạt ảnh): không còn trượt, mờ dần; nội dung hiện ngay.
- [ ] In thử folio và phiếu đăng ký: bản in không có phần tử mờ hay lệch.
- [ ] Website cuộn xuống: thanh đầu trang chuyển sang kính mờ, chữ vẫn đọc rõ trên ảnh sáng.

## C. Kịch bản thử 10 thao tác chính

Mỗi người làm thật trên bản demo (`:8080`, tài khoản tập) hoặc giờ vắng khách trên bản thật. Ghi: thời gian (giây), số lần bấm nhầm, chỗ phải hỏi, cảm nhận chuyển động (nhanh / vừa / chậm / gây khó chịu).

### Lễ tân (FO)

| # | Thao tác | Bắt đầu từ | Xong khi | Giây | Bấm nhầm | Ghi chú |
|---|---|---|---|---|---|---|
| 1 | Tìm đặt phòng theo tên khách | Thanh tìm (Ctrl K) | Mở đúng đặt phòng | | | |
| 2 | Nhận phòng khách đã đặt (phòng sạch) | Quầy lễ tân | Phòng chuyển "Có khách" | | | |
| 3 | Tạo đặt phòng mới khách lẻ 2 đêm | Nút "+ Mới" | Có mã đặt phòng | | | |
| 4 | Kéo thả đổi phòng trên lịch phòng | Lịch phòng | Thanh nằm ở phòng mới | | | |
| 5 | Thu tiền và in folio, trả phòng | Đặt phòng đang ở | Folio đóng, bản in 1 trang | | | |

### Buồng phòng (HK, điện thoại)

| # | Thao tác | Bắt đầu từ | Xong khi | Giây | Bấm nhầm | Ghi chú |
|---|---|---|---|---|---|---|
| 6 | Đổi phòng bẩn → sạch | Màn hình buồng phòng | Phòng hiện "Sạch" | | | |
| 7 | Ghi minibar khách đang ở | Menu → Ghi minibar | Khoản hiện trên folio | | | |
| 8 | Báo hỏng hóc kèm ảnh | Phòng đang dọn | Phiếu bảo trì có ảnh | | | |

### Kế toán (AC)

| # | Thao tác | Bắt đầu từ | Xong khi | Giây | Bấm nhầm | Ghi chú |
|---|---|---|---|---|---|---|
| 9 | Lập phiếu chi tiền mặt 2 dòng | Sổ kế toán | Chứng từ ghi sổ, Lệch 0 | | | |
| 10 | Tìm nhanh trang "Đối soát ngân hàng" bằng ô tìm trong menu | Bất kỳ trang | Trang mở đúng | | | |

Sau buổi thử
- [ ] Gom phiếu, ghi 3 thao tác chậm nhất và 3 chỗ bấm nhầm nhiều nhất.
- [ ] Ai thấy chuyển động gây khó chịu: bật "Giảm chuyển động" trên máy đó, ghi lại để chỉnh token.
- [ ] Gửi kết quả cho người phụ trách PMS để lên PR sửa.
