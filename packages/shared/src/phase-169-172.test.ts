import { describe, expect, it } from 'vitest';
import {
  certStatus, certValidOn, closeBlockers, defaultExpiry, drillState, latestCert, ltifr, ppeState, requiredCertKinds, requiredDuties, requiredPpeFor, sdsReviewDue, shiftOverlapsWindow, statutoryPeriod,
} from './hse';
import { CONFIRM_RULES } from './confirm';
import { PERMISSIONS, POSITION_TEMPLATES, roleDefaultPerms } from './permissions';

describe('Phase 169: giấy khám sức khoẻ, tập huấn ATTP', () => {
  it('giấy bắt buộc theo bộ phận', () => {
    expect(requiredCertKinds('kitchen')).toEqual(['HEALTH_CHECK', 'FOOD_SAFETY']);
    expect(requiredCertKinds('PLANT')).toEqual(['HEALTH_CHECK', 'FOOD_SAFETY']);
    expect(requiredCertKinds('SPA')).toEqual(['HEALTH_CHECK']);
    expect(requiredCertKinds('FO')).toEqual([]);
  });
  it('hạn mặc định: khám sức khoẻ 12 tháng, ATTP 36 tháng, chứng chỉ an toàn phải ghi hạn', () => {
    expect(defaultExpiry('HEALTH_CHECK', '2026-03-15')).toBe('2027-03-14');
    expect(defaultExpiry('HEALTH_CHECK', '2024-02-29')).toBe('2025-02-27');
    expect(defaultExpiry('FOOD_SAFETY', '2026-01-31')).toBe('2029-01-30');
    expect(defaultExpiry('LIFEGUARD', '2026-01-31')).toBeNull();
  });
  it('trạng thái: còn hạn, sắp hết (30 ngày), hết hạn, chưa có, chưa đủ sức khoẻ; giấy mới nhất chưa thu hồi', () => {
    const c = (issuedOn: string, expiresOn: string | null, extra: object = {}) => ({ kind: 'HEALTH_CHECK', issuedOn, expiresOn, result: 'FIT', ...extra });
    expect(certStatus(null, '2026-12-13')).toBe('MISSING');
    expect(certStatus(c('2026-06-01', '2027-05-31'), '2026-12-13')).toBe('VALID');
    expect(certStatus(c('2026-01-01', '2027-01-10'), '2026-12-13')).toBe('EXPIRING');
    expect(certStatus(c('2025-01-01', '2026-12-12'), '2026-12-13')).toBe('EXPIRED');
    expect(certStatus(c('2026-06-01', '2027-05-31', { result: 'UNFIT' }), '2026-12-13')).toBe('UNFIT');
    const list = [c('2025-01-01', '2025-12-31'), c('2026-10-01', '2027-09-30', { revokedAt: new Date() }), c('2026-06-01', '2027-05-31')];
    expect(latestCert(list, 'HEALTH_CHECK')?.issuedOn).toBe('2026-06-01');
    expect(certValidOn(c('2026-06-01', '2026-12-13'), '2026-12-14')).toBe(false);
    expect(certValidOn(c('2026-06-01', '2026-12-14'), '2026-12-14')).toBe(true);
  });
});

describe('Phase 170: người trực an toàn theo ca, diễn tập', () => {
  it('ca giao khung giờ, kể cả ca qua nửa đêm', () => {
    const win = { start: '06:00', end: '19:00' };
    expect(shiftOverlapsWindow({ startTime: '06:00', endTime: '14:00' }, win)).toBe(true);
    expect(shiftOverlapsWindow({ startTime: '22:00', endTime: '06:00' }, win)).toBe(false);
    expect(shiftOverlapsWindow({ startTime: '18:00', endTime: '02:00' }, win)).toBe(true);
    expect(shiftOverlapsWindow({ startTime: '22:00', endTime: '06:00' }, { start: null, end: null })).toBe(true);
    expect(shiftOverlapsWindow({ startTime: '10:00', endTime: '12:00' }, { start: '20:00', end: '11:00' })).toBe(true);
  });
  it('diễn tập: chưa có, đúng hạn, sắp đến hạn, quá hạn', () => {
    expect(drillState(null, '2026-12-13', 12).state).toBe('NEVER');
    expect(drillState('2026-06-01', '2026-12-13', 12)).toEqual({ state: 'OK', dueOn: '2027-06-01' });
    expect(drillState('2026-01-05', '2026-12-13', 12).state).toBe('DUE_SOON');
    expect(drillState('2025-11-30', '2026-12-13', 12).state).toBe('OVERDUE');
  });
});

