# Chặn giá mua bất thường (Phase 135)

Mặc định **bật** (`PRICE_GUARD`, đặt `off` để tắt).

## So giá

Mỗi dòng **đơn mua**, **nhận hàng theo đơn** và **phiếu nhập trực tiếp có nhà cung cấp** được so với:

- **giá trần** theo hợp đồng / bảng giá còn hiệu lực của nhà cung cấp và mặt hàng (`supplier_price_ceilings`; nhiều dòng thì lấy thấp nhất);
- **giá bình quân gia quyền** các lần nhập đã ghi sổ trong `PRICE_AVG_WINDOW_DAYS` ngày (mặc định 90) tại cơ sở; cơ sở chưa nhập lần nào thì lấy cả chuỗi.

Vượt trần, hoặc cao hơn bình quân **quá** `PRICE_SPIKE_PCT` (mặc định 8%) → dòng **giữ giá** (`price_variance_holds`). Chưa có trần và chưa có lần nhập nào thì không giữ.

## Các bước

- **Lập đơn mua**: vẫn lập được (để gửi xin duyệt); dòng bất thường sinh dòng giữ giá bước "Đơn mua".
- **Nhận hàng theo đơn**: còn dòng giữ giá chờ duyệt / bị từ chối mà chưa có lần duyệt nào che được giá → `409 PRICE_VARIANCE_HOLD`. Nhận với giá cao hơn giá đơn mà bất thường → dòng giữ giá bước "Nhận hàng" và chặn; gửi lại cùng giá không sinh thêm dòng.
- **Phiếu nhập trực tiếp** có nhà cung cấp: bất thường mà chưa có lần duyệt còn dùng được (đã duyệt, giá ≥ giá nhập, chưa dùng cho phiếu nào) → sinh dòng giữ giá và chặn. Mỗi lần duyệt chỉ dùng cho một phiếu.
- Lần duyệt "che" được giá khi đã duyệt và giá nhập không cao hơn giá đã duyệt.

## Duyệt

- Quyền `PC.PRICE.OVERRIDE`: quản trị hệ thống, chức danh kế toán trưởng (FC, KTT). Kế toán viên, quản lý cơ sở không duyệt. Duyệt / từ chối phải ghi lý do từ 10 ký tự, ghi nhật ký nhạy cảm.
- Chức danh đã tạo trước bản cập nhật **không tự có quyền mới**: quản trị vào Chức danh, phân quyền, tích `PC.PRICE.OVERRIDE` cho kế toán trưởng.
- Giá trần: quyền `PC.PRICE.CEILING` ở cấp toàn chuỗi (kế toán, quản lý toàn chuỗi, quản trị). Không sửa giá trần (trigger `supplier_price_ceilings_guard`): ngừng dòng cũ rồi thêm dòng mới.
- Dòng giữ giá đã quyết không sửa, không xoá (trigger `price_variance_holds_guard`, lỗi `PRICE_HOLD_IMMUTABLE`).

## Màn hình, API

- **Back office → Chặn giá mua bất thường** (`/inventory/price-guard`): dòng chờ duyệt, thử giá trước khi lập đơn, giá trần. Chi tiết đơn mua trả thêm `priceHolds`.
- API: `GET properties/:pid/price-holds?status`, `POST price-holds/:id/decide {decision, note}`, `GET|POST price-ceilings`, `POST price-ceilings/:id/void`, `GET price-check?propertyId&supplierId&itemId&unitPrice`.
