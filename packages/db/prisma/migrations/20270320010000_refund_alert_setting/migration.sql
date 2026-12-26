-- Mức cảnh báo hoàn tiền theo cơ sở; bảng trống = tắt
SET lock_timeout = '3s';

-- CreateTable
CREATE TABLE "refund_alert_settings" (
    "property_id" TEXT NOT NULL,
    "single_limit" BIGINT,
    "shift_limit" BIGINT,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "refund_alert_settings_pkey" PRIMARY KEY ("property_id")
);

-- AddForeignKey
ALTER TABLE "refund_alert_settings" ADD CONSTRAINT "refund_alert_settings_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
