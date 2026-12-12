-- Gia cố đợt 3 (Phase 5–8): buồng phòng kiểm phòng / minibar trước khi trả phòng; phòng vừa trả cần dọn gấp
ALTER TABLE "rooms" ADD COLUMN "turnover_at" TIMESTAMP(3);
ALTER TABLE "reservation_rooms" ADD COLUMN "departure_checked_at" TIMESTAMP(3),
  ADD COLUMN "departure_checked_by" TEXT,
  ADD COLUMN "departure_note" TEXT;
