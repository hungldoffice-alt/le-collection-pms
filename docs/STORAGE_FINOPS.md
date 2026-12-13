# Vòng đời lưu trữ tệp và chi phí hạ tầng mỗi phòng (Phase 144)

Trang **Hệ thống → Chi phí hạ tầng mỗi phòng** (`/admin/finops`), quyền `SYS.FINOPS` (mặc định chỉ quản trị hệ thống; giao thêm qua chức danh).

## Vòng đời tệp

| Loại tệp | Sau | Làm gì |
|---|---|---|
| Ảnh kiểm định thương hiệu (QA), ảnh kiểm tra thiết bị (INSPECTION), JPEG/PNG từ 300 KB | `MEDIA_COMPRESS_AFTER_DAYS` (60 ngày) | thu nhỏ cạnh dài `MEDIA_COMPRESS_MAX_EDGE` (1600px), JPEG chất lượng `MEDIA_COMPRESS_QUALITY` (75); giữ kích thước và SHA-256 gốc; chỉ thay nếu nhỏ hơn 90% bản gốc |
| Biên bản nghiệm thu (CERTIFICATE), ảnh hư hỏng, ảnh mua hàng không hoá đơn, hồ sơ sự cố, chứng từ môi trường | `MEDIA_COLD_AFTER_DAYS` (365 ngày) | chép **nguyên vẹn** sang kho lạnh `MEDIA_COLD_DIR`, đọc lại kiểm SHA-256, ghi tầng COLD rồi mới xoá bản nóng; **không nén** |
| Ảnh phòng, ảnh đại diện, thực đơn spa, bộ nhận diện | — | luôn ở kho nóng |

- Bấm **Chạy ngay**, hoặc bật chạy nền bằng `STORAGE_TIER_INTERVAL_MS` (mặc định 0 = tắt, vì nén là thay tệp không lấy lại bản gốc; đặt 86400000 = mỗi 24 giờ). Mỗi lượt tối đa `STORAGE_TIER_BATCH` (200) tệp mỗi loại mỗi lượt, khoá Redis để không chạy chồng. Mỗi lượt ghi `storage_tier_runs`; mỗi tệp ghi nhật ký `media.compress` / `media.cold`.
- Đọc tệp tự theo tầng: tệp đã chuyển lạnh đọc từ `MEDIA_COLD_DIR` (ảnh thu nhỏ vẫn ở kho nóng). Tệp niêm phong (hồ sơ sự cố, chứng từ môi trường) vẫn khớp mã băm vì không bị nén.
- Chưa đặt `MEDIA_COLD_DIR` thì không chuyển lạnh (lượt chạy ghi chú lại).

### Bật kho lạnh trên máy chủ

Gắn ổ lưu trữ rẻ hoặc bucket (rclone mount) vào máy chủ, thêm volume cho dịch vụ `api` (và `worker` nếu dùng) trong `docker-compose.override.yml`, ví dụ `- /mnt/cold/lcpms-media:/app/media-cold`, rồi đặt `MEDIA_COLD_DIR=/app/media-cold` trong `deploy/.env`. **Kho lạnh cần được sao lưu riêng** (dịch vụ backup hiện chỉ sao thư mục `MEDIA_DIR`).

## Chi phí hạ tầng mỗi phòng

- Nhập hoá đơn hạ tầng theo tháng: lưu trữ tệp, sao lưu, máy chủ, cơ sở dữ liệu, mạng, khác. Không sửa, không xoá; nhập nhầm thì huỷ có lý do (`FINOPS_COST_LOCKED`). Không ghi sổ kế toán.
- Chia cho cơ sở: **lưu trữ + sao lưu theo dung lượng tệp** (nóng + lạnh) của cơ sở; **còn lại theo số phòng đang bán** (không tính phòng nội bộ, phòng cha nguyên căn). Tổng khớp từng đồng, phần lẻ cho cơ sở lớn nhất. Chi phí mỗi phòng = chi phí cơ sở ÷ số phòng.
- **Chốt số** tháng này hoặc tháng trước (khi hoá đơn về) vào `finops_snapshots`; chốt lại thì ghi đè. Bảng các tháng đã chốt cho thấy xu hướng chi phí mỗi phòng và dung lượng.
- Có thêm dung lượng cơ sở dữ liệu để tham khảo; tải Excel / CSV bảng chia.

## API

`GET finops?month=` · `GET finops/export?month=&format=` · `POST finops/costs` · `POST finops/costs/:id/void {reason}` · `POST finops/snapshots/:month` · `POST finops/storage-tier/run`.
