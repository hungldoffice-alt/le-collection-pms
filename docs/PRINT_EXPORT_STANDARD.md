# Chuẩn bản in và file tải về

## Bản in (web)
- Khung chung `apps/web/components/pms/print-document.tsx`:
  - `PrintDocument`: tiêu đề công ty (logo cơ sở, tên công ty, MST, địa chỉ, điện thoại) + tên cơ sở, tên chứng từ IN HOA (song ngữ khi gửi khách),
    số chứng từ, ngày dd/mm/yyyy, nội dung, ô ký "(Ký, ghi rõ họ tên)", chân "In lúc dd/mm/yyyy HH:mm".
  - `PrintLetterhead`, `SignatureBlock`, `loadPrintHeader(propertyId)` cho trang có bố cục riêng.
  - Nút In chung: `components/pms/print-button.tsx`.
- Số trang "Trang x/y" do trình duyệt in (`@page @bottom-right` trong `app/globals.css`), khổ A4, lề 12 mm.
- Dữ liệu tiêu đề: `GET /api/print-header?propertyId=` (mọi nhân viên, kiểm toán độc lập; không trả tài khoản ngân hàng).
- Đã áp dụng: folio tạm tính, phiếu ăn sáng (biểu tượng), BEO, mọi báo cáo ở /reports, sao kê công nợ, hoá đơn tra cứu (logo cơ sở).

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
