import { Prisma, decryptPii, encryptPii, idBlindIndex } from '@lc/db';

/**
 * Mã hoá số giấy tờ của khách ngay trong PrismaService, để mọi chỗ ghi / đọc qua Prisma đều đi qua một cửa:
 * - Ghi guests.id_number, stay_occupants.id_number: mã hoá AES-256-GCM và đặt id_number_norm = chỉ mục mù.
 * - Lọc `where: { idNumber: '...' }` (bằng): đổi thành lọc theo chỉ mục mù.
 * - Đọc (kể cả lồng trong include / select của bảng khác): trả số đã giải mã.
 * Ghi lồng qua quan hệ (reservation.create({ occupants: { create } })) và SQL thô KHÔNG đi qua đây; CSDL chặn bằng ràng buộc
 * *_id_number_encrypted_chk nên ghi chữ thường sẽ lỗi ngay. Xem docs/PII_ENCRYPTION.md.
 */
const WRITE_DATA_OPS = new Set(['create', 'update', 'createMany', 'createManyAndReturn', 'updateMany', 'updateManyAndReturn']);

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

/** Đổi idNumber trong một khối data. `set` của Prisma cũng được xử lý. */
export function encryptIdData(data: unknown): void {
  if (Array.isArray(data)) {
    for (const d of data) encryptIdData(d);
    return;
  }
  if (!isRec(data) || !('idNumber' in data)) return;
  let v = data.idNumber;
  if (isRec(v) && 'set' in v) v = v.set;
  if (v === undefined) return;
  if (v === null || v === '') {
    data.idNumber = null;
    data.idNumberNorm = null;
    return;
  }
  if (typeof v !== 'string') return;
  data.idNumber = encryptPii(v);
  // giá trị đã mã hoá sẵn (chép từ dòng khác) thì giữ chỉ mục người gọi đưa vào nếu có
  data.idNumberNorm = v.startsWith('pii1:') ? (data.idNumberNorm ?? idBlindIndex(decryptPii(v))) : idBlindIndex(v);
}

/** Đổi điều kiện lọc bằng trên idNumber thành lọc theo chỉ mục mù (cả trong AND / OR / NOT). */
export function rewriteIdWhere(where: unknown): void {
  if (Array.isArray(where)) {
    for (const w of where) rewriteIdWhere(w);
    return;
  }
  if (!isRec(where)) return;
  for (const k of ['AND', 'OR', 'NOT']) if (k in where) rewriteIdWhere(where[k]);
  if (!('idNumber' in where)) return;
  const v = where.idNumber;
  const eq = typeof v === 'string' ? v : isRec(v) && typeof v.equals === 'string' && Object.keys(v).length === 1 ? (v.equals as string) : undefined;
  if (eq !== undefined) {
    delete where.idNumber;
    where.idNumberNorm = idBlindIndex(eq) ?? '__none__';
    return;
  }
  if (v === null || (isRec(v) && Object.keys(v).every((x) => (x === 'not' || x === 'equals') && (v[x] === null)))) return;
  throw new Error('Không lọc được số giấy tờ đã mã hoá theo kiểu này (chỉ hỗ trợ bằng, null / khác null)');
}

function transformArgs(operation: string, args: unknown) {
  if (!isRec(args)) return;
  if (WRITE_DATA_OPS.has(operation)) encryptIdData(args.data);
  if (operation === 'upsert') {
    encryptIdData(args.create);
    encryptIdData(args.update);
  }
  if ('where' in args) rewriteIdWhere(args.where);
}

const decryptField = { needs: { idNumber: true }, compute: (r: { idNumber: string | null }) => decryptPii(r.idNumber) } as const;

export const piiExtension = Prisma.defineExtension({
  name: 'guest-pii',
  query: {
    guest: {
      $allOperations({ operation, args, query }) {
        transformArgs(operation, args);
        return query(args);
      },
    },
    stayOccupant: {
      $allOperations({ operation, args, query }) {
        transformArgs(operation, args);
        return query(args);
      },
    },
  },
  result: {
    guest: { idNumber: decryptField },
    stayOccupant: { idNumber: decryptField },
  },
});
