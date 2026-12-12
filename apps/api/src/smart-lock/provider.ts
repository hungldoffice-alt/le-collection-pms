/**
 * Phase 31: giao diện nối hệ thống khoá cửa (thẻ từ, mã PIN, khoá điện thoại).
 * Chưa chọn hãng khoá: mặc định NoopLockProvider (chỉ ghi nhận trên PMS, không gửi lệnh ra khoá).
 * Khi tích hợp hãng thật: viết lớp mới cài SmartLockProvider, đăng ký theo SMART_LOCK_PROVIDER.
 * Yêu cầu với lớp thật: idempotent (gọi lại không tạo thẻ thứ hai), trả lời nhanh (< 2 giây), không lưu mã PIN rõ trong externalRef.
 */
export interface IssueRequest {
  propertyId: string;
  roomNumber: string;
  reservationCode: string;
  validFrom: Date;
  validUntil: Date;
}
export interface SmartLockProvider {
  readonly name: string;
  issue(req: IssueRequest): Promise<{ externalRef: string | null }>;
  revoke(req: { propertyId: string; roomNumber: string; externalRef: string | null }): Promise<void>;
}

export class NoopLockProvider implements SmartLockProvider {
  readonly name = 'NONE';
  async issue() {
    return { externalRef: null };
  }
  async revoke() {
    return;
  }
}

export const SMART_LOCK_PROVIDER = Symbol('SMART_LOCK_PROVIDER');

export function lockProviderFromEnv(): SmartLockProvider {
  const name = (process.env.SMART_LOCK_PROVIDER ?? 'none').toLowerCase();
  if (name === 'none' || name === '') return new NoopLockProvider();
  throw new Error(`SMART_LOCK_PROVIDER=${name} chưa được hỗ trợ (chỉ có "none")`);
}
