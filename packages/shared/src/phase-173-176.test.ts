import { describe, expect, it } from 'vitest';
import {
  allocateFreight, claimOutstanding, defaultLiable, delayHours, grams, IN_TRANSIT_STATUSES, isDelayed, packagingPosition, scale4, shipmentEta, splitByQty,
} from './freight';
import { CONFIRM_RULES, MONEY_REASON_ACTIONS } from './confirm';
import { MEDIA_ALLOWED, MEDIA_PRIVATE } from './media';
import { PERMISSIONS, POSITION_TEMPLATES } from './permissions';

describe('Phase 173: gom nhiều đơn mua thành một lô, chia cước', () => {
  it('chia theo phần dư lớn nhất: tổng các phần đúng bằng số tiền', () => {
    const parts = allocateFreight(1_000_000n, [3n, 3n, 3n]);
    expect(parts.reduce((a, b) => a + b, 0n)).toBe(1_000_000n);
    expect(parts).toEqual([333_334n, 333_333n, 333_333n]);
    expect(allocateFreight(100n, [1n, 0n, 1n])).toEqual([50n, 0n, 50n]);
  });
  it('mọi trọng số bằng 0 thì chia đều, danh sách rỗng trả rỗng', () => {
    expect(allocateFreight(10n, [0n, 0n, 0n])).toEqual([4n, 3n, 3n]);
    expect(allocateFreight(10n, [])).toEqual([]);
  });
  it('không nhận số âm', () => {
    expect(() => allocateFreight(-1n, [1n])).toThrow();
    expect(() => allocateFreight(1n, [-1n])).toThrow();
  });
  it('khối lượng kg sang gram, số lượng 4 chữ số lẻ sang số nguyên', () => {
    expect(grams('12.5')).toBe(12_500n);
    expect(grams(0.001)).toBe(1n);
    expect(scale4('1.25')).toBe(12_500n);
    expect(() => scale4('-1')).toThrow();
  });
  it('chia theo khối lượng: lô 2 đơn, kiện nặng chịu nhiều cước hơn', () => {
    const [a, b] = allocateFreight(3_000_000n, [grams('200'), grams('100')]);
    expect(a).toBe(2_000_000n);
    expect(b).toBe(1_000_000n);
  });
});

describe('Phase 174: hàng đi đường, báo trễ', () => {
  it('giờ đến: giờ đã khai, không có thì ngày tàu chạy 14:00 + số ngày đi đường', () => {
    const declared = new Date('2027-01-05T08:00:00Z');
    expect(shipmentEta(declared, '2027-01-01', 3)).toBe(declared);
    expect(shipmentEta(null, '2027-01-01', 3)?.toISOString()).toBe('2027-01-04T07:00:00.000Z');
    expect(shipmentEta(null, null, 3)).toBeNull();
  });
  it('trễ khi quá giờ đến + thời gian chờ và chưa cập cảng', () => {
    const eta = new Date('2027-01-04T07:00:00Z');
    expect(isDelayed(eta, null, new Date('2027-01-04T18:00:00Z'), 12)).toBe(false);
    expect(isDelayed(eta, null, new Date('2027-01-04T19:30:00Z'), 12)).toBe(true);
    expect(isDelayed(eta, new Date('2027-01-05T00:00:00Z'), new Date('2027-01-06T00:00:00Z'), 12)).toBe(false);
    expect(isDelayed(null, null, new Date(), 0)).toBe(false);
  });
  it('số giờ trễ tính đến lúc cập cảng nếu đã cập', () => {
    const eta = new Date('2027-01-04T07:00:00Z');
    expect(delayHours(eta, new Date('2027-01-04T17:30:00Z'), new Date('2027-01-09T00:00:00Z'))).toBe(10);
    expect(delayHours(eta, null, new Date('2027-01-04T06:00:00Z'))).toBe(0);
  });
  it('trạng thái đang đi đường: đã chạy và đã cập cảng chưa dỡ', () => {
    expect([...IN_TRANSIT_STATUSES]).toEqual(['DEPARTED', 'ARRIVED']);
  });
});

