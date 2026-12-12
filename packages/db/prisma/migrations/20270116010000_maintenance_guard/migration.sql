-- Phase 22: báo hỏng gắn phiếu sửa chữa; tạm ngừng có lý do và ngày dự kiến xong
ALTER TABLE "room_out_of_orders" ADD COLUMN "ticket_ref" TEXT;
ALTER TABLE "rooms" ADD COLUMN "oos_reason" TEXT;
ALTER TABLE "rooms" ADD COLUMN "oos_until" DATE;
