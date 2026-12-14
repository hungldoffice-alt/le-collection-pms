# Kiểm toán và kiểm thử toàn bộ PMS (14/12/2026)

Trước khi làm mới cơ sở dữ liệu (xoá dữ liệu thử, bắt đầu dữ liệu thật). Mã kiểm: `main` 02a8205.

## Kết luận

**Mã nguồn đủ tốt để làm mới CSDL và chuẩn bị go-live.** Toàn bộ kiểm thử ĐẠT (507 test tích hợp API, 410 unit, 9 E2E, 159 trang). Sổ cái cân, trigger khoá sổ đủ. Tìm thấy 1 lỗi phân quyền mức cao và 1 nhóm lỗ hổng thư viện mức nghiêm trọng: **đã sửa / giảm thiểu trong [PR #166](https://github.com/hungldoffice-alt/le-collection-pms/pull/166)**, cần gộp và cập nhật máy trước khi dùng thật.

**Chưa go-live được** vì cấu hình máy HUNGLD còn thiếu tài khoản nhận VietQR, webhook ngân hàng và hoá đơn điện tử VNPT (xem 05).

## Danh sách phát hiện theo mức độ

| Mức | Mã | Phát hiện | Trạng thái |
|---|---|---|---|
| Nghiêm trọng | S1 | Next.js 14.2.35: 2 lỗ hổng RCE ở bộ tối ưu ảnh, mở công khai | Đã giảm thiểu (PR #166: tắt `/_next/image`) |
| Cao | S3/P1 | Người giữ quyền quản lý tài khoản tự cấp thêm quyền tài chính / lương cho mình | Đã sửa (PR #166, có test) |
| Cao | S2 | Next 14 còn 9 lỗ hổng high, dòng 14 không còn bản vá | Đề xuất nâng Next 15.5 (PR riêng) |
| Cao | C1 | Máy HUNGLD chưa có VietQR, SePay, VNPT | Anh cung cấp thông tin tài khoản / hợp đồng VNPT |
| Trung bình | S4 | Không chống nhúng trang (clickjacking) | Đã sửa (PR #166) |
| Trung bình | P2 | Thiếu quyền mở thẳng URL → trang trắng lỗi 500 (16 lượt / 2 vai trò) | Đã sửa (PR #166) |
| Trung bình | S5 | nodemailer 6.x có 4 lỗi high | Nâng khi bật SMTP |
| Trung bình | K1 | Cách hạch toán sổ cọc, chia lợi nhuận BCC chưa được kế toán trưởng duyệt | Kế toán trưởng duyệt |
| Trung bình | K2 | Seed tạo thực đơn F&B mẫu, 4 kỹ thuật viên spa mẫu: sẽ quay lại sau khi làm mới | Thay dữ liệu thật sau khi làm mới |
| Trung bình | C2 | Chưa có bản sao thứ ba ngoài máy (OFFSITE_REMOTE), chưa có kênh cảnh báo (ALERT_WEBHOOK_URL), chưa bắt buộc 2 lớp (MFA_ENFORCE_ROLES) | Cấu hình khi cập nhật máy |
| Trung bình | R1 | Không có công cụ xuất / nhập cấu hình: làm mới CSDL là mất cấu hình đã nhập | Ghi lại trước khi làm mới, hoặc làm công cụ (06) |
| Thấp | S6–S8, P3, K3 | Thư viện phụ, CSP đầy đủ, quyền đặt lại mật khẩu của CNTT, phạm vi hồ sơ khách, món trùng trong seed | Theo dõi |

## Các file

| File | Nội dung |
|---|---|
| [01-kiem-thu.md](01-kiem-thu.md) | Kết quả từng bộ test, E2E, mở trang |
| [02-bao-mat.md](02-bao-mat.md) | Bảo mật, thư viện, việc cần làm trước go-live |
| [03-phan-quyen.md](03-phan-quyen.md) | Phân quyền, quét route, kiểm soát hai người |
| [04-ke-toan-nghiep-vu.md](04-ke-toan-nghiep-vu.md) | Toàn vẹn sổ sách, nghiệp vụ, dữ liệu mẫu |
| [05-cau-hinh-may-hungld.md](05-cau-hinh-may-hungld.md) | Biến môi trường máy HUNGLD (chỉ đọc) |
| [07-checklist-du-lieu-va-golive.md](07-checklist-du-lieu-va-golive.md) | Checklist dữ liệu cần bổ sung và công việc go-live |
| [06-ke-hoach-lam-moi-csdl.md](06-ke-hoach-lam-moi-csdl.md) | Các bước làm mới CSDL an toàn |
| trang-loi-thieu-quyen.png | Ảnh trang thông báo mới khi thiếu quyền |

## Thứ tự đề xuất

1. Gộp PR #166 → nhắn "cập nhật máy".
2. Điền VietQR, SePay, VNPT, OFFSITE_REMOTE, ALERT_WEBHOOK_URL, MFA_ENFORCE_ROLES; sửa SITE_ADDRESS nếu IP đã đổi sang 192.168.80.181.
3. Ghi lại cấu hình (06), sao lưu, rồi cho phép làm mới CSDL.
4. Nâng Next.js 15.5 (PR riêng, sau go-live cũng được nếu PMS chỉ chạy trong mạng nội bộ).

Không có thao tác nào trên CSDL máy HUNGLD trong lần kiểm toán này.
