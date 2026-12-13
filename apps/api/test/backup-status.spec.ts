import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { judgeBackup, readBackupStatus } from '../src/integration-health/backup-status';
import { IntegrationHealthService } from '../src/integration-health/integration-health.service';
import { makeApp } from './helpers';

/** Sao lưu 3-2-1: đọc trạng thái container backup / offsite, chấm theo độ mới, báo quản trị khi lỗi (một lần mỗi ngày mỗi việc). */
describe('Trạng thái sao lưu 3-2-1', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => {
    ctx = await makeApp();
  });
  afterAll(async () => ctx.app.close());

  const now = new Date('2026-12-14T03:00:00Z');
  const h = (n: number) => new Date(now.getTime() - n * 3_600_000).toISOString();
  const write = (dir: string, job: string, v: Record<string, unknown>) => writeFileSync(join(dir, `${job}.json`), JSON.stringify({ job, level: 'error', ...v }));

  it('chấm từng việc: mới và được = OK, lỗi = DOWN, quá hạn = DOWN, PITR tắt = nhắc, thiếu bản ngoài máy = nhắc', () => {
    expect(judgeBackup('backup', { ok: true, at: h(5), detail: 'x.dump' }, now).status).toBe('OK');
    expect(judgeBackup('backup', { ok: true, at: h(30) }, now)).toMatchObject({ status: 'DOWN', detail: expect.stringContaining('Quá hạn') });
    expect(judgeBackup('backup', { ok: false, at: h(1), detail: 'pg_dump lỗi' }, now).status).toBe('DOWN');
    expect(judgeBackup('pitr', { ok: false, level: 'warn', at: h(0.1) }, now).status).toBe('WARN');
    expect(judgeBackup('pitr', { ok: true, at: h(5) }, now).status).toBe('WARN'); // container backup không còn ghi
    expect(judgeBackup('offsite', null, now, undefined, true).status).toBe('WARN');
    expect(judgeBackup('offsite', null, now, undefined, false).status).toBe('NOT_CONFIGURED');
    expect(judgeBackup('offsite', { ok: true, at: h(4) }, now).status).toBe('DOWN');
  });

  it('không có thư mục trạng thái: không cấu hình, không báo gì', async () => {
    expect(await readBackupStatus(undefined, now)).toEqual({ configured: false, items: [] });
    expect(await readBackupStatus('/khong/co/thu/muc', now)).toEqual({ configured: false, items: [] });
  });

  it('sao lưu lỗi: một cảnh báo BACKUP_FAILURE mỗi ngày mỗi việc; PITR tắt chỉ hiện, không báo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-backup-status-'));
    write(dir, 'backup', { ok: false, at: h(1), detail: 'pg_dump lỗi (ổ đầy)' });
    write(dir, 'pitr', { ok: false, level: 'warn', at: h(0.2), detail: 'PITR đang tắt' });
    write(dir, 'offsite', { ok: true, at: h(1), detail: '12 bản ngoài máy' });
    const r = await readBackupStatus(dir, now);
    expect(r.items.map((x) => [x.job, x.status])).toEqual([['backup', 'DOWN'], ['pitr', 'WARN'], ['offsite', 'OK']]);
    const svc = ctx.app.get(IntegrationHealthService);
    expect(await svc.checkBackups(now, dir)).toBe(1);
    expect(await svc.checkBackups(now, dir)).toBe(0); // đã báo hôm nay
    const alerts = await ctx.prisma.securityAlert.findMany({ where: { kind: 'BACKUP_FAILURE' } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ severity: 'CRITICAL', dedupeKey: 'backup:backup:2026-12-14' });
    expect(alerts[0].title).toContain('ổ đầy');
    // hôm sau vẫn lỗi: báo lại
    expect(await svc.checkBackups(new Date('2026-12-15T01:00:00Z'), dir)).toBeGreaterThanOrEqual(1);
  });
});