describe('Phase 175: hàng thiếu, hỏng khi dỡ', () => {
  it('chia giá trị dòng theo số đủ / thiếu / hỏng, tổng không lệch đồng nào', () => {
    const parts = splitByQty(1_000_001n, ['7', '2', '1']);
    expect(parts.reduce((a, b) => a + b, 0n)).toBe(1_000_001n);
    expect(parts[0]).toBe(700_001n);
    expect(splitByQty(500n, ['1.5', '0', '0.5'])).toEqual([375n, 0n, 125n]);
  });
  it('mặc định bên chịu: thiếu là nhà cung cấp, hỏng là nhà xe', () => {
    expect(defaultLiable('SHORT_SHIPPED')).toBe('SUPPLIER');
    expect(defaultLiable('TRANSIT_DAMAGED')).toBe('CARRIER');
  });
  it('còn phải thu = số đòi − đã tất toán', () => {
    expect(claimOutstanding(900_000n, [{ amount: 400_000n }, { amount: 100_000n }])).toBe(400_000n);
    expect(claimOutstanding(900_000n, [])).toBe(900_000n);
  });
  it('ảnh dỡ hàng là loại riêng, không công khai, chỉ nhận ảnh', () => {
    expect(MEDIA_PRIVATE).toContain('FREIGHT');
    expect(MEDIA_ALLOWED.FREIGHT).not.toContain('application/pdf');
  });
});

describe('Phase 176: vỏ bao bì ký quỹ', () => {
  it('đang giữ = nhận − gửi trả − mất; đang trên đường trả = gửi trả − hoàn − từ chối', () => {
    const p = packagingPosition([
      { kind: 'RECEIVED', qty: 10, moveDate: '2027-01-01' },
      { kind: 'RECEIVED', qty: 5, moveDate: '2027-02-01' },
      { kind: 'RETURN_SENT', qty: 8, moveDate: '2027-02-10' },
      { kind: 'CREDITED', qty: 6, moveDate: '2027-03-01' },
      { kind: 'REJECTED', qty: 1, moveDate: '2027-03-01' },
      { kind: 'LOST', qty: 1, moveDate: '2027-03-02' },
    ]);
    expect(p).toMatchObject({ received: 15, returned: 8, credited: 6, rejected: 1, lost: 1, onHand: 6, inReturn: 1 });
  });
  it('vỏ giữ lâu nhất theo nhập trước trả trước', () => {
    expect(packagingPosition([{ kind: 'RECEIVED', qty: 10, moveDate: '2027-01-01' }, { kind: 'RECEIVED', qty: 5, moveDate: '2027-02-01' }]).oldestHeld).toBe('2027-01-01');
    expect(packagingPosition([{ kind: 'RECEIVED', qty: 10, moveDate: '2027-01-01' }, { kind: 'RECEIVED', qty: 5, moveDate: '2027-02-01' }, { kind: 'RETURN_SENT', qty: 10, moveDate: '2027-02-05' }]).oldestHeld).toBe('2027-02-01');
    expect(packagingPosition([{ kind: 'RECEIVED', qty: 3, moveDate: '2027-01-01' }, { kind: 'LOST', qty: 3, moveDate: '2027-01-09' }]).oldestHeld).toBeNull();
  });
});

describe('Phase 173-176: quyền, xác nhận', () => {
  it('quyền mới: lô hàng, phiếu đòi tiền (nhạy cảm), vỏ bao bì', () => {
    const byCode = new Map(PERMISSIONS.map((p) => [p.code, p]));
    for (const c of ['PC.FREIGHT', 'PC.FREIGHT.CLAIM', 'IV.PACKAGING', 'IV.PACKAGING.SETTLE']) expect(byCode.has(c)).toBe(true);
    expect(byCode.get('PC.FREIGHT.CLAIM')?.sensitive).toBe(true);
    expect(byCode.get('IV.PACKAGING')?.roles).toContain('STOREKEEPER');
    expect(byCode.get('IV.PACKAGING.SETTLE')?.roles).not.toContain('STOREKEEPER');
  });
  it('mẫu chức danh: thu mua có lô hàng, thủ kho có vỏ bao bì', () => {
    const t = new Map(POSITION_TEMPLATES.map((p) => [p.code, p]));
    expect(t.get('PUR')?.perms).toContain('PC.FREIGHT');
    expect(t.get('STORE')?.perms).toContain('IV.PACKAGING');
  });
  it('xoá phiếu đòi tiền và ghi mất vỏ cần lý do 10 ký tự', () => {
    expect(CONFIRM_RULES['pc.freight_claim_writeoff'].level).toBe(2);
    expect(CONFIRM_RULES['iv.packaging_loss'].level).toBe(2);
    expect(MONEY_REASON_ACTIONS).toContain('pc.freight_claim_writeoff');
    expect(MONEY_REASON_ACTIONS).toContain('iv.packaging_loss');
    expect(CONFIRM_RULES['pc.freight_eta'].level).toBe(2);
  });
});