describe('Phase 171: hoá chất, đồ bảo hộ', () => {
  const sds = [{ areas: ['POOL', 'LAUNDRY'], ppe: ['GOGGLES', 'CHEMICAL_GLOVES'] }, { areas: ['KITCHEN'], ppe: ['APRON'] }];
  it('đồ bảo hộ theo khu của bộ phận', () => {
    expect(requiredPpeFor('ENG', sds)).toEqual(['CHEMICAL_GLOVES', 'GOGGLES']);
    expect(requiredPpeFor('kitchen', sds)).toEqual(['APRON']);
    expect(requiredPpeFor('FO', sds)).toEqual([]);
    expect(requiredPpeFor('HK', sds)).toEqual([]);
  });
  it('hạn thay đồ bảo hộ, hạn xem lại SDS', () => {
    expect(ppeState(null, 'GOGGLES', '2026-12-13').state).toBe('NEVER');
    expect(ppeState('2026-11-20', 'CHEMICAL_GLOVES', '2026-12-13')).toEqual({ state: 'DUE_SOON', dueOn: '2026-12-20' });
    expect(ppeState('2026-10-01', 'CHEMICAL_GLOVES', '2026-12-13').state).toBe('OVERDUE');
    expect(ppeState('2026-10-01', 'GOGGLES', '2026-12-13').state).toBe('OK');
    expect(sdsReviewDue('2023-12-13', '2026-12-13')).toEqual({ due: true, dueOn: '2026-12-13' });
    expect(sdsReviewDue('2024-01-10', '2026-12-13').due).toBe(false);
  });
});

describe('Phase 172: sổ tai nạn lao động', () => {
  const base = { kind: 'INJURY', severity: 'MINOR', injuredCount: 1, daysLost: 0 };
  it('việc theo quy định theo mức độ', () => {
    expect(requiredDuties(base)).toEqual(['FIRST_AID', 'MEDICAL_COSTS', 'INVESTIGATION_MINUTES']);
    expect(requiredDuties({ ...base, daysLost: 3 })).toContain('SALARY_DURING_TREATMENT');
    expect(requiredDuties({ ...base, severity: 'SERIOUS' })).toEqual(['FIRST_AID', 'MEDICAL_COSTS', 'INVESTIGATION_MINUTES', 'SI_CLAIM', 'COMPENSATION']);
    expect(requiredDuties({ ...base, severity: 'SERIOUS', injuredCount: 2 })).toContain('AUTHORITY_NOTIFIED');
    expect(requiredDuties({ ...base, severity: 'FATAL' })).toEqual(['FIRST_AID', 'MEDICAL_COSTS', 'AUTHORITY_NOTIFIED', 'SI_CLAIM', 'COMPENSATION']);
    expect(requiredDuties({ ...base, kind: 'NEAR_MISS', severity: null })).toEqual([]);
  });
  it('điều kiện đóng sổ', () => {
    const i = { ...base, rootCause: 'Sàn ướt không có biển cảnh báo khu bếp', rootCauseCategory: 'ENVIRONMENT', noActionReason: null, checklist: {}, actions: [] as { status: string }[] };
    expect(closeBlockers(i)).toHaveLength(2);
    const done = { doneAt: '2026-12-13T00:00:00Z' };
    const ok = { ...i, actions: [{ status: 'VERIFIED' }], checklist: { FIRST_AID: done, MEDICAL_COSTS: done, INVESTIGATION_MINUTES: done } };
    expect(closeBlockers(ok)).toEqual([]);
    expect(closeBlockers({ ...ok, actions: [{ status: 'DONE' }] })[0]).toContain('chưa được người khác xác nhận');
    expect(closeBlockers({ ...i, kind: 'NEAR_MISS', severity: null, noActionReason: 'Đã có sẵn biển cảnh báo, chỉ nhắc nhân viên' })).toEqual([]);
    expect(closeBlockers({ ...ok, rootCause: 'ngắn' })[0]).toContain('nguyên nhân gốc');
  });
  it('tần suất tai nạn, kỳ báo cáo', () => {
    expect(ltifr(2, 400_000)).toBe(5);
    expect(ltifr(1, 0)).toBeNull();
    expect(statutoryPeriod(2026, 'H1')).toEqual({ from: '2026-01-01', to: '2026-06-30', dueOn: '2026-07-05' });
    expect(statutoryPeriod(2026, 'FY').dueOn).toBe('2027-01-10');
  });
});

describe('Phase 169–172: quyền, xác nhận thao tác', () => {
  it('4 quyền mới có nhật ký, vai trò mặc định, chức danh', () => {
    for (const c of ['HSE.CERT', 'HSE.SAFETY', 'HSE.CHEM', 'HSE.INCIDENT']) expect(PERMISSIONS.find((p) => p.code === c)?.requiresAuditLog).toBe(true);
    expect(roleDefaultPerms('HR')).toEqual(expect.arrayContaining(['HSE.CERT', 'HSE.SAFETY', 'HSE.INCIDENT']));
    expect(roleDefaultPerms('HOUSEKEEPING')).toContain('HSE.CHEM');
    expect(roleDefaultPerms('FRONT_OFFICE')).not.toContain('HSE.INCIDENT');
    const tpl = (code: string) => POSITION_TEMPLATES.find((t) => t.code === code)?.perms ?? [];
    expect(tpl('HR-OFFICER')).toEqual(expect.arrayContaining(['HSE.CERT', 'HSE.SAFETY', 'HSE.INCIDENT']));
    expect(tpl('ENG')).toContain('HSE.CHEM');
    expect(CONFIRM_RULES['hse.incident_close'].level).toBe(2);
    expect(CONFIRM_RULES['hse.cert_revoke'].level).toBe(2);
  });
});
