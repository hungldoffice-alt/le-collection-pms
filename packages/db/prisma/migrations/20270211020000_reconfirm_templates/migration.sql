-- Phase 118: mẫu tin nhờ khách xác nhận lại (email vi/en) cho đặt phòng rủi ro không đến cao, trước ngày đến 48 giờ.
-- TẮT sẵn: quản lý bật ở Tin nhắn khách khi sẵn sàng. Tách khỏi migration thêm giá trị enum (Postgres không cho dùng giá trị enum mới trong cùng giao dịch).
SET lock_timeout = '3s';
INSERT INTO "message_templates" ("id", "kind", "channel", "property_id", "language", "subject", "body", "is_active", "updated_at") VALUES
(gen_random_uuid(), 'RECONFIRM_REQUEST', 'EMAIL', '*', 'vi', 'Xin xác nhận lại đặt phòng {{reservation_code}} tại {{property_name}}',
'Kính chào {{guest_name}},

{{property_name}} rất mong được đón quý khách:
- Mã đặt phòng: {{reservation_code}}
- Nhận phòng: {{check_in}} từ 14:00
- Trả phòng: {{check_out}} ({{nights}} đêm, {{room_type}})

Quý khách vui lòng trả lời email này hoặc gọi {{hotline}} để xác nhận vẫn đến theo lịch, hoặc báo thay đổi để chúng tôi giữ phòng phù hợp.

Trân trọng,
Le Collection', false, now()),
(gen_random_uuid(), 'RECONFIRM_REQUEST', 'EMAIL', '*', 'en', 'Please reconfirm your booking {{reservation_code}} at {{property_name}}',
'Dear {{guest_name}},

{{property_name}} is looking forward to welcoming you:
- Booking reference: {{reservation_code}}
- Check-in: {{check_in}} from 2 pm
- Check-out: {{check_out}} ({{nights}} nights, {{room_type}})

Please reply to this email or call {{hotline}} to confirm you are still arriving as planned, or let us know of any change so we can hold the right room for you.

Kind regards,
Le Collection', false, now());
