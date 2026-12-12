# Hồ sơ khách hợp nhất (Phase 112)

## Nhận diện khách cũ

CSDL tự tính khoá chuẩn hoá cho mỗi hồ sơ khách (trigger `guests_identity`, có chỉ mục):

| Khoá | Ví dụ |
|---|---|
| `phone_e164` | `0912 345 678`, `+84 (0)912345678`, `912345678` → `+84912345678` |
| `email_norm` | `Hung.Nguyen@Example.com` → `hung.nguyen@example.com` |
| `id_number_norm` | `079 123-456.789` → `079123456789` |
| `name_key` | `Nguyễn Văn Hùng`, `NGUYEN VAN HUNG`, `Hùng Nguyễn Văn` → `hung nguyen van` |

Khi tạo đặt phòng (lễ tân, bán vượt, chờ phòng, đặt online) hoặc lịch spa vãng lai, PMS tìm hồ sơ cũ và chấm điểm (`matchScore`, `packages/shared/src/guest-identity.ts`):

| Khớp | Điểm | Tự dùng lại |
|---|---|---|
| Cùng số giấy tờ | 100 | Có |
| Cùng email, họ tên giống (≥ 0,66) | 90 | Có |
| Cùng điện thoại, họ tên giống | 85 | Có |
| Cùng họ tên và ngày sinh | 80 | Không, báo nghi trùng |
| Cùng email / điện thoại nhưng khác tên (đại lý, người nhà đặt hộ) | 40 | Không |

Giấy tờ khác nhau thì không bao giờ tự gộp. Mỗi lần tự dùng lại ghi nhật ký `guest.auto_match` (lý do, điểm). Biểu mẫu đặt phòng công khai chỉ điền ô trống của hồ sơ cũ, không ghi đè.

## Hồ sơ hợp nhất

`GET /api/guests/:id/golden` và trang hồ sơ khách: số lần ở, số đêm theo từng cơ sở, lần đầu / gần nhất / sắp tới, doanh thu thuần trọn đời (chỉ TK 511, chưa phí phục vụ, VAT, TTĐB) chia phòng, nhà hàng, spa, giá phòng bình quân, hạng gợi ý.

Hạng gợi ý theo `GUEST_TIER_RULES` (mặc định VIP1 5 đêm hoặc 20 triệu, VIP2 15 đêm hoặc 60 triệu, VIP3 30 đêm hoặc 150 triệu). PMS không tự đổi hạng; người có quyền `FO.GUEST.EDIT` bấm Áp hạng (chỉ nâng), có nhật ký.

## Sở thích, dị ứng

`guest_preferences` có loại (dị ứng, ăn uống, gối, giường, phòng, vật dụng, khác), ghi một lần dùng chung toàn chuỗi. Không sửa; ghi sai thì xoá (đánh dấu, có nhật ký) rồi thêm lại. Dị ứng là dữ liệu sức khoẻ: ghi nhật ký nhạy cảm, hiện đỏ trên đặt phòng, xoá hẳn khi khách yêu cầu xoá dữ liệu. Gộp hồ sơ thì sở thích và lịch spa đi theo hồ sơ giữ lại. Quyền `FO.GUEST.PREF`: lễ tân, quản lý, kinh doanh, nhà hàng, spa (nhà hàng, spa chỉ với khách có đặt phòng hoặc lịch spa ở cơ sở mình).
