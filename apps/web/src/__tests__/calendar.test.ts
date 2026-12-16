import { DateTime } from 'luxon';
import { describe, expect, it } from 'vitest';
import { monthGrid } from '@/pages/Calendar';

describe('monthGrid', () => {
  it('is 6 Monday-first weeks covering the whole month', () => {
    const days = monthGrid(DateTime.fromISO('2026-12-16', { zone: 'Asia/Jakarta' }).startOf('month'));
    expect(days).toHaveLength(42);
    expect(days[0]!.toISODate()).toBe('2026-11-30'); // Monday before 1 Dec (a Tuesday)
    expect(days[0]!.weekday).toBe(1);
    expect(days.some((d) => d.toISODate() === '2026-12-31')).toBe(true);
  });

  it('starts on the 1st when the month begins on a Monday', () => {
    const days = monthGrid(DateTime.fromISO('2026-06-01', { zone: 'Asia/Jakarta' }));
    expect(days[0]!.toISODate()).toBe('2026-06-01');
  });
});
