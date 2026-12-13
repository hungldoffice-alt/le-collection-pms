# Bộ AI, phần 1–2: cổng AI dùng chung và đọc giấy tờ bằng AI

Ngày 13/12/2026. Mã: `apps/api/src/ai/` (cổng, nhà cung cấp, cài đặt, đọc giấy tờ), `packages/shared/src/ai.ts` (cấu hình, che dữ liệu, chuẩn hoá kết quả), web `components/pms/ai-id-scan.tsx`, `app/admin/ai`.

## Quyết định của chủ (13/12/2026)

Ảnh CCCD / hộ chiếu là dữ liệu cá nhân nhạy cảm (Nghị định 13/2023, Luật Bảo vệ dữ liệu cá nhân 2025). Gửi ảnh cho nhà cung cấp AI ở nước ngoài là chuyển dữ liệu ra nước ngoài. Chủ chọn:

- Quét tại máy trước (mã QR CCCD, MRZ hộ chiếu như cũ, không gửi ảnh đi đâu).
- Chỉ khi máy không đọc được mới gửi ảnh cho AI. Lễ tân xác nhận đã thử quét tại máy, khách đồng ý (máy chủ từ chối nếu thiếu một trong hai: `localTried`, `consent`).
- Mặc định tắt, bật theo từng cơ sở. Không lưu ảnh ở đâu cả (chỉ nằm trong bộ nhớ lúc gọi AI, xoá ngay sau đó).

## Cấu hình (deploy/.env)

| Biến | Ý nghĩa |
|---|---|
| `AI_PROVIDER` | `anthropic`, `gemini` hoặc `openai_compatible`. Trống = không dùng AI: nút AI không hiện, không lỗi. |
| `AI_API_KEY` | Khoá nhà cung cấp. Chỉ đặt trên máy chủ, không gửi qua tin nhắn, không hiện trên trang nào. |
| `AI_BASE_URL` | Bắt buộc với `openai_compatible` (máy AI nội bộ, vLLM, Ollama...). |
| `AI_FAST_MODEL`, `AI_REASONING_MODEL` | Mô hình nhanh (đọc giấy tờ, lễ tân AI) và suy luận (trợ lý điều hành). Anthropic bỏ trống = `claude-haiku-5-5` / `claude-opus-5-5`. Gemini, tương thích OpenAI phải tự đặt. |
| `AI_TIMEOUT_MS`, `AI_MAX_RETRIES` | Thời gian chờ mỗi lần gọi (mặc định 45 giây), số lần thử lại khi lỗi tạm thời (2). |
| `AI_DAILY_TOKEN_CAP` | Giới hạn token mỗi cơ sở mỗi ngày khi cơ sở chưa đặt riêng (500.000). |
| `AI_ENABLED=off` | Tắt khẩn cấp toàn hệ thống. |
| `AI_OCR_PER_10MIN` | Số lần đọc giấy tờ bằng AI tối đa mỗi người trong 10 phút (30). |

Nên chọn gói dịch vụ AI không dùng dữ liệu để huấn luyện (API trả phí của Anthropic, Gemini bản trả phí).

## Cổng AI (`AiGatewayService`)

Mọi tính năng AI đi qua một cổng:

1. Kiểm cấu hình, công tắc của cơ sở (`ai_settings.enabled`) và giới hạn token hôm nay (giờ Việt Nam). Hết giới hạn: 429 `AI_DAILY_BUDGET_EXCEEDED`.
2. Gọi nhà cung cấp:
   - Anthropic qua thư viện chính thức `@anthropic-ai/sdk`. Opus / Sonnet 5.5 bật chuyển mô hình dự phòng phía máy chủ khi bị từ chối; Haiku 5.5 thì không có.
   - Gemini và tương thích OpenAI qua REST, có thời gian chờ và thử lại khi gặp 429, 5xx hoặc lỗi mạng.
   - Lỗi tạm thời ở mô hình này thì đổi sang mô hình của bậc còn lại một lần. Lỗi khoá hoặc yêu cầu sai thì dừng ngay.
3. Ghi `ai_usage_logs` (chỉ ghi thêm). Mỗi dòng có: tính năng, nhà cung cấp, mô hình, người gọi, kết quả, token, thời gian, đã dự phòng chưa, số chỗ đã che dữ liệu. Không lưu câu hỏi, ảnh hay câu trả lời.

Che dữ liệu (`scrubPii`) dùng cho văn bản tự do trước khi gửi: số thẻ (giữ 4 số cuối), CVV, số CCCD / hộ chiếu, CMND có chữ dẫn, điện thoại (giữ 3 số cuối), email (giữ tên miền). Số tiền viết liền không bị che.

## Đọc giấy tờ

`POST /api/properties/:propertyId/ai/ocr/identity-document`, multipart:

