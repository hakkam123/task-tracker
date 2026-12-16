import { DateTime } from 'luxon';

export const toIso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

/** Start and end (exclusive) of the user's local day containing `now`, as UTC Dates. */
export function localDayBounds(now: Date, timezone: string) {
  const local = DateTime.fromJSDate(now, { zone: timezone }).startOf('day');
  return { start: local.toJSDate(), end: local.plus({ days: 1 }).toJSDate(), date: local.toISODate()! };
}

/** Start of the user's local ISO week (Monday 00:00) containing `now`. */
export function localWeekStart(now: Date, timezone: string): Date {
  return DateTime.fromJSDate(now, { zone: timezone }).startOf('week').toJSDate();
}

/** Parses "30m" | "1h" | "2d" to milliseconds. */
export function durationToMs(duration: string): number {
  const m = /^(\d{1,3})([mhd])$/.exec(duration);
  if (!m) throw new Error(`Bad duration: ${duration}`);
  const n = Number(m[1]);
  const unit = { m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] as 'm' | 'h' | 'd'];
  return n * unit;
}
