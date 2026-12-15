import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "site"."users" ADD COLUMN "pms_user_id" varchar;
  ALTER TABLE "site"."users" ADD COLUMN "pms_username" varchar;
  ALTER TABLE "site"."users" ADD COLUMN "can_approve" boolean DEFAULT false;
  CREATE UNIQUE INDEX "users_pms_user_id_idx" ON "site"."users" USING btree ("pms_user_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "site"."users_pms_user_id_idx";
  ALTER TABLE "site"."users" DROP COLUMN "pms_user_id";
  ALTER TABLE "site"."users" DROP COLUMN "pms_username";
  ALTER TABLE "site"."users" DROP COLUMN "can_approve";`)
}
