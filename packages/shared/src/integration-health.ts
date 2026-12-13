/**
 * Phase 132: sức khoẻ các kết nối ngoài. Mỗi kết nối có: lần thành công gần nhất, độ trễ hàng đợi, tỷ lệ lỗi 24 giờ.
 * Trễ quá INTEGRATION_LAG_MINUTES (mặc định 5) thì tự chạy lại có giới hạn; hỏng kéo dài thì báo quản trị.
 */
export const CONNECTORS = ['EINVOICE', 'OUTBOUND_WEBHOOKS', 'VIETQR_GATEWAY', 'SMART_LOCK', 'RESIDENCE_ASM', 'OTA_CHANNEL'] as const;
export type ConnectorCode = (typeof CONNECTORS)[number];
export const CONNECTOR_LABEL: Record<ConnectorCode, string> = {
  EINVOICE: 'Hoá đơn điện tử',
  OUTBOUND_WEBHOOKS: 'Bản tin gửi ra ngoài (webhook)',
  VIETQR_GATEWAY: 'Cổng báo có VietQR (SePay, Casso)',
  SMART_LOCK: 'Khoá thông minh',
  RESIDENCE_ASM: 'Khai báo tạm trú (ASM)',
  OTA_CHANNEL: 'Kênh OTA (OneCMS)',
};
/** Kết nối có hàng đợi trong PMS, tự chạy lại được */
export const RESYNC_CONNECTORS: readonly ConnectorCode[] = ['EINVOICE', 'OUTBOUND_WEBHOOKS'];

export type HealthStatus = 'OK' | 'DEGRADED' | 'DOWN' | 'NOT_CONFIGURED';
export const HEALTH_LABEL: Record<HealthStatus, string> = { OK: 'Ổn định', DEGRADED: 'Chậm, có lỗi', DOWN: 'Ngừng', NOT_CONFIGURED: 'Chưa kết nối' };

export interface HealthLimits {
  lagMinutes: number;
  /** tỷ lệ lỗi (%) coi là chậm, có lỗi */
  degradedFailPct: number;
  /** tỷ lệ lỗi (%) coi là ngừng */
  downFailPct: number;
  /** trễ hàng đợi (phút) coi là ngừng */
  downLagMinutes: number;
  escalateMinutes: number;
  resyncMax: number;
}

export function healthLimits(env: Record<string, string | undefined> = {}): HealthLimits {
  const n = (k: string, d: number, min: number, max: number) => {
    const v = Number(env[k] ?? d);
    return Number.isFinite(v) && v >= min && v <= max ? v : d;
  };
  const lag = n('INTEGRATION_LAG_MINUTES', 5, 1, 1440);
  return { lagMinutes: lag, degradedFailPct: 10, downFailPct: 50, downLagMinutes: Math.max(lag * 6, 30), escalateMinutes: n('INTEGRATION_ESCALATE_MINUTES', 30, 5, 1440), resyncMax: Math.floor(n('INTEGRATION_RESYNC_MAX', 20, 1, 500)) };
}

export const failureRatePct = (ok: number, failed: number) => (ok + failed > 0 ? Math.round((failed * 1000) / (ok + failed)) / 10 : null);

export interface ConnectorSample {
  configured: boolean;
  /** độ trễ của việc cũ nhất đang chờ (phút); null = không có gì chờ */
  lagMinutes: number | null;
  ok24h: number;
  failed24h: number;
}

export function connectorStatus(s: ConnectorSample, lim: HealthLimits): HealthStatus {
  if (!s.configured) return 'NOT_CONFIGURED';
  const rate = failureRatePct(s.ok24h, s.failed24h);
  if ((s.lagMinutes ?? 0) >= lim.downLagMinutes || (rate !== null && rate >= lim.downFailPct && s.failed24h >= 3)) return 'DOWN';
  if ((s.lagMinutes ?? 0) > lim.lagMinutes || (rate !== null && rate >= lim.degradedFailPct && s.failed24h >= 1)) return 'DEGRADED';
  return 'OK';
}

/** Có cần chạy lại không: kết nối có hàng đợi, trễ quá ngưỡng */
export const needsResync = (c: ConnectorCode, lagMinutes: number | null, lim: HealthLimits) => RESYNC_CONNECTORS.includes(c) && lagMinutes !== null && lagMinutes > lim.lagMinutes;

/** Sự cố mở quá ngưỡng (phút) mà chưa báo thì báo quản trị */
export const shouldEscalate = (openedAt: Date, escalatedAt: Date | null, now: Date, lim: HealthLimits) => !escalatedAt && now.getTime() - openedAt.getTime() >= lim.escalateMinutes * 60_000;

export const minutesSince = (d: Date | null | undefined, now: Date) => (d ? Math.max(0, Math.floor((now.getTime() - d.getTime()) / 60_000)) : null);
