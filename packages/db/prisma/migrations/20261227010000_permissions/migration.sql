-- AlterTable
ALTER TABLE "users" ADD COLUMN     "last_login_at" TIMESTAMP(3),
ADD COLUMN     "lock_reason" TEXT,
ADD COLUMN     "locked_at" TIMESTAMP(3),
ADD COLUMN     "locked_by" TEXT;

-- CreateTable
CREATE TABLE "positions" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "roles" "Role"[],
    "perms" TEXT[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" TEXT,

    CONSTRAINT "positions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_positions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "position_id" UUID NOT NULL,
    "property_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "user_positions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "positions_code_key" ON "positions"("code");

-- CreateIndex
CREATE INDEX "user_positions_position_id_idx" ON "user_positions"("position_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_positions_user_id_position_id_property_id_key" ON "user_positions"("user_id", "position_id", "property_id");

-- AddForeignKey
ALTER TABLE "user_positions" ADD CONSTRAINT "user_positions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_positions" ADD CONSTRAINT "user_positions_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "positions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Một chức danh toàn chuỗi (property_id rỗng) không trùng lặp: unique thường coi NULL là khác nhau
CREATE UNIQUE INDEX "user_positions_chain_unique" ON "user_positions"("user_id", "position_id") WHERE "property_id" IS NULL;
ALTER TABLE "positions" ADD CONSTRAINT "positions_code_chk" CHECK ("code" ~ '^[A-Z0-9_-]{2,20}$');
ALTER TABLE "users" ADD CONSTRAINT "users_lock_chk" CHECK ("is_active" OR "lock_reason" IS NOT NULL OR "locked_at" IS NULL);
