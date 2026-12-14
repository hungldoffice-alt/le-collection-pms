import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  // Schema "site" thường do deploy/site/init-site-db.sh tạo sẵn (chủ sở hữu lcsite, không có quyền tạo schema khác)
  await db.execute(sql`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'site') THEN CREATE SCHEMA "site"; END IF; END $$;`)
  await db.execute(sql`
   CREATE TYPE "site"."_locales" AS ENUM('vi', 'en', 'ko', 'zh');
  CREATE TYPE "site"."enum_properties_category" AS ENUM('boutique', 'resort', 'wellness');
  CREATE TYPE "site"."enum_properties_image_fit" AS ENUM('cover', 'contain');
  CREATE TYPE "site"."enum_properties_price_unit" AS ENUM('night', 'treatment');
  CREATE TYPE "site"."enum_pages_status" AS ENUM('draft', 'review', 'approved');
  CREATE TYPE "site"."enum_offers_status" AS ENUM('draft', 'review', 'approved');
  CREATE TYPE "site"."enum_posts_status" AS ENUM('draft', 'review', 'approved');
  CREATE TYPE "site"."enum_jobs_status" AS ENUM('draft', 'review', 'approved');
  CREATE TABLE "site"."properties_highlights" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"icon" varchar
  );
  
  CREATE TABLE "site"."properties_highlights_locales" (
  	"text" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "site"."_locales" NOT NULL,
  	"_parent_id" varchar NOT NULL
  );
  
  CREATE TABLE "site"."properties" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"slug" varchar NOT NULL,
  	"pms_code" varchar NOT NULL,
  	"name" varchar NOT NULL,
  	"short_name" varchar NOT NULL,
  	"category" "site"."enum_properties_category" NOT NULL,
  	"hero_image_id" integer,
  	"image_path" varchar,
  	"image_fit" "site"."enum_properties_image_fit" DEFAULT 'cover',
  	"brand_color" varchar,
  	"price_from" numeric,
  	"price_unit" "site"."enum_properties_price_unit" DEFAULT 'night',
  	"order" numeric DEFAULT 0,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "site"."properties_locales" (
  	"tag" varchar,
  	"address" varchar NOT NULL,
  	"description" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "site"."_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "site"."room_types_amenities" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "site"."room_types_amenities_locales" (
  	"text" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "site"."_locales" NOT NULL,
  	"_parent_id" varchar NOT NULL
  );
  
  CREATE TABLE "site"."room_types" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"property_id" integer NOT NULL,
  	"slug" varchar NOT NULL,
  	"max_guests" numeric,
  	"size_m2" numeric,
  	"image_id" integer,
  	"image_path" varchar,
  	"price_from" numeric,
  	"order" numeric DEFAULT 0,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "site"."room_types_locales" (
  	"name" varchar NOT NULL,
  	"summary" varchar,
  	"beds" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "site"."_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "site"."treatments" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"slug" varchar NOT NULL,
  	"name" varchar NOT NULL,
  	"minutes" numeric NOT NULL,
  	"price" numeric,
  	"order" numeric DEFAULT 0,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "site"."treatments_locales" (
  	"summary" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "site"."_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "site"."pages_sections" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "site"."pages_sections_locales" (
  	"heading" varchar NOT NULL,
  	"body" varchar NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "site"."_locales" NOT NULL,
  	"_parent_id" varchar NOT NULL
  );
  
  CREATE TABLE "site"."pages" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"slug" varchar NOT NULL,
  	"status" "site"."enum_pages_status" DEFAULT 'draft' NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "site"."pages_locales" (
  	"title" varchar NOT NULL,
  	"intro" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "site"."_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "site"."offers" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"slug" varchar NOT NULL,
  	"property_id" integer,
  	"pms_rate_code" varchar,
  	"valid_until" timestamp(3) with time zone,
  	"image_id" integer,
  	"order" numeric DEFAULT 0,
  	"status" "site"."enum_offers_status" DEFAULT 'draft' NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "site"."offers_locales" (
  	"title" varchar NOT NULL,
  	"summary" varchar NOT NULL,
  	"conditions" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "site"."_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "site"."posts" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"slug" varchar NOT NULL,
  	"cover_id" integer,
  	"published_at" timestamp(3) with time zone NOT NULL,
  	"status" "site"."enum_posts_status" DEFAULT 'draft' NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "site"."posts_locales" (
  	"title" varchar NOT NULL,
  	"excerpt" varchar,
  	"body" varchar NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "site"."_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "site"."jobs" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"property_id" integer,
  	"closes_at" timestamp(3) with time zone,
  	"apply_email" varchar DEFAULT 'booking@lecollection.vn',
  	"status" "site"."enum_jobs_status" DEFAULT 'draft' NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "site"."jobs_locales" (
  	"title" varchar NOT NULL,
  	"summary" varchar NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "site"."_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "site"."media" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"url" varchar,
  	"thumbnail_u_r_l" varchar,
  	"filename" varchar,
  	"mime_type" varchar,
  	"filesize" numeric,
  	"width" numeric,
  	"height" numeric,
  	"focal_x" numeric,
  	"focal_y" numeric
  );
  
  CREATE TABLE "site"."media_locales" (
  	"alt" varchar NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "site"."_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  CREATE TABLE "site"."users_sessions" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"created_at" timestamp(3) with time zone,
  	"expires_at" timestamp(3) with time zone NOT NULL
  );
  
  CREATE TABLE "site"."users" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"email" varchar NOT NULL,
  	"reset_password_token" varchar,
  	"reset_password_expiration" timestamp(3) with time zone,
  	"salt" varchar,
  	"hash" varchar,
  	"reset_password_requested_at" timestamp(3) with time zone,
  	"login_attempts" numeric DEFAULT 0,
  	"lock_until" timestamp(3) with time zone
  );
  
  CREATE TABLE "site"."payload_kv" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar NOT NULL,
  	"data" jsonb NOT NULL
  );
  
  CREATE TABLE "site"."payload_locked_documents" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"global_slug" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "site"."payload_locked_documents_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"properties_id" integer,
  	"room_types_id" integer,
  	"treatments_id" integer,
  	"pages_id" integer,
  	"offers_id" integer,
  	"posts_id" integer,
  	"jobs_id" integer,
  	"media_id" integer,
  	"users_id" integer
  );
  
  CREATE TABLE "site"."payload_preferences" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar,
  	"value" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "site"."payload_preferences_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer
  );
  
  CREATE TABLE "site"."payload_migrations" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar,
  	"batch" numeric,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "site"."site_settings" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"phone" varchar DEFAULT '+84 792 932 666',
  	"email" varchar DEFAULT 'booking@lecollection.vn',
  	"zalo" varchar DEFAULT 'https://zalo.me/84792932666',
  	"whatsapp" varchar DEFAULT 'https://wa.me/84792932666',
  	"company_name" varchar DEFAULT 'CÔNG TY TNHH LE COLLECTION',
  	"tax_code" varchar DEFAULT '1702335369',
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "site"."site_settings_locales" (
  	"office_address" varchar,
  	"tagline" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "site"."_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  ALTER TABLE "site"."properties_highlights" ADD CONSTRAINT "properties_highlights_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."properties"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."properties_highlights_locales" ADD CONSTRAINT "properties_highlights_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."properties_highlights"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."properties" ADD CONSTRAINT "properties_hero_image_id_media_id_fk" FOREIGN KEY ("hero_image_id") REFERENCES "site"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "site"."properties_locales" ADD CONSTRAINT "properties_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."properties"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."room_types_amenities" ADD CONSTRAINT "room_types_amenities_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."room_types"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."room_types_amenities_locales" ADD CONSTRAINT "room_types_amenities_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."room_types_amenities"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."room_types" ADD CONSTRAINT "room_types_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "site"."properties"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "site"."room_types" ADD CONSTRAINT "room_types_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "site"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "site"."room_types_locales" ADD CONSTRAINT "room_types_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."room_types"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."treatments_locales" ADD CONSTRAINT "treatments_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."treatments"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."pages_sections" ADD CONSTRAINT "pages_sections_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."pages_sections_locales" ADD CONSTRAINT "pages_sections_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."pages_sections"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."pages_locales" ADD CONSTRAINT "pages_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."offers" ADD CONSTRAINT "offers_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "site"."properties"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "site"."offers" ADD CONSTRAINT "offers_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "site"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "site"."offers_locales" ADD CONSTRAINT "offers_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."offers"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."posts" ADD CONSTRAINT "posts_cover_id_media_id_fk" FOREIGN KEY ("cover_id") REFERENCES "site"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "site"."posts_locales" ADD CONSTRAINT "posts_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."posts"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."jobs" ADD CONSTRAINT "jobs_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "site"."properties"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "site"."jobs_locales" ADD CONSTRAINT "jobs_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."jobs"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."media_locales" ADD CONSTRAINT "media_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."media"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."users_sessions" ADD CONSTRAINT "users_sessions_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "site"."payload_locked_documents"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_properties_fk" FOREIGN KEY ("properties_id") REFERENCES "site"."properties"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_room_types_fk" FOREIGN KEY ("room_types_id") REFERENCES "site"."room_types"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_treatments_fk" FOREIGN KEY ("treatments_id") REFERENCES "site"."treatments"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_pages_fk" FOREIGN KEY ("pages_id") REFERENCES "site"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_offers_fk" FOREIGN KEY ("offers_id") REFERENCES "site"."offers"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_posts_fk" FOREIGN KEY ("posts_id") REFERENCES "site"."posts"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_jobs_fk" FOREIGN KEY ("jobs_id") REFERENCES "site"."jobs"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_media_fk" FOREIGN KEY ("media_id") REFERENCES "site"."media"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "site"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "site"."payload_preferences"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "site"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "site"."site_settings_locales" ADD CONSTRAINT "site_settings_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "site"."site_settings"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "properties_highlights_order_idx" ON "site"."properties_highlights" USING btree ("_order");
  CREATE INDEX "properties_highlights_parent_id_idx" ON "site"."properties_highlights" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "properties_highlights_locales_locale_parent_id_unique" ON "site"."properties_highlights_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "properties_highlights_locales_parent_id_idx" ON "site"."properties_highlights_locales" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "properties_slug_idx" ON "site"."properties" USING btree ("slug");
  CREATE INDEX "properties_hero_image_idx" ON "site"."properties" USING btree ("hero_image_id");
  CREATE INDEX "properties_updated_at_idx" ON "site"."properties" USING btree ("updated_at");
  CREATE INDEX "properties_created_at_idx" ON "site"."properties" USING btree ("created_at");
  CREATE UNIQUE INDEX "properties_locales_locale_parent_id_unique" ON "site"."properties_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "properties_locales_parent_id_idx" ON "site"."properties_locales" USING btree ("_parent_id");
  CREATE INDEX "room_types_amenities_order_idx" ON "site"."room_types_amenities" USING btree ("_order");
  CREATE INDEX "room_types_amenities_parent_id_idx" ON "site"."room_types_amenities" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "room_types_amenities_locales_locale_parent_id_unique" ON "site"."room_types_amenities_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "room_types_amenities_locales_parent_id_idx" ON "site"."room_types_amenities_locales" USING btree ("_parent_id");
  CREATE INDEX "room_types_property_idx" ON "site"."room_types" USING btree ("property_id");
  CREATE INDEX "room_types_image_idx" ON "site"."room_types" USING btree ("image_id");
  CREATE INDEX "room_types_updated_at_idx" ON "site"."room_types" USING btree ("updated_at");
  CREATE INDEX "room_types_created_at_idx" ON "site"."room_types" USING btree ("created_at");
  CREATE UNIQUE INDEX "room_types_locales_locale_parent_id_unique" ON "site"."room_types_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "room_types_locales_parent_id_idx" ON "site"."room_types_locales" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "treatments_slug_idx" ON "site"."treatments" USING btree ("slug");
  CREATE INDEX "treatments_updated_at_idx" ON "site"."treatments" USING btree ("updated_at");
  CREATE INDEX "treatments_created_at_idx" ON "site"."treatments" USING btree ("created_at");
  CREATE UNIQUE INDEX "treatments_locales_locale_parent_id_unique" ON "site"."treatments_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "treatments_locales_parent_id_idx" ON "site"."treatments_locales" USING btree ("_parent_id");
  CREATE INDEX "pages_sections_order_idx" ON "site"."pages_sections" USING btree ("_order");
  CREATE INDEX "pages_sections_parent_id_idx" ON "site"."pages_sections" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "pages_sections_locales_locale_parent_id_unique" ON "site"."pages_sections_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "pages_sections_locales_parent_id_idx" ON "site"."pages_sections_locales" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "pages_slug_idx" ON "site"."pages" USING btree ("slug");
  CREATE INDEX "pages_updated_at_idx" ON "site"."pages" USING btree ("updated_at");
  CREATE INDEX "pages_created_at_idx" ON "site"."pages" USING btree ("created_at");
  CREATE UNIQUE INDEX "pages_locales_locale_parent_id_unique" ON "site"."pages_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "pages_locales_parent_id_idx" ON "site"."pages_locales" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "offers_slug_idx" ON "site"."offers" USING btree ("slug");
  CREATE INDEX "offers_property_idx" ON "site"."offers" USING btree ("property_id");
  CREATE INDEX "offers_image_idx" ON "site"."offers" USING btree ("image_id");
  CREATE INDEX "offers_updated_at_idx" ON "site"."offers" USING btree ("updated_at");
  CREATE INDEX "offers_created_at_idx" ON "site"."offers" USING btree ("created_at");
  CREATE UNIQUE INDEX "offers_locales_locale_parent_id_unique" ON "site"."offers_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "offers_locales_parent_id_idx" ON "site"."offers_locales" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "posts_slug_idx" ON "site"."posts" USING btree ("slug");
  CREATE INDEX "posts_cover_idx" ON "site"."posts" USING btree ("cover_id");
  CREATE INDEX "posts_updated_at_idx" ON "site"."posts" USING btree ("updated_at");
  CREATE INDEX "posts_created_at_idx" ON "site"."posts" USING btree ("created_at");
  CREATE UNIQUE INDEX "posts_locales_locale_parent_id_unique" ON "site"."posts_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "posts_locales_parent_id_idx" ON "site"."posts_locales" USING btree ("_parent_id");
  CREATE INDEX "jobs_property_idx" ON "site"."jobs" USING btree ("property_id");
  CREATE INDEX "jobs_updated_at_idx" ON "site"."jobs" USING btree ("updated_at");
  CREATE INDEX "jobs_created_at_idx" ON "site"."jobs" USING btree ("created_at");
  CREATE UNIQUE INDEX "jobs_locales_locale_parent_id_unique" ON "site"."jobs_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "jobs_locales_parent_id_idx" ON "site"."jobs_locales" USING btree ("_parent_id");
  CREATE INDEX "media_updated_at_idx" ON "site"."media" USING btree ("updated_at");
  CREATE INDEX "media_created_at_idx" ON "site"."media" USING btree ("created_at");
  CREATE UNIQUE INDEX "media_filename_idx" ON "site"."media" USING btree ("filename");
  CREATE UNIQUE INDEX "media_locales_locale_parent_id_unique" ON "site"."media_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "media_locales_parent_id_idx" ON "site"."media_locales" USING btree ("_parent_id");
  CREATE INDEX "users_sessions_order_idx" ON "site"."users_sessions" USING btree ("_order");
  CREATE INDEX "users_sessions_parent_id_idx" ON "site"."users_sessions" USING btree ("_parent_id");
  CREATE INDEX "users_updated_at_idx" ON "site"."users" USING btree ("updated_at");
  CREATE INDEX "users_created_at_idx" ON "site"."users" USING btree ("created_at");
  CREATE UNIQUE INDEX "users_email_idx" ON "site"."users" USING btree ("email");
  CREATE UNIQUE INDEX "payload_kv_key_idx" ON "site"."payload_kv" USING btree ("key");
  CREATE INDEX "payload_locked_documents_global_slug_idx" ON "site"."payload_locked_documents" USING btree ("global_slug");
  CREATE INDEX "payload_locked_documents_updated_at_idx" ON "site"."payload_locked_documents" USING btree ("updated_at");
  CREATE INDEX "payload_locked_documents_created_at_idx" ON "site"."payload_locked_documents" USING btree ("created_at");
  CREATE INDEX "payload_locked_documents_rels_order_idx" ON "site"."payload_locked_documents_rels" USING btree ("order");
  CREATE INDEX "payload_locked_documents_rels_parent_idx" ON "site"."payload_locked_documents_rels" USING btree ("parent_id");
  CREATE INDEX "payload_locked_documents_rels_path_idx" ON "site"."payload_locked_documents_rels" USING btree ("path");
  CREATE INDEX "payload_locked_documents_rels_properties_id_idx" ON "site"."payload_locked_documents_rels" USING btree ("properties_id");
  CREATE INDEX "payload_locked_documents_rels_room_types_id_idx" ON "site"."payload_locked_documents_rels" USING btree ("room_types_id");
  CREATE INDEX "payload_locked_documents_rels_treatments_id_idx" ON "site"."payload_locked_documents_rels" USING btree ("treatments_id");
  CREATE INDEX "payload_locked_documents_rels_pages_id_idx" ON "site"."payload_locked_documents_rels" USING btree ("pages_id");
  CREATE INDEX "payload_locked_documents_rels_offers_id_idx" ON "site"."payload_locked_documents_rels" USING btree ("offers_id");
  CREATE INDEX "payload_locked_documents_rels_posts_id_idx" ON "site"."payload_locked_documents_rels" USING btree ("posts_id");
  CREATE INDEX "payload_locked_documents_rels_jobs_id_idx" ON "site"."payload_locked_documents_rels" USING btree ("jobs_id");
  CREATE INDEX "payload_locked_documents_rels_media_id_idx" ON "site"."payload_locked_documents_rels" USING btree ("media_id");
  CREATE INDEX "payload_locked_documents_rels_users_id_idx" ON "site"."payload_locked_documents_rels" USING btree ("users_id");
  CREATE INDEX "payload_preferences_key_idx" ON "site"."payload_preferences" USING btree ("key");
  CREATE INDEX "payload_preferences_updated_at_idx" ON "site"."payload_preferences" USING btree ("updated_at");
  CREATE INDEX "payload_preferences_created_at_idx" ON "site"."payload_preferences" USING btree ("created_at");
  CREATE INDEX "payload_preferences_rels_order_idx" ON "site"."payload_preferences_rels" USING btree ("order");
  CREATE INDEX "payload_preferences_rels_parent_idx" ON "site"."payload_preferences_rels" USING btree ("parent_id");
  CREATE INDEX "payload_preferences_rels_path_idx" ON "site"."payload_preferences_rels" USING btree ("path");
  CREATE INDEX "payload_preferences_rels_users_id_idx" ON "site"."payload_preferences_rels" USING btree ("users_id");
  CREATE INDEX "payload_migrations_updated_at_idx" ON "site"."payload_migrations" USING btree ("updated_at");
  CREATE INDEX "payload_migrations_created_at_idx" ON "site"."payload_migrations" USING btree ("created_at");
  CREATE UNIQUE INDEX "site_settings_locales_locale_parent_id_unique" ON "site"."site_settings_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "site_settings_locales_parent_id_idx" ON "site"."site_settings_locales" USING btree ("_parent_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "site"."properties_highlights" CASCADE;
  DROP TABLE "site"."properties_highlights_locales" CASCADE;
  DROP TABLE "site"."properties" CASCADE;
  DROP TABLE "site"."properties_locales" CASCADE;
  DROP TABLE "site"."room_types_amenities" CASCADE;
  DROP TABLE "site"."room_types_amenities_locales" CASCADE;
  DROP TABLE "site"."room_types" CASCADE;
  DROP TABLE "site"."room_types_locales" CASCADE;
  DROP TABLE "site"."treatments" CASCADE;
  DROP TABLE "site"."treatments_locales" CASCADE;
  DROP TABLE "site"."pages_sections" CASCADE;
  DROP TABLE "site"."pages_sections_locales" CASCADE;
  DROP TABLE "site"."pages" CASCADE;
  DROP TABLE "site"."pages_locales" CASCADE;
  DROP TABLE "site"."offers" CASCADE;
  DROP TABLE "site"."offers_locales" CASCADE;
  DROP TABLE "site"."posts" CASCADE;
  DROP TABLE "site"."posts_locales" CASCADE;
  DROP TABLE "site"."jobs" CASCADE;
  DROP TABLE "site"."jobs_locales" CASCADE;
  DROP TABLE "site"."media" CASCADE;
  DROP TABLE "site"."media_locales" CASCADE;
  DROP TABLE "site"."users_sessions" CASCADE;
  DROP TABLE "site"."users" CASCADE;
  DROP TABLE "site"."payload_kv" CASCADE;
  DROP TABLE "site"."payload_locked_documents" CASCADE;
  DROP TABLE "site"."payload_locked_documents_rels" CASCADE;
  DROP TABLE "site"."payload_preferences" CASCADE;
  DROP TABLE "site"."payload_preferences_rels" CASCADE;
  DROP TABLE "site"."payload_migrations" CASCADE;
  DROP TABLE "site"."site_settings" CASCADE;
  DROP TABLE "site"."site_settings_locales" CASCADE;
  DROP TYPE "site"."_locales";
  DROP TYPE "site"."enum_properties_category";
  DROP TYPE "site"."enum_properties_image_fit";
  DROP TYPE "site"."enum_properties_price_unit";
  DROP TYPE "site"."enum_pages_status";
  DROP TYPE "site"."enum_offers_status";
  DROP TYPE "site"."enum_posts_status";
  DROP TYPE "site"."enum_jobs_status";`)
}
