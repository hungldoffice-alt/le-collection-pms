-- Chuyển phát sinh của phòng đoàn vào folio tổng của sự kiện
CREATE TYPE "BillingRoute" AS ENUM ('GUEST', 'ROOM', 'ALL');

ALTER TABLE "events" ADD COLUMN "room_billing" "BillingRoute" NOT NULL DEFAULT 'GUEST';
ALTER TABLE "reservations" ADD COLUMN "billing_route" "BillingRoute" NOT NULL DEFAULT 'GUEST';

-- Chỉ đặt phòng thuộc sự kiện mới chuyển được vào folio tổng
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_billing_route_chk" CHECK ("billing_route" = 'GUEST' OR "event_id" IS NOT NULL);
