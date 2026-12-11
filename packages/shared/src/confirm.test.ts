import { describe, expect, it } from 'vitest';
import { CONFIRM_RULES, confirmLevel } from './confirm';

describe('confirm policy', () => {
  it('classifies key actions', () => {
    expect(confirmLevel('fo.checkin')).toBe(1);
    expect(confirmLevel('pos.void')).toBe(2);
    expect(confirmLevel('fo.night_audit')).toBe(3);
    expect(confirmLevel('einv.issue')).toBe(3);
  });
  it('every rule has a label and a valid level', () => {
    for (const [k, r] of Object.entries(CONFIRM_RULES)) {
      expect(r.label.length, k).toBeGreaterThan(0);
      expect([1, 2, 3]).toContain(r.level);
    }
  });
});
