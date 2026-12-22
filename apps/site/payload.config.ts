import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildConfig, type CollectionConfig, type GlobalConfig } from 'payload';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { lexicalEditor } from '@payloadcms/richtext-lexical';
import { vi } from '@payloadcms/translations/languages/vi';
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
const siteURL = process.env.SITE_URL || '';

/**
 * Payload chỉ nhận cookie đăng nhập khi trình duyệt gửi Origin hoặc Sec-Fetch-Site.
 * Trên http://<IP LAN> (không phải https, không phải localhost) trình duyệt không gửi Sec-Fetch-*,
 * nên trang quản trị vừa đăng nhập xong lại quay về màn đăng nhập. Payload luôn thêm serverURL vào danh sách csrf,
 * nên khi chạy http trong mạng nội bộ thì để serverURL rỗng (đường dẫn tương đối) và danh sách csrf rỗng;
 * cookie vẫn SameSite=Lax nên trang web khác không gửi kèm được khi POST.
 * Khi có https (tên miền thật) serverURL = SITE_URL và danh sách csrf giữ nguyên.
 */
const lanHttp = siteURL.startsWith('http://');
const serverURL = lanHttp ? '' : siteURL;

/** Gắn tín hiệu "chưa lưu" cho khung quản trị trong PMS vào màn hình sửa của mọi loại nội dung */
const DIRTY = '/components/admin/pms-bridge#PmsDirty';
const inPms = (c: CollectionConfig): CollectionConfig => ({ ...c, admin: { ...c.admin, components: { ...c.admin?.components, edit: { ...c.admin?.components?.edit, beforeDocumentControls: [DIRTY] } } } });
const globalInPms = (g: GlobalConfig): GlobalConfig => ({ ...g, admin: { ...g.admin, components: { ...g.admin?.components, elements: { ...g.admin?.components?.elements, beforeDocumentControls: [DIRTY] } } } });

/**
 * CMS của website. Dữ liệu nằm trong schema "site" của PostgreSQL (tách khỏi bảng PMS).
 * Phòng trống, giá thật và đặt phòng luôn lấy từ PMS, CMS chỉ giữ nội dung giới thiệu.
 */
export default buildConfig({
  serverURL,
  csrf: [],
  secret: process.env.PAYLOAD_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-only-payload-secret-change-me'),
  admin: { user: Users.slug, meta: { titleSuffix: ' · Le Collection CMS' }, importMap: { baseDir: dirname }, components: { providers: ['/components/admin/pms-bridge#PmsActivity'] } },
  // Giao diện trang quản trị chỉ tiếng Việt (không theo ngôn ngữ trình duyệt)
  i18n: { supportedLanguages: { vi }, fallbackLanguage: 'vi' },
  collections: [Properties, RoomTypes, Treatments, Pages, Offers, Posts, Jobs, Media, Users].map(inPms),
  globals: [SiteSettings].map(globalInPms),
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
