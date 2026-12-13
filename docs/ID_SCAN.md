# Quét CCCD / hộ chiếu

Đọc giấy tờ ngay trên trình duyệt của máy lễ tân hoặc điện thoại. Ảnh không lưu, không gửi đi. Mã nguồn: `packages/shared/src/id-scan.ts` (phân tích, kiểm tra số), `apps/web/lib/id-scan-engine.ts` (đọc QR, OCR), `apps/web/components/pms/id-scan-capture.tsx` (camera, ảnh chụp), `apps/web/components/pms/id-scan.tsx` (hộp thoại).

## Giấy tờ đọc được

| Giấy tờ | Đọc gì | Kết quả |
|---|---|---|
| CCCD gắn chip, thẻ căn cước (mặt trước) | Mã QR | Số CCCD, số CMND cũ, họ tên có dấu, ngày sinh, giới tính, địa chỉ, ngày cấp |
| CCCD gắn chip (mặt sau) | 3 dòng chữ máy đọc (MRZ, TD1) | Số CCCD 12 số, ngày sinh, giới tính, hạn thẻ. Họ tên không dấu: hộp thoại cảnh báo sửa lại |
| Hộ chiếu | 2 dòng chữ cuối trang thông tin (MRZ, TD3) | Số hộ chiếu, họ tên, quốc tịch, ngày sinh, giới tính, hạn |

Số giấy tờ, ngày sinh, hạn được đối chiếu chữ số kiểm tra ICAO 9303. Một ký tự đọc nhầm (O/0, I/1, S/5, B/8…) được sửa khi chỉ có đúng một cách sửa khớp chữ số kiểm tra. `L` và `1` cùng giá trị kiểm tra nên không tự sửa.

## Bộ đọc

- QR: `zxing-wasm` (thử xoay, thu nhỏ, khử nhiễu), sau đó `BarcodeDetector` của trình duyệt, cuối cùng `jsQR` khi không tải được zxing.
- MRZ: `tesseract.js` (LSTM, dữ liệu `eng` best_int), chỉ nhận chữ in hoa, số và `<`. Trước khi đọc: cắt dải MRZ, ước lượng độ nghiêng (tối đa 8°) và xoay thẳng, nhị phân hoá Sauvola.
- Tệp chạy (16 MB) tự chép vào `apps/web/public/scan/` khi `dev` / `build` (`scripts/copy-scan-assets.mjs`), không commit. Middleware bỏ qua `/scan/` để trang nhận phòng trước của khách tải được.

## Camera trực tiếp

- Khung ngắm theo tỉ lệ thẻ (85,6 × 54 mm) hoặc trang hộ chiếu (125 × 88 mm), có dải MRZ. Chỉ phần trong khung được đọc.
- Mỗi 200 ms đọc QR; OCR MRZ chạy nền, mỗi lần một ảnh. Nhận ngay khi chữ số kiểm tra đúng; sau 8 lần đọc thì lấy kết quả tốt nhất.
- Có nút đèn và phóng to khi camera hỗ trợ.
- Trình duyệt chỉ cho mở camera trên `https` hoặc `localhost`. Mở bằng `http://192.168.x.x` thì hộp thoại báo và hiện nút **Chụp giấy tờ** (mở camera của điện thoại qua ô chọn ảnh, chạy được trên http).

## Ảnh chụp

Nút **Chụp giấy tờ** (camera sau) và **Chọn ảnh có sẵn**. Ảnh được xoay theo EXIF; thử QR trên cả ảnh và 4 vùng, rồi MRZ ở các hướng 0°/180° (ảnh ngang) hoặc 0°/90°/270° (ảnh dọc).

## Kiểm thử

`packages/shared/src/id-scan.test.ts` dùng dữ liệu tổng hợp (mẫu ICAO, số CCCD giả). Không dùng giấy tờ thật để thử.
