# Phát thông báo ra loa

Yêu cầu 12/12/2026 ("làm sao để tạo thông báo phát cho loa", chọn "Cả 3 phần"): quản lý / lễ tân gõ thông báo cho từng bộ phận,
hệ thống tự đọc việc mới, và một trang riêng cho máy cắm ampli.

## Ba phần

| Phần | Ở đâu | Ai dùng |
|---|---|---|
| Soạn và phát (ngay, hẹn giờ trong 7 ngày, đọc lặp 1–3 lần, khẩn), nhật ký | `/announcements` | quyền `SYS.ANNOUNCE`: quản lý, lễ tân, giám sát buồng, giám sát nhà hàng |
| Đọc tự động việc mới, bật / tắt từng loại theo cơ sở (mặc định tắt) | `/announcements` mục "Đọc tự động" | quyền `SYS.SPEAKER` (quản lý) |
| Máy loa: ghép, đặt khu vực / bộ phận, phát thử, thu hồi | `/announcements/speakers` | quyền `SYS.SPEAKER` (quản lý) |
| Màn hình máy loa | `/loa` (không đăng nhập) | máy tính nhỏ, TV box, điện thoại cũ cắm ampli |

Loại đọc tự động (`VOICE_AUTO_TYPES` trong `packages/shared/src/voice.ts`):

| Loại | Khi nào | Loa bộ phận | Ví dụ |
|---|---|---|---|
| `HK_CHECKOUT_CLEAN` | trả phòng xong | Buồng phòng (khẩn nếu phòng có khách nhận hôm nay) | "Phòng 203 vừa trả, cần dọn gấp, có khách nhận hôm nay: phòng 203." |
| `GUEST_REQUEST` | khách gửi yêu cầu từ QR trong phòng | theo loại yêu cầu (buồng, kỹ thuật, bếp, lễ tân) | "Phòng 305 yêu cầu: Thêm khăn tắm." |
| `KITCHEN_NEW_ORDER` | báo bếp phiếu mới | Bếp | "Bếp có món mới, bàn 5: 2 phở bò, 1 cơm rang." |
| `FO_WEB_BOOKING` | khách xác nhận đặt phòng trên trang đặt phòng | Lễ tân | "Có đặt phòng mới qua web, nhận phòng ngày 15 tháng 12, 2 đêm." |
| `FO_TRANSFER_RECEIVED` | ngân hàng báo tiền về khớp mã QR | Lễ tân | "Đã nhận chuyển khoản hai triệu đồng, phòng 203." |
| `ENG_FAULT` | mở phiếu sửa chữa | Kỹ thuật | "Kỹ thuật có việc mới: điều hoà không lạnh, phòng 203." |

Hook gọi sau khi giao dịch nghiệp vụ đã lưu (`void this.voice?.…`), lỗi phát loa không bao giờ làm hỏng nghiệp vụ. Không có loa
nào nhận thì không ghi thông báo.

## Riêng tư

- Câu đọc tự động không có tên khách; lời nhắn khách tự gõ trong yêu cầu QR không được đọc.
- Loa đặt ở khu khách (`area = GUEST`: sảnh, nhà hàng) chỉ nhận thông báo người gửi chọn "Phát cả loa khu khách". Máy chủ không
  gửi câu nội bộ xuống máy đó (`speakerTarget`). Câu cho khu khách có số tiền bị chặn (`containsAmount`). Thông báo tự động không bao
  giờ phát ở khu khách.
- Giọng đọc chạy trên máy loa (Web Speech API, giọng của hệ điều hành): chữ không gửi ra ngoài. Giọng "Online (Natural)" của Edge
  gửi chữ lên Microsoft nên máy loa không tự chọn; chỉ dùng khi người đặt loa chọn và chấp nhận.

## Máy loa

- Máy mở `/loa` tự xin mã 6 số (sống 15 phút) và một bí mật chỉ máy giữ (`localStorage`). Quản lý nhập mã ở `/announcements/speakers`.
  Máy chủ chỉ lưu sha256 của bí mật. Khoá máy (`X-Speaker-Key: <id>.<bí mật>`) chỉ đọc được cấu hình, báo còn sống, nhận và xác nhận
  thông báo của chính máy đó; không mở được API nhân viên.
- Realtime: socket gửi `speaker` `{ key }` để vào phòng `speaker:<id>`. Thu hồi: xoá hash và ngắt kết nối ngay; máy quay về màn hình ghép.
  Khoá khẩn cấp (Phase 76) chặn cả máy loa.
- Mất mạng: socket tự nối lại; máy hỏi thông báo chưa nhận còn hạn (10 phút) khi nối lại và mỗi phút một lần (phòng khi mạng chặn WebSocket).
- Trình duyệt chỉ phát tiếng sau một lần chạm: sau mỗi lần khởi động máy bấm "Bắt đầu phát". Máy kiosk Chrome có thể chạy với
  `--autoplay-policy=no-user-gesture-required --kiosk https://<pms>/loa` để khỏi bấm.
- Giọng tiếng Việt: Windows (Cài đặt > Thời gian và ngôn ngữ > Giọng nói > thêm Tiếng Việt, giọng An), Android / TV box (Dịch vụ giọng
  nói của Google, tải gói Tiếng Việt), Apple (giọng Linh). Máy báo `voiceOk` lên PMS; danh sách loa hiện "chưa có giọng tiếng Việt".

## Nhật ký

`announcements` không xoá, không sửa nội dung / người gửi / bộ phận (trigger `announcements_guard`, lỗi `ANNOUNCEMENT_IMMUTABLE`);
chỉ đổi trạng thái hẹn giờ sang đã phát / đã huỷ. `announcement_deliveries` ghi loa nào phải phát, đã nhận, đã đọc xong.
Hẹn giờ mà máy chủ tắt quá 30 phút sau giờ hẹn thì không phát nữa (ghi "quá giờ hẹn").

Biến môi trường: `ANNOUNCE_SCHEDULER_MS` (15000), `ANNOUNCE_RATE_PER_MIN` (20 thông báo / cơ sở / phút), `SPEAKER_PAIR_RATE_PER_MIN` (30).

Kiểm chứng: `apps/api/test/announcements.spec.ts`, `packages/shared/src/voice.test.ts`.
