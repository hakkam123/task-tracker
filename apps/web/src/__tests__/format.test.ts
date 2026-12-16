import { describe, expect, it } from 'vitest';
import type { TaskEventDto } from '@tt/shared';
import { describeEvent, formatDue, fromLocalInput, toLocalInput } from '@/lib/format';

const TZ = 'Asia/Jakarta';
// Rabu 16 Des 2026, 10:00 WIB.
const now = new Date('2026-12-16T03:00:00Z');

describe('formatDue', () => {
  it('uses relative day names in the user timezone', () => {
    expect(formatDue('2026-12-16T08:00:00Z', TZ, now)).toBe('Hari ini · 15:00');
    expect(formatDue('2026-12-17T02:00:00Z', TZ, now)).toBe('Besok · 09:00');
    expect(formatDue('2026-12-15T02:00:00Z', TZ, now)).toBe('Kemarin · 09:00');
  });

  it('crosses midnight by the user timezone, not UTC', () => {
    // 17:30 UTC on the 16th is already 00:30 on the 17th in WIB.
    expect(formatDue('2026-12-16T17:30:00Z', TZ, now)).toBe('Besok · 00:30');
  });

  it('shows weekday and date further out, with the year only when different', () => {
    expect(formatDue('2026-12-18T08:00:00Z', TZ, now)).toMatch(/^Jum, 18 Des · 15:00$/);
    expect(formatDue('2027-01-05T02:00:00Z', TZ, now)).toContain('2027');
  });
});

describe('datetime-local round trip', () => {
  it('converts through the user timezone', () => {
    expect(toLocalInput('2026-12-16T08:00:00.000Z', TZ)).toBe('2026-12-16T15:00');
    expect(fromLocalInput('2026-12-16T15:00', TZ)).toBe('2026-12-16T08:00:00.000Z');
    expect(fromLocalInput('', TZ)).toBeNull();
  });
});

describe('describeEvent', () => {
  const ev = (type: TaskEventDto['type'], payload: Record<string, unknown>): TaskEventDto => ({
    id: 1,
    taskId: 1,
    type,
    payload,
    createdAt: now.toISOString(),
  });

  it('names the channel an action came from', () => {
    expect(describeEvent(ev('done', { source: 'telegram' }), TZ)).toBe('Ditandai selesai lewat Telegram');
    expect(describeEvent(ev('status_changed', { source: 'web', from: 'todo', to: 'doing' }), TZ)).toMatch(/→.*lewat web$/);
  });
});