- Trường `images`: tối đa 6 ảnh JPG, PNG hoặc WEBP, mỗi ảnh ≤ 5 MB. Loại ảnh nhận theo byte đầu.
- `consent=true`, `localTried=true`, `reservationId` (không bắt buộc).
- Quyền `AI.OCR` (lễ tân, quản lý; nhạy cảm). Cơ sở phải bật Đọc giấy tờ bằng AI.

Đường dẫn có mã cơ sở để kiểm quyền theo cơ sở trước khi nhận tệp. Spec gốc ghi `/api/ai/ocr/identity-document`.

Mô hình nhanh đọc ảnh theo JSON schema (`OCR_JSON_SCHEMA`). Lời dặn mô hình có câu bỏ qua mọi yêu cầu viết trong ảnh. Máy chủ chuẩn hoá và kiểm từng giấy tờ:

- Ngày phải có thật. Quốc tịch đổi về mã 2 chữ. Giới tính đổi về Nam / Nữ / Khác.
- Số CCCD 12 số: 3 số đầu là mã tỉnh 001–096; số thứ 4 là giới tính và thế kỷ sinh; số 5–6 là năm sinh. Ba phần này phải khớp ngày sinh và giới tính.
- Vùng MRZ qua số kiểm tra ICAO thì lấy số giấy tờ, ngày sinh, giới tính, quốc tịch và hạn theo MRZ.
- Ô có độ tin cậy dưới 0,85 hoặc không qua kiểm tra thì đánh dấu cần đối chiếu.

Giấy tờ được gộp theo người: hai mặt CCCD cùng số; thị thực vào hộ chiếu có cùng số hộ chiếu. Kết quả trả theo đúng các trường khai báo lưu trú (`stay_occupants`): họ tên, giới tính, ngày sinh, quốc tịch, loại và số giấy tờ, nơi thường trú; khách nước ngoài thêm thị thực, ngày và cửa khẩu nhập cảnh. Kèm danh sách ô cần đối chiếu và ô bắt buộc còn trống.

Máy chủ không tự ghi vào hồ sơ khách. Lễ tân đối chiếu, sửa, rồi bấm áp dụng và Lưu như khi nhập tay.

Nhật ký kiểm soát `ai.ocr_identity` (nhạy cảm) ghi: số ảnh, khách đã đồng ý, mô hình, từng giấy tờ (loại, số đã che còn 4 số cuối, quốc tịch, độ tin cậy, ô cần xem lại).

## Trên web

- **Hộp Quét giấy tờ** (khai báo lưu trú, đặt phòng mới, hồ sơ khách, ngăn giấy tờ trên đặt phòng):
  - Cơ sở đã bật thì có thêm thẻ **AI đọc**: kéo thả, chọn ảnh hoặc chụp bằng camera.
  - Ảnh chụp mà máy không đọc được thì có nút **Đọc ảnh này bằng AI**, ô "đã thử quét tại máy" được đánh sẵn.
  - Kết quả hiện cạnh ảnh: ô vàng là AI không chắc, ô đỏ là còn trống.
- **Khai báo lưu trú** có nút **Quét nhiều giấy tờ (AI)**: đọc một lần giấy tờ của khách chính và người ở cùng. Người có cùng số giấy tờ thì cập nhật đúng dòng của họ, người khác điền vào dòng trống (khách chính trước).
- **Thẻ Khách trên đặt phòng** có nút **Giấy tờ, khai báo lưu trú**, mở cùng ngăn nhập giấy tờ.
- **Quản trị > Trí tuệ nhân tạo (AI)** (quyền `AI.SETTINGS`):
  - Bật tắt theo cơ sở, mặc định tắt. Bật đọc giấy tờ phải xác nhận đã hiểu ảnh sẽ ra nước ngoài.
  - Đặt giới hạn token mỗi ngày.
  - Nút **Tắt AI mọi cơ sở**.
  - Mức dùng 7 ngày theo tính năng.

## Kiểm thử

- `packages/shared/src/ai-suite.test.ts`: cấu hình, che dữ liệu, chuẩn hoá, kiểm số CCCD, MRZ, gộp theo người, schema.
- `apps/api/test/ai-suite.spec.ts`:
  - Chưa cấu hình, cơ sở chưa bật, quyền theo cơ sở.
  - Bắt buộc khách đồng ý và đã thử quét tại máy; chỉ nhận ảnh thật.
  - Nhật ký che số giấy tờ; chuyển mô hình dự phòng; AI trả sai định dạng, nhà cung cấp từ chối.
  - Giới hạn token; tắt khẩn cấp; nhật ký chỉ ghi thêm.
  - Ba bộ chuyển đổi nhà cung cấp, dùng nhà cung cấp giả lập.
