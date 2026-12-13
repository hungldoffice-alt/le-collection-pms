# Chuẩn bản in và file tải về

## Bản in (web)
- Khung chung `apps/web/components/pms/print-document.tsx`:
  - `PrintDocument`: tiêu đề công ty (logo đứng của cơ sở, bản trong suốt, cao 18 mm khi in; tên công ty, MST, địa chỉ, điện thoại) + tên cơ sở, tên chứng từ IN HOA (song ngữ khi gửi khách),
    số chứng từ, ngày dd/mm/yyyy, nội dung, ô ký "(Ký, ghi rõ họ tên)", chân "In lúc dd/mm/yyyy HH:mm".
  - `PrintLetterhead`, `SignatureBlock`, `loadPrintHeader(propertyId)` cho trang có bố cục riêng.
  - Nút In chung: `components/pms/print-button.tsx`.
- Số trang "Trang x/y" do trình duyệt in (`@page @bottom-right` trong `app/globals.css`), khổ A4, lề 12 mm.
- Dữ liệu tiêu đề: `GET /api/print-header?propertyId=` (mọi nhân viên, kiểm toán độc lập; không trả tài khoản ngân hàng).
- Đã áp dụng: folio tạm tính, phiếu ăn sáng (biểu tượng), BEO, mọi báo cáo ở /reports, sao kê công nợ, hoá đơn tra cứu (logo cơ sở).

### Vừa trang A4 (rà soát 14/12/2026)
- Khi in, `@media print` trong `globals.css`: cỡ chữ gốc 14px; `body`, `.min-h-dvh`, `.min-h-screen` bỏ chiều cao tối thiểu (100dvh khi in
  bằng đúng một trang, cộng thêm bất kỳ khoảng nào là sinh trang 2 trắng); tắt hiệu ứng hiện trang.
- Tiêu đề `print:!mt-0`: hàng nút ẩn khi in vẫn là phần tử anh em, `space-y` đẩy tiêu đề xuống thêm một khoảng.
- Nhiều chứng từ trên một trang web (phiếu cọc, folio từng folio): `print:break-after-page print:last:break-after-auto`, không ép ngắt sau tờ cuối.
- Cụm cuối `.lc-print-tail` (ghi chú, ô ký, chân trang): không tách, không đứng một mình ở trang sau (`break-before: avoid`). Ghi chú cuối
  chứng từ truyền qua prop `note` để đi cùng ô ký; bảng tổng đặt `lc-print-keep`.
- Bảng dòng tiền khi in: `print:py-[3px]` + `print:leading-tight`.
- Kiểm thử: `e2e/tests/print-pages.spec.ts` in PDF bằng Chromium và đếm trang (phiếu đăng ký vi/en/song ngữ, folio tạm tính, phiếu cọc,
  folio, phiếu ăn sáng, phiếu QR: mỗi bản 1 trang với tên khách dài, 12 khoản dịch vụ).

### Cửa sổ xem trước bản in (14/12/2026)
- `components/pms/print-preview.tsx`: `PrintPreviewDialog` (điều khiển bằng state, dùng trong component client) và `PrintPreviewButton`
  (dùng được trong trang máy chủ). Không mở tab mới: trang in nạp trong khung cùng nguồn `?embed=1`; middleware gắn `x-lc-embed`, layout bỏ
  thanh trên, menu, "Có gì mới", khoá màn hình; `body.lc-embed [data-print="hide"]` ẩn hàng nút của chính bản in (nút In, ngôn ngữ ở đầu cửa sổ).
- `PrintDoc`: `title`, `href` (trang in sẵn có, vẫn mở riêng được), `langs` (nút vi / en / song ngữ đổi `?lang`), `folios` + `folioId` (chọn `?f`).
- Nút In gọi `print()` của khung, nên `beforeprint` của trang in (nhật ký in folio, dấu "Bản in lại") chạy như in ở trang riêng.
- Bản in mới: thêm trang in như cũ, nơi gọi dùng `PrintPreviewButton`, không dùng `<a target="_blank">` hay `<Link>` sang trang in.

### Folio giao khách `/reservations/[id]/folio?f=<folioId>&lang=vi|en|both`
- Mỗi folio một trang (không có `f` thì in mọi folio của đặt phòng). Khách đã trả phòng / folio đã đóng: bản chốt; khách đang ở: bảng kê đến
  ngày kinh doanh, không cộng đêm còn lại. Folio tạm tính (`/proforma`) chỉ hiện trong menu khi khách chưa trả phòng.
- Nội dung: khách (khách ở ghép có folio riêng thì tên khách đó), đơn vị nhận công nợ (khoản CITY_LEDGER còn hiệu lực gần nhất: tên, MST, địa chỉ),
  các khoản phát sinh và thanh toán theo ngày, tổng hợp thuế phí theo thuế suất GTGT, tổng, số dư, số + mã tra cứu hoá đơn điện tử đã xuất, ký khách + thu ngân.
- Dòng đã huỷ / chuyển hết bỏ cả hai vế (`lib/folio-print.ts printableRows`), áp dụng cả folio tạm tính.
- Nhật ký in: `POST /folios/:id/prints` (sự kiện `beforeprint`, ghi audit `folio.print` với `final`, `lang`), `GET /folios/:id/prints` (số lần in bản chốt).
  Bản chốt đã in trước đó hiện dấu "Bản in lại · lần in thứ n". Cùng quyền với xem folio.

## File tải về (API)
- Excel chuẩn `apps/api/src/common/xlsx.ts` `tableToXlsx(table, meta)`: dòng công ty + MST, cơ sở, TÊN BÁO CÁO, mô tả kỳ,
  "Xuất lúc … · người xuất", hàng tiêu đề cột nền xanh cố định + bộ lọc, ngày là ngày thật định dạng dd/mm/yyyy, tiền #,##0,
  dòng tổng in đậm, in ngang/dọc vừa khổ A4, lặp tiêu đề cột mỗi trang, chân trang "Trang &P/&N".
- `ExportService.send(res, user, format, spec)` (`common/export.service.ts`): `format=xlsx` → Excel chuẩn, còn lại → CSV (giữ tên file cũ).
  Mọi lần tải ghi nhật ký `export.download`.
- Tên file Excel: `MODULE_COSO_yyyymmdd.xlsx` (`exportFilename`), vd `SO_CAI_111_LE_GARDEN_20261231.xlsx`, toàn chuỗi = `TOAN_CHUOI`.
- Giữ CSV (định dạng nhập phần mềm khác): bút toán Night Audit cho MISA, khai báo lưu trú, file chuyển khoản lương;
  các sổ kế toán, B01/B02, tờ khai 01/GTGT, bảng kê hoá đơn, hoa hồng, chia SC có cả Excel và CSV.
- Web: nút chung `components/pms/export-buttons.tsx` ("Tải Excel" + nút CSV ghi rõ mục đích).
