-- Phase 42: mẫu tin xác nhận đặt phòng và nhắc đặt cọc (email vi/en). TẮT sẵn: quản lý bật ở Tin nhắn khách khi sẵn sàng.
-- Tách khỏi migration thêm giá trị enum (Postgres không cho dùng giá trị enum mới trong cùng giao dịch).
INSERT INTO "message_templates" ("id", "kind", "channel", "property_id", "language", "subject", "body", "is_active", "updated_at") VALUES
(gen_random_uuid(), 'BOOKING_CONFIRMED', 'EMAIL', '*', 'vi', 'Xác nhận đặt phòng {{reservation_code}} tại {{property_name}}',
'Kính chào {{guest_name}},

{{property_name}} xác nhận đặt phòng của quý khách:
- Mã đặt phòng: {{reservation_code}}
- Nhận phòng: {{check_in}} từ 14:00
- Trả phòng: {{check_out}} trước 12:00 ({{nights}} đêm, {{room_type}})

Cần thay đổi, vui lòng trả lời email này hoặc gọi {{hotline}}.

Trân trọng,
Le Collection', false, now()),
(gen_random_uuid(), 'BOOKING_CONFIRMED', 'EMAIL', '*', 'en', 'Booking {{reservation_code}} confirmed at {{property_name}}',
'Dear {{guest_name}},

{{property_name}} is pleased to confirm your booking:
- Booking reference: {{reservation_code}}
- Check-in: {{check_in}} from 2 pm
- Check-out: {{check_out}} by noon ({{nights}} nights, {{room_type}})

For any change, simply reply to this email or call {{hotline}}.

Kind regards,
Le Collection', false, now()),
(gen_random_uuid(), 'DEPOSIT_REMINDER', 'EMAIL', '*', 'vi', 'Nhắc đặt cọc cho đặt phòng {{reservation_code}}',
'Kính chào {{guest_name}},

Đặt phòng {{reservation_code}} ({{check_in}} – {{check_out}}) tại {{property_name}} chưa có tiền đặt cọc.
Để giữ phòng, quý khách vui lòng liên hệ {{hotline}} hoặc trả lời email này để nhận hướng dẫn thanh toán.

Trân trọng,
Le Collection', false, now()),
(gen_random_uuid(), 'DEPOSIT_REMINDER', 'EMAIL', '*', 'en', 'Deposit reminder for booking {{reservation_code}}',
'Dear {{guest_name}},

Your booking {{reservation_code}} ({{check_in}} – {{check_out}}) at {{property_name}} has no deposit yet.
To secure your room, please call {{hotline}} or reply to this email for payment instructions.

Kind regards,
Le Collection', false, now()),
(gen_random_uuid(), 'BOOKING_CONFIRMED', 'ZNS', '*', 'vi', NULL, NULL, false, now()),
(gen_random_uuid(), 'DEPOSIT_REMINDER', 'ZNS', '*', 'vi', NULL, NULL, false, now()),
(gen_random_uuid(), 'BOOKING_CONFIRMED', 'WHATSAPP', '*', 'en', NULL, NULL, false, now()),
(gen_random_uuid(), 'DEPOSIT_REMINDER', 'WHATSAPP', '*', 'en', NULL, NULL, false, now());
