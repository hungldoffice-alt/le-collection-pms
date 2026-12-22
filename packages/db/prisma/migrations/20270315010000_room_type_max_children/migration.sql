-- Số trẻ em tối đa của hạng phòng (null = chưa khai báo, trang đặt phòng chỉ hiện số người lớn)
ALTER TABLE "room_types" ADD COLUMN "max_children" INTEGER;
ALTER TABLE "room_types" ADD CONSTRAINT "room_types_max_children_check" CHECK ("max_children" IS NULL OR "max_children" BETWEEN 0 AND 20);

-- 23/12/2026: chủ khách sạn xác nhận Family Room của Le Boutique ở 2 người lớn và 2 trẻ em
UPDATE "room_types" SET "max_children" = 2 WHERE "property_id" = 'LE_BOUTIQUE' AND "code" = 'FAM' AND "max_children" IS NULL;
