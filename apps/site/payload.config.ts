import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildConfig } from 'payload';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { lexicalEditor } from '@payloadcms/richtext-lexical';
import { Users } from './collections/Users';
import { Media } from './collections/Media';
import { Properties } from './collections/Properties';
import { RoomTypes } from './collections/RoomTypes';
import { Treatments } from './collections/Treatments';
import { Pages } from './collections/Pages';
import { Offers } from './collections/Offers';
import { Posts } from './collections/Posts';
import { Jobs } from './collections/Jobs';
import { SiteSettings } from './globals/SiteSettings';
import { LOCALES, DEFAULT_LOCALE } from './lib/locales';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * CMS của website. Dữ liệu nằm trong schema "site" của PostgreSQL (tách khỏi bảng PMS).
 * Phòng trống, giá thật và đặt phòng luôn lấy từ PMS, CMS chỉ giữ nội dung giới thiệu.
 */
export default buildConfig({
  serverURL: process.env.SITE_URL || '',
  secret: process.env.PAYLOAD_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-only-payload-secret-change-me'),
  admin: { user: Users.slug, meta: { titleSuffix: ' · Le Collection CMS' }, importMap: { baseDir: dirname } },
  collections: [Properties, RoomTypes, Treatments, Pages, Offers, Posts, Jobs, Media, Users],
  globals: [SiteSettings],
  localization: {
    locales: LOCALES.map((code) => ({ code, label: { vi: 'Tiếng Việt', en: 'English', ko: '한국어', zh: '中文' }[code] })),
    defaultLocale: DEFAULT_LOCALE,
    fallback: true,
  },
  editor: lexicalEditor(),
  db: postgresAdapter({
    pool: { connectionString: process.env.SITE_DATABASE_URL || process.env.DATABASE_URI || '' },
    schemaName: 'site',
    push: process.env.NODE_ENV !== 'production',
    migrationDir: path.resolve(dirname, 'migrations'),
  }),
  typescript: { outputFile: path.resolve(dirname, 'payload-types.ts') },
  telemetry: false,
});
