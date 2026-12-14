# 03. Phân quyền

## Cách kiểm

1. Đọc chốt chặn chung `apps/api/src/auth/auth.guard.ts`: đăng nhập → vai trò theo cơ sở của dữ liệu (`@Allow` + phạm vi) → quyền chi tiết (`@Perm`) → chứng chỉ SOP → mạng nội bộ cơ sở → duyệt thao tác của trợ lý AI.
2. Quét tự động mọi route: route dùng phạm vi `'any'` (không gắn cơ sở) nhưng nhận `:id` trong URL mà không truyền người dùng xuống service để tự kiểm cơ sở. **324 route** loại này, chỉ **2 route** không truyền người dùng: `GET users/:id/access` (cần SYS.USER, toàn chuỗi) và `GET guests/:id/loyalty` (ví điểm toàn chuỗi). Cả hai đúng thiết kế một pháp nhân, không phải lỗ hổng.
3. Kiểm thử tích hợp `access`, `viewer`, `guest-pii`, `auth`, `hardening-*` (xem 01-kiem-thu.md) đều ĐẠT.
4. Mở thử 159 trang với 3 tài khoản: admin, lễ tân Le Boutique, buồng phòng Le Boutique.

## Phát hiện

| Mức | Mã | Vấn đề | Trạng thái |
|---|---|---|---|
| Cao | P1 | Tự cấp quyền qua SYS.USER (xem S3 ở 02-bao-mat.md). | **Đã sửa trong PR.** |
| Trung bình | P2 | Nhân viên gõ thẳng địa chỉ một màn hình không được cấp quyền thì trang trắng "Application error" (HTTP 500), không biết vì sao. Lễ tân gặp ở 5 trang (`/accounting/bank-recon`, `/accounting/match`, `/admin/company`, `/hk/linen`, `/sales/econtracts`); buồng phòng gặp ở 11 trang (thêm `/breakfast`, `/breakfast/forecast`, `/fnb`, `/gift-vouchers`, `/kitchen`, `/rates`, `/revenue`). API vẫn chặn đúng (403), không lộ dữ liệu. | **Đã sửa trong PR**: thêm trang lỗi chung "Không mở được trang này" kèm nút "Về màn hình chính" và mã lỗi để CNTT tra (ảnh `trang-loi-thieu-quyen.png`). |
| Thấp | P3 | Phạm vi `guest` lấy cơ sở theo lần đặt phòng gần nhất của khách: lễ tân cơ sở A sửa được hồ sơ khách từng ở A dù khách đang ở B. | Chấp nhận được (hồ sơ khách dùng chung toàn chuỗi). Ghi nhận. |
| Thấp | P4 | Người giữ SYS.USER đặt lại mật khẩu mọi tài khoản không phải quản trị. | Đúng thiết kế, xem S8. |

## Kiểm soát hai người (đã có, kiểm lại vẫn đúng)

- Đảo bút toán: người lập không tự đảo (kể cả ADMIN).
- Duyệt lương: người tính / sửa thưởng không tự duyệt.
- Huỷ folio, hoàn tiền, đổi giá: một người làm, có xác nhận và nhật ký (quyết định của anh ngày 12/12).

## Việc anh nên làm

- Trước go-live: mỗi nhân viên đăng nhập, mở "Quyền của tôi", xác nhận đúng việc mình làm (đã có trong GO_LIVE_CHECKLIST).
- Hằng tuần: Quản trị → Nhật ký, lọc `user.update`, `user.positions`, `position.update`.
