# Chạy nhiều bản sao API (Phase 52)

Mặc định một máy chủ (HUNGLD) chạy mọi thứ trong một tiến trình API (`API_ROLE=all`). Không cần đổi gì.

Khi tải lễ tân cao (nhiều cơ sở, Night Audit / báo cáo lớn làm chậm màn hình):

1. Trong `deploy/.env`:
   ```
   API_ROLE=api
   JOB_QUEUE=redis
   REALTIME_ADAPTER=redis
   ```
2. `docker compose --profile scale up -d --scale api=2`
   - `api` (nhiều bản sao): chỉ phục vụ HTTP và realtime, không chạy tác vụ nền.
   - `worker` (một bản): `node dist/worker.js`, chạy tác vụ nền theo lịch (bản dự phòng lễ tân, báo cáo định kỳ, hoá đơn điện tử, tin nhắn khách, quét an ninh, niêm phong nhật ký) và xử lý hàng đợi BullMQ (`JOB_CONCURRENCY`).
3. Realtime: socket.io dùng Redis adapter; worker phát sự kiện qua Redis emitter. Web chỉ dùng websocket nên không cần sticky session.

Việc nặng qua hàng đợi:
- Night Audit: `POST /api/properties/:id/night-audit` với `{ "async": true }` → 202 `{ jobId }`, hỏi `GET /api/jobs/:jobId` (người tạo việc hoặc quản trị; giữ 3 ngày).
- Bản dự phòng lễ tân (`contingency.export`), báo cáo định kỳ (`report-schedules.tick`): khi `JOB_QUEUE=redis` bộ hẹn giờ đẩy việc, worker làm.

Lưu ý: `API_ROLE=api` mà không chạy `worker` thì không có tác vụ nền nào chạy. Mọi tác vụ nền vẫn giữ khoá Redis nên chạy trùng không ghi hai lần.
