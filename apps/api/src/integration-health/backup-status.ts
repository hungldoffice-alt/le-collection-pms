import { promises as fs } from 'node:fs';
import { join } from 'node:path';

/**
 * Trạng thái sao lưu 3-2-1 do container backup / offsite ghi ra BACKUP_STATUS_DIR (deploy/backup/backup.sh, offsite.sh):
 * mỗi việc một tệp <việc>.json {job, ok, level, at, detail}. API chỉ đọc, chấm trạng thái theo độ mới, hiện trên trang
 * Sức khoẻ kết nối và báo quản trị khi DOWN (integration-health.service.ts). Xem docs/BACKUP_3-2-1.md.
 */
export type BackupJob = 'backup' | 'pitr' | 'offsite';
export type BackupHealth = 'OK' | 'WARN' | 'DOWN' | 'NOT_CONFIGURED';

export interface BackupItem {
  job: BackupJob;
  label: string;
  status: BackupHealth;
  at: string | null;
  ageHours: number | null;
  detail: string;
}

export const BACKUP_LABEL: Record<BackupJob, string> = {
  backup: 'Sao lưu hằng ngày',
  pitr: 'Khôi phục theo thời điểm (PITR)',
  offsite: 'Bản sao ngoài máy (mã hoá)',
};

const num = (env: NodeJS.ProcessEnv, k: string, d: number) => {
  const v = Number(env[k]);
  return Number.isFinite(v) && v > 0 ? v : d;
};

export function backupLimits(env: NodeJS.ProcessEnv = process.env) {
  return { backupHours: num(env, 'BACKUP_MAX_AGE_HOURS', 26), offsiteHours: num(env, 'OFFSITE_MAX_AGE_HOURS', 3), pitrHours: 2 };
}

interface RawStatus {
  ok?: boolean;
  level?: string;
  at?: string;
  detail?: string;
}

/** Chấm một việc từ nội dung tệp (null = chưa có tệp) */
export function judgeBackup(job: BackupJob, raw: RawStatus | null, now: Date, lim = backupLimits(), backupSeen = true): BackupItem {
  const base = { job, label: BACKUP_LABEL[job] };
  if (!raw) {
    if (job === 'backup') return { ...base, status: 'WARN', at: null, ageHours: null, detail: 'Chưa có lần sao lưu nào ghi trạng thái (container backup chưa chạy bản mới)' };
    if (job === 'offsite') return { ...base, status: backupSeen ? 'WARN' : 'NOT_CONFIGURED', at: null, ageHours: null, detail: 'Chưa có bản sao ngoài máy: mới có 2 trong 3 bản của quy tắc 3-2-1' };
    return { ...base, status: 'NOT_CONFIGURED', at: null, ageHours: null, detail: 'Chưa có trạng thái' };
  }
  const at = raw.at && !Number.isNaN(Date.parse(raw.at)) ? raw.at : null;
  const ageHours = at ? Math.round(((now.getTime() - Date.parse(at)) / 3_600_000) * 10) / 10 : null;
  const detail = String(raw.detail ?? '').slice(0, 300);
  if (raw.ok === false) return { ...base, status: raw.level === 'warn' ? 'WARN' : 'DOWN', at, ageHours, detail };
  const max = job === 'backup' ? lim.backupHours : job === 'offsite' ? lim.offsiteHours : lim.pitrHours;
  if (ageHours == null || ageHours > max) {
    const stale = `Quá hạn: lần ghi gần nhất ${ageHours == null ? 'không rõ' : `${ageHours} giờ trước`} (giới hạn ${max} giờ)`;
    return { ...base, status: job === 'pitr' ? 'WARN' : 'DOWN', at, ageHours, detail: `${stale}. ${detail}`.trim() };
  }
  return { ...base, status: 'OK', at, ageHours, detail };
}

/** Đọc thư mục trạng thái. Không đặt BACKUP_STATUS_DIR hoặc thư mục không có: không cấu hình (máy dev, test). */
export async function readBackupStatus(dir = process.env.BACKUP_STATUS_DIR, now = new Date(), lim = backupLimits()): Promise<{ configured: boolean; items: BackupItem[] }> {
  if (!dir) return { configured: false, items: [] };
  try {
    await fs.access(dir);
  } catch {
    return { configured: false, items: [] };
  }
  const read = async (job: BackupJob): Promise<RawStatus | null> => {
    try {
      return JSON.parse(await fs.readFile(join(dir, `${job}.json`), 'utf8')) as RawStatus;
    } catch {
      return null;
    }
  };
  const [b, p, o] = await Promise.all([read('backup'), read('pitr'), read('offsite')]);
  return { configured: true, items: [judgeBackup('backup', b, now, lim), judgeBackup('pitr', p, now, lim), judgeBackup('offsite', o, now, lim, !!b)] };
}
