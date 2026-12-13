# Mời khách cũ quay lại đặt trực tiếp (Phase 168)

Trang **Kinh doanh → Mời khách cũ quay lại** (`/winback`), quyền `SM.WINBACK` (mặc định kinh doanh, quản lý; lễ tân chỉ xem).

## Bật chương trình

Mỗi cơ sở chọn: **Bật / tắt**, **khuyến mãi áp dụng** (chọn từ chương trình khuyến mãi sẵn có) và **số ngày hiệu lực** của mã (30–365, mặc định 60).

## Phát mã

Máy chạy mỗi `WINBACK_INTERVAL_MS` (mặc định 6 giờ), hoặc bấm **Phát mã ngay**. Khách nhận mã khi:

- lần trả phòng gần nhất cách đây **90** hoặc **180** ngày (lỡ mốc vẫn gửi bù trong 7 ngày);
- chưa quay lại, không có đặt phòng sắp tới;
- đã đồng ý nhận tin và **không** nhắn ngừng nhận tin;
- chưa có mã cùng mốc.

Mỗi khách một mã cá nhân `WB` + 6 ký tự (bỏ 0, O, 1, I). Tin `WINBACK_90` / `WINBACK_180` đi qua hộp thư đi sẵn có (ZNS, WhatsApp, email).

## Dùng mã

- Chỉ dùng cho **kênh trực tiếp** (trực tiếp, web, khách vãng lai): đặt qua OTA báo `WINBACK_DIRECT_ONLY`.
- Chỉ chính khách được mời dùng (`WINBACK_GUEST_MISMATCH`), đúng cơ sở (`WINBACK_NOT_HERE`), còn hạn (`WINBACK_EXPIRED`), một lần (`WINBACK_USED`).
- Đặt phòng dùng mã bị huỷ hoặc không đến: quản lý bấm **Mở lại mã** để khách dùng lại.

## Báo cáo

Theo khoảng ngày: số mã đã gửi, đã đổi, tỉ lệ đổi; doanh thu phòng từ khách quay lại; **hoa hồng OTA tránh được** (doanh thu × `WINBACK_OTA_COMMISSION_BP`, mặc định 1800 = 18%); tỉ lệ khách cũ quay lại đặt trực tiếp so với qua OTA.

## Dữ liệu cá nhân

Ẩn danh khách huỷ mã chưa dùng của khách.
