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

/**
 * If `now` falls inside the user's quiet hours (e.g. 22:00-06:00, may wrap midnight),
 * returns when they end; otherwise null.
 */
export function quietHoursEnd(now: Date, timezone: string, quiet: { start: string; end: string } | null): Date | null {
  if (!quiet) return null;
  const toMin = (s: string) => {
    const [h, m] = s.split(':').map(Number) as [number, number];
    return h * 60 + m;
  };
  const start = toMin(quiet.start);
  const end = toMin(quiet.end);
  if (start === end) return null;
  const local = DateTime.fromJSDate(now, { zone: timezone });
  const cur = local.hour * 60 + local.minute;
  const inside = start < end ? cur >= start && cur < end : cur >= start || cur < end;
  if (!inside) return null;
  let endAt = local.startOf('day').plus({ minutes: end });
  if (endAt <= local) endAt = endAt.plus({ days: 1 });
  return endAt.toJSDate();
}

/** "45 menit lagi", "3 jam lagi", or null when more than a day away. */
export function untilLabel(target: Date, now: Date): string | null {
  const min = Math.round((target.getTime() - now.getTime()) / 60_000);
  if (min <= 0) return 'sekarang';
  if (min < 60) return `${min} menit lagi`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} jam lagi` : null;
}
