import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * Phase 80: kiểm tra kiến trúc tự động (fitness functions). Không cần CSDL.
 * 1. Đồ thị import giữa các NestJS module (imports: [...]) không có vòng.
 * 2. Vòng phụ thuộc giữa các thư mục nghiệp vụ (import file trực tiếp) không tăng thêm: danh sách dưới đây là nợ kỹ thuật đã biết.
 * 3. Hạ tầng (prisma, redis) không import thư mục nghiệp vụ.
 * 4. Mọi service ghi tiền (sổ cái, dòng folio, thanh toán) phải tiêm AuditService (trừ LedgerService là lớp ghi sổ gốc,
 *    nơi gọi nó đã ghi nhật ký).
 * 5. Route không khai @Allow mặc định chỉ ADMIN: mọi controller mới phải import Allow hoặc ghi rõ là chỉ ADMIN.
 */
const SRC = resolve(__dirname, '../src');
const files: string[] = [];
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.ts')) files.push(p);
  }
};
walk(SRC);
const read = (f: string) => readFileSync(f, 'utf8');
const top = (p: string) => relative(SRC, p).split('/')[0];
const INFRA = ['common', 'prisma', 'auth', 'redis', 'realtime', 'integrations', 'jobs'];

function cycles(edges: Map<string, Set<string>>): string[] {
  const out: string[] = [];
  const state = new Map<string, number>();
  const stack: string[] = [];
  const dfs = (n: string) => {
    state.set(n, 1);
    stack.push(n);
    for (const m of edges.get(n) ?? []) {
      if (state.get(m) === 1) out.push([...stack.slice(stack.indexOf(m)), m].join(' > '));
      else if (!state.get(m)) dfs(m);
    }
    stack.pop();
    state.set(n, 2);
  };
  for (const n of [...edges.keys()].sort()) if (!state.get(n)) dfs(n);
  return out;
}

/** Vòng thư mục đã có trước Phase 80 (sửa dần; không thêm vòng mới) */
const KNOWN_DIR_CYCLES = ['accounting > finance > accounting', 'ar > folio > ar', 'folio > vouchers > folio', 'reservations > revenue > reservations', 'mice > sales > mice'];

describe('Kiến trúc (Phase 80)', () => {
  it('NestJS module không import vòng', () => {
    const mods = new Map<string, string>();
    for (const f of files.filter((x) => x.endsWith('.module.ts'))) for (const m of read(f).matchAll(/export class (\w+Module)/g)) mods.set(m[1], f);
    const edges = new Map<string, Set<string>>();
    for (const [name, f] of mods) {
      const s = read(f);
      expect(s).not.toMatch(/forwardRef\(/); // forwardRef = đang che một vòng
      const im = s.match(/imports:\s*\[([^\]]*)\]/)?.[1] ?? '';
      edges.set(name, new Set(im.split(',').map((x) => x.trim()).filter((x) => mods.has(x))));
    }
    expect(mods.size).toBeGreaterThan(40);
    expect(cycles(edges)).toEqual([]);
  });

  it('vòng phụ thuộc giữa thư mục nghiệp vụ không tăng; hạ tầng không import nghiệp vụ', () => {
    const edges = new Map<string, Set<string>>();
    const infraBad: string[] = [];
    for (const f of files) {
      const a = top(f);
      for (const m of read(f).matchAll(/from '(\.[^']+)'/g)) {
        const t = top(resolve(dirname(f), m[1]));
        if (t === a || t.endsWith('.ts') || t.startsWith('..')) continue;
        if (['prisma', 'redis'].includes(a) && !INFRA.includes(t)) infraBad.push(`${relative(SRC, f)} -> ${t}`);
        if (INFRA.includes(t) || INFRA.includes(a)) continue;
        if (!edges.has(a)) edges.set(a, new Set());
        edges.get(a)!.add(t);
      }
    }
    expect(infraBad).toEqual([]);
    const norm = (c: string) => {
      const parts = c.split(' > ').slice(0, -1);
      const k = parts.indexOf([...parts].sort()[0]);
      const r = [...parts.slice(k), ...parts.slice(0, k)];
      return [...r, r[0]].join(' > ');
    };
    const found = [...new Set(cycles(edges).map(norm))].sort();
    const fresh = found.filter((c) => !KNOWN_DIR_CYCLES.includes(c));
    expect(fresh).toEqual([]);
  });

  it('service ghi tiền phải tiêm AuditService', () => {
    const WRITES = /\.postTx\(|glEntry\.create|folioLine\.create|payment\.create\(|payment\.update\(/;
    const missing = files
      .filter((f) => f.endsWith('.service.ts') && !f.endsWith('accounting/ledger.service.ts'))
      .filter((f) => WRITES.test(read(f)))
      .filter((f) => !/constructor\([^)]*AuditService/s.test(read(f)))
      .map((f) => relative(SRC, f));
    expect(missing).toEqual([]);
  });

  it('controller dùng chốt phân quyền chung (không tự tắt AuthGuard)', () => {
    const bad = files.filter((f) => f.endsWith('.controller.ts')).filter((f) => /@UseGuards\(|SkipAuth|APP_GUARD/.test(read(f))).map((f) => relative(SRC, f));
    expect(bad).toEqual([]);
  });
});
