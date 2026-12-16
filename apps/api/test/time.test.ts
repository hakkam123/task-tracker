import { describe, expect, it } from 'vitest';
import { durationToMs, localDayBounds, localWeekStart } from '../src/lib/time.js';

describe('time helpers', () => {
  it('computes the Jakarta day around a UTC instant', () => {
    // 2026-12-16 18:30 UTC is already 2026-12-17 01:30 in Jakarta (UTC+7).
    const b = localDayBounds(new Date('2026-12-16T18:30:00Z'), 'Asia/Jakarta');
    expect(b.date).toBe('2026-12-17');
    expect(b.start.toISOString()).toBe('2026-12-16T17:00:00.000Z');
    expect(b.end.toISOString()).toBe('2026-12-17T17:00:00.000Z');
  });

  it('starts the week on Monday local time', () => {
    // Wednesday 16 Dec 2026, 10:00 Jakarta -> Monday 14 Dec 00:00 Jakarta.
    expect(localWeekStart(new Date('2026-12-16T03:00:00Z'), 'Asia/Jakarta').toISOString()).toBe(
      '2026-12-13T17:00:00.000Z',
    );
  });

  it('parses durations', () => {
    expect(durationToMs('30m')).toBe(1_800_000);
    expect(durationToMs('1h')).toBe(3_600_000);
    expect(durationToMs('2d')).toBe(172_800_000);
    expect(() => durationToMs('1w')).toThrow();
  });
});
