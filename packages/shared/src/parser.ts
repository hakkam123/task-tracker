import { DateTime } from 'luxon';
import type { Priority } from './enums.js';

/**
 * Rule-based parser for Indonesian task messages, e.g.
 *   "besok jam 3 sore kirim laporan jurnal #timedoor !tinggi"
 *
 * Conventions (shown back to the user in the confirmation, so a wrong guess is visible):
 * - Date without time -> defaultTime (09:00). If that already passed today -> 23:59 today.
 * - Time without date -> today, or tomorrow when that time already passed.
 * - "jam 1".."jam 6" without pagi/siang/sore/malam -> afternoon (15:00 for "jam 3").
 * - "jam 12 malam" -> 23:59 of that day (end of day, never rolls to the next date).
 * - Plain weekday ("senin") -> the next one; today only if a time is given and still ahead.
 * - "<weekday> depan" -> that weekday in next calendar week (weeks start Monday).
 * - "minggu depan" -> Monday of next week. "hari minggu" / "minggu" -> Sunday.
 * - "20/12", "20 des" without year -> next occurrence (this year, or next if passed).
 * - Genuinely ambiguous input ("jam 12 pagi", "jam 2 malam", two dates) -> ok:false.
 */

export interface ParseOptions {
  now: Date;
  timezone: string;
  /** Local time used when only a date is given. "HH:mm". */
  defaultTime?: string;
  /**
   * Names of the user's existing projects. Without a #tag, a message that ends with one of
   * them ("... magang", "... proyek magang") goes to that project.
   */
  knownProjects?: readonly string[];
}

export type ParseFailureReason = 'empty_title' | 'ambiguous' | 'invalid_date';

export type ParseResult =
  | {
      ok: true;
      title: string;
      dueAt: Date | null;
      /** True when the user gave an explicit time (or a relative "dalam 2 jam"). */
      hasTime: boolean;
      project: string | null;
      priority: Priority | null;
      /** Leftover words that look like time expressions we did not understand. */
      unparsedTemporal: string[];
    }
  | { ok: false; reason: ParseFailureReason; message: string };

interface Span {
  start: number;
  end: number;
}

type DateToken =
  | { kind: 'offset'; days: number }
  | { kind: 'weekday'; weekday: number; next: boolean }
  | { kind: 'nextWeek' }
  | { kind: 'nextMonth' }
  | { kind: 'dayOfMonth'; day: number }
  | { kind: 'calendar'; day: number; month: number; year: number | null };

type Period = 'pagi' | 'siang' | 'sore' | 'malam';

const MONTHS: Record<string, number> = {
  jan: 1, januari: 1, january: 1,
  feb: 2, februari: 2, february: 2, peb: 2, pebruari: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  mei: 5, may: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  agu: 8, agt: 8, agus: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  okt: 10, oktober: 10, oct: 10, october: 10,
  nov: 11, nopember: 11, november: 11,
  des: 12, desember: 12, dec: 12, december: 12,
};
/** Full month names long enough to correct a one-letter typo ("dsember", "novmber") safely. */
const FUZZY_MONTHS = Object.keys(MONTHS).filter((k) => k.length >= 6);

/** Month number for a word, tolerating one typo in a long month name. */
export function monthOf(word: string): number | null {
  const w = word.toLowerCase();
  if (MONTHS[w]) return MONTHS[w];
  if (w.length < 5) return null;
  const hit = FUZZY_MONTHS.find((k) => k[0] === w[0] && editDistanceAtMostOne(w, k));
  return hit ? MONTHS[hit]! : null;
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

const WEEKDAYS: Record<string, number> = {
  senin: 1, selasa: 2, rabu: 3, kamis: 4, jumat: 5, "jum'at": 5, sabtu: 6, minggu: 7, ahad: 7,
};

/** Default local time for "besok pagi" etc. */
const PERIOD_DEFAULT: Record<Period, string> = { pagi: '08:00', siang: '12:00', sore: '16:00', malam: '19:00' };

const PRIORITY_WORDS: Record<string, Priority> = {
  tinggi: 'high', high: 'high', penting: 'high', urgent: 'high', '1': 'high',
  normal: 'normal', sedang: 'normal', biasa: 'normal', '2': 'normal',
  rendah: 'low', low: 'low', santai: 'low', '3': 'low',
};

// Lowercase word boundary that also treats ' as part of a word (jum'at).
const B = String.raw`(?<![\p{L}\p{N}'])`;
const E = String.raw`(?![\p{L}\p{N}])`;

const TEMPORAL_HINT = new RegExp(
  `${B}(nanti|pagi|siang|sore|malam|subuh|maghrib|magrib|isya|minggu|bulan|tahun|jam|pukul|menit|hari|besok|lusa|kemarin|depan|tgl|tanggal|akhir|awal|tengah|weekend|deadline|sebelum|sesudah|setelah)${E}`,
  'giu',
);

export function parseTaskText(input: string, opts: ParseOptions): ParseResult {
  const text = input.replace(/\s+/g, ' ').trim();
  const lower = text.toLowerCase();
  const spans: Span[] = [];
  const take = (m: RegExpExecArray, group = 0) => {
    const start = m.index + (group === 0 ? 0 : m[0].indexOf(m[group]!));
    spans.push({ start, end: start + m[group]!.length });
  };
  const free = (start: number, end: number) => !spans.some((s) => start < s.end && end > s.start);
  const scan = (re: RegExp, fn: (m: RegExpExecArray) => boolean | void) => {
    for (const m of lower.matchAll(re)) {
      if (!free(m.index!, m.index! + m[0].length)) continue;
      if (fn(m as RegExpExecArray) !== false) take(m as RegExpExecArray);
    }
  };

  // ---- project & priority ----
  let project: string | null = null;
  for (const m of text.matchAll(/(?<=^|\s)#([\p{L}\p{N}_-]+)/gu)) {
    project ??= m[1]!;
    spans.push({ start: m.index!, end: m.index! + m[0].length });
  }
  let priority: Priority | null = null;
  scan(/(?<=^|\s)!([\p{L}\p{N}]+)(?=\s|$)/gu, (m) => {
    const p = PRIORITY_WORDS[m[1]!];
    if (!p) return false;
    priority ??= p;
  });

  // ---- relative ("dalam 2 jam", "30 menit lagi") ----
  const relatives: number[] = [];
  const UNIT_MS: Record<string, number> = {
    menit: 60_000, mnt: 60_000, jam: 3_600_000, hari: 86_400_000, minggu: 7 * 86_400_000,
  };
  const unit = '(menit|mnt|jam|hari|minggu)';
  scan(new RegExp(`${B}dalam\\s+(\\d{1,3}|setengah|sejam|sehari|seminggu)\\s*${unit}?${E}`, 'gu'), (m) => {
    const ms = relativeMs(m[1]!, m[2]);
    if (ms === null) return false;
    relatives.push(ms);
  });
  scan(new RegExp(`${B}(\\d{1,3}|setengah|sejam|sehari|seminggu)\\s*${unit}?\\s+lagi${E}`, 'gu'), (m) => {
    const ms = relativeMs(m[1]!, m[2]);
    if (ms === null) return false;
    relatives.push(ms);
  });
  function relativeMs(n: string, u: string | undefined): number | null {
    if (n === 'sejam') return u ? null : UNIT_MS.jam!;
    if (n === 'sehari') return u ? null : UNIT_MS.hari!;
    if (n === 'seminggu') return u ? null : UNIT_MS.minggu!;
    if (!u) return null;
    if (n === 'setengah') return u === 'jam' ? 30 * 60_000 : u === 'hari' ? 12 * 3_600_000 : null;
    return Number(n) * UNIT_MS[u]!;
  }

  // ---- dates ----
  const dates: DateToken[] = [];
  let nanti = false;

  scan(new RegExp(`${B}(hari ini|besok lusa|besok|lusa)${E}`, 'gu'), (m) => {
    dates.push({ kind: 'offset', days: { 'hari ini': 0, besok: 1, lusa: 2, 'besok lusa': 2 }[m[1]!]! });
  });
  scan(new RegExp(`${B}minggu depan${E}`, 'gu'), () => {
    dates.push({ kind: 'nextWeek' });
  });
  scan(new RegExp(`${B}bulan depan${E}`, 'gu'), () => {
    dates.push({ kind: 'nextMonth' });
  });
  scan(new RegExp(`${B}(?:hari\\s+)?(senin|selasa|rabu|kamis|jum'?at|sabtu|minggu|ahad)(?:\\s+(depan|ini))?${E}`, 'gu'), (m) => {
    dates.push({ kind: 'weekday', weekday: WEEKDAYS[m[1]!]!, next: m[2] === 'depan' });
  });
  scan(
    new RegExp(`${B}(?:tgl\\.?\\s*|tanggal\\s+)?(\\d{1,2})\\s+(\\p{L}+)(?:\\s+(\\d{4}))?${E}`, 'gu'),
    (m) => {
      const month = monthOf(m[2]!);
      if (!month) return false;
      dates.push({ kind: 'calendar', day: Number(m[1]), month, year: m[3] ? Number(m[3]) : null });
    },
  );
  scan(/(?<![\d./-])(?:tgl\.?\s*|tanggal\s+)?(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?(?![\d/-])/gu, (m) => {
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : null;
    dates.push({ kind: 'calendar', day: Number(m[1]), month: Number(m[2]), year: y });
  });
  scan(new RegExp(`${B}(?:tgl\\.?\\s*|tanggal\\s+)(\\d{1,2})${E}`, 'gu'), (m) => {
    dates.push({ kind: 'dayOfMonth', day: Number(m[1]) });
  });

  // ---- times ----
  const times: { hour: number; minute: number; period: Period | null; literal: boolean }[] = [];
  const periodRe = '(?:\\s+(pagi|siang|sore|malam))?';
  scan(new RegExp(`${B}(?:jam|pukul|pkl\\.?)\\s*(\\d{1,2})(?:[.:](\\d{2}))?${periodRe}${E}`, 'gu'), (m) => {
    times.push({ hour: Number(m[1]), minute: Number(m[2] ?? 0), period: (m[3] as Period) ?? null, literal: m[1]!.startsWith('0') });
  });
  scan(new RegExp(`(?<![\\d./-])(\\d{1,2})[.:](\\d{2})(?![\\d./-])${periodRe}`, 'gu'), (m) => {
    times.push({ hour: Number(m[1]), minute: Number(m[2]), period: (m[3] as Period) ?? null, literal: m[1]!.startsWith('0') });
  });
  // "nanti sore" = today. A lone period word only counts next to a date or "nanti".
  let periodOnly: Period | null = null;
  scan(new RegExp(`${B}nanti\\s+(pagi|siang|sore|malam)${E}`, 'gu'), (m) => {
    nanti = true;
    periodOnly = m[1] as Period;
  });
  if (dates.length > 0 && times.length === 0 && !periodOnly) {
    scan(new RegExp(`${B}(pagi|siang|sore|malam)${E}`, 'gu'), (m) => {
      if (periodOnly) return false;
      periodOnly = m[1] as Period;
    });
  }

  // ---- title ----
  const tidy = (s: string) =>
    s
      .replace(/^(?:[,.;:\-–]+|\s)+|(?:[,.;:\-–]+|\s)+$/g, '')
      .replace(/^(?:pada|pd|tgl\.?|tanggal|untuk|utk)\s+/i, '')
      .replace(/\s+(?:pada|pd|tgl\.?|tanggal|hari)$/i, '')
      .trim();
  let title = tidy(removeSpans(text, spans));
  if (!project && opts.knownProjects?.length) {
    const hit = trailingProject(title, opts.knownProjects);
    if (hit) {
      project = hit.name;
      title = tidy(hit.rest);
    }
  }
  if (!title) return { ok: false, reason: 'empty_title', message: 'Judul task-nya apa? Contoh: "besok jam 3 sore kirim laporan".' };

  // ---- resolve ----
  if (dates.length + (nanti ? 1 : 0) > 1) {
    return { ok: false, reason: 'ambiguous', message: 'Ada lebih dari satu tanggal di pesan itu. Pakai satu tanggal saja ya.' };
  }
  if (times.length > 1) {
    return { ok: false, reason: 'ambiguous', message: 'Ada lebih dari satu jam di pesan itu. Pakai satu jam saja ya.' };
  }
  if (relatives.length > 1 || (relatives.length === 1 && (dates.length > 0 || times.length > 0 || nanti))) {
    return { ok: false, reason: 'ambiguous', message: 'Waktunya bentrok (relatif dan tanggal sekaligus). Pilih salah satu ya.' };
  }

  const base = { title, project, priority, unparsedTemporal: temporalLeftovers(title) };

  if (relatives.length === 1) {
    return { ok: true, ...base, dueAt: new Date(opts.now.getTime() + relatives[0]!), hasTime: true };
  }

  const now = DateTime.fromJSDate(opts.now, { zone: opts.timezone });
  const today = now.startOf('day');

  let clock: { hour: number; minute: number } | null = null;
  if (times.length === 1) {
    const t = resolveClock(times[0]!);
    if ('error' in t) return { ok: false, reason: t.reason, message: t.error };
    clock = t;
  }

  if (dates.length === 0 && !nanti) {
    if (!clock) return { ok: true, ...base, dueAt: null, hasTime: false };
    let due = today.set({ hour: clock.hour, minute: clock.minute });
    if (due <= now) due = due.plus({ days: 1 });
    return { ok: true, ...base, dueAt: due.toJSDate(), hasTime: true };
  }

  // A date was given (or "nanti <period>" = today).
  const token: DateToken = nanti ? { kind: 'offset', days: 0 } : dates[0]!;
  const day = resolveDate(token, today, clock, now);
  if ('error' in day) return { ok: false, reason: day.reason, message: day.error };

  if (clock) {
    return { ok: true, ...base, dueAt: day.date.set({ hour: clock.hour, minute: clock.minute }).toJSDate(), hasTime: true };
  }
  const fallback = periodOnly ? PERIOD_DEFAULT[periodOnly as Period] : (opts.defaultTime ?? '09:00');
  const [h, mi] = fallback.split(':').map(Number) as [number, number];
  let due = day.date.set({ hour: h, minute: mi });
  if (due <= now && day.date.hasSame(today, 'day')) due = today.set({ hour: 23, minute: 59 });
  return { ok: true, ...base, dueAt: due.toJSDate(), hasTime: periodOnly !== null };
}

function resolveClock(t: {
  hour: number;
  minute: number;
  period: Period | null;
  /** Written with a leading zero ("03.00"): take the hour literally. */
  literal: boolean;
}): { hour: number; minute: number } | { error: string; reason: ParseFailureReason } {
  const { hour: h, minute: m, period } = t;
  if (t.literal && !period) return { hour: h, minute: m };
  if (h > 24 || m > 59) return { error: `Jam ${h}.${String(m).padStart(2, '0')} tidak valid.`, reason: 'invalid_date' };
  const bad = (hint: string) => ({ error: hint, reason: 'ambiguous' as const });
  switch (period) {
    case 'pagi':
      if (h === 12) return bad('"Jam 12 pagi" itu ambigu. Tulis "jam 00.00" (tengah malam) atau "jam 12 siang".');
      if (h >= 1 && h <= 11) return { hour: h, minute: m };
      return bad(`"Jam ${h} pagi" tidak masuk akal. Coba tulis jamnya 24 jam, mis. "jam 09.00".`);
    case 'siang':
      if (h === 11 || h === 12) return { hour: h, minute: m };
      if (h >= 1 && h <= 3) return { hour: h + 12, minute: m };
      if (h >= 13 && h <= 15) return { hour: h, minute: m };
      return bad(`"Jam ${h} siang" ambigu. Coba tulis jamnya 24 jam, mis. "jam 13.00".`);
    case 'sore':
      if (h >= 2 && h <= 7) return { hour: h + 12, minute: m };
      if (h >= 14 && h <= 19) return { hour: h, minute: m };
      return bad(`"Jam ${h} sore" ambigu. Coba tulis jamnya 24 jam, mis. "jam 16.00".`);
    case 'malam':
      if (h === 12 || h === 24 || h === 0) return { hour: 23, minute: 59 };
      if (h >= 6 && h <= 11) return { hour: h + 12, minute: m };
      if (h >= 18 && h <= 23) return { hour: h, minute: m };
      return bad(`"Jam ${h} malam" ambigu (malam ini atau dini hari?). Tulis "jam 0${h}.00" untuk dini hari atau pakai tanggal.`);
    default:
      if (h === 24) return { hour: 23, minute: 59 };
      if (h >= 1 && h <= 6) return { hour: h + 12, minute: m };
      return { hour: h, minute: m };
  }
}

function resolveDate(
  token: DateToken,
  today: DateTime,
  clock: { hour: number; minute: number } | null,
  now: DateTime,
): { date: DateTime } | { error: string; reason: ParseFailureReason } {
  switch (token.kind) {
    case 'offset':
      return { date: today.plus({ days: token.days }) };
    case 'nextWeek':
      return { date: today.startOf('week').plus({ weeks: 1 }) };
    case 'nextMonth': {
      return { date: today.plus({ months: 1 }) };
    }
    case 'weekday': {
      if (token.next) return { date: today.startOf('week').plus({ weeks: 1, days: token.weekday - 1 }) };
      let delta = (token.weekday - today.weekday + 7) % 7;
      if (delta === 0) {
        const stillAhead = clock && today.set({ hour: clock.hour, minute: clock.minute }) > now;
        if (!stillAhead) delta = 7;
      }
      return { date: today.plus({ days: delta }) };
    }
    case 'dayOfMonth': {
      let d = DateTime.fromObject({ year: today.year, month: today.month, day: token.day }, { zone: today.zone });
      if (!d.isValid || d < today) {
        const next = today.plus({ months: 1 });
        d = DateTime.fromObject({ year: next.year, month: next.month, day: token.day }, { zone: today.zone });
      }
      if (!d.isValid) return { error: `Tanggal ${token.day} tidak ada di bulan itu.`, reason: 'invalid_date' };
      return { date: d };
    }
    case 'calendar': {
      const make = (year: number) =>
        DateTime.fromObject({ year, month: token.month, day: token.day }, { zone: today.zone });
      let d = make(token.year ?? today.year);
      if (!d.isValid) {
        return { error: `Tanggal ${token.day}/${token.month} tidak valid.`, reason: 'invalid_date' };
      }
      if (token.year === null && d < today) d = make(today.year + 1);
      if (!d.isValid) return { error: `Tanggal ${token.day}/${token.month} tidak valid.`, reason: 'invalid_date' };
      return { date: d };
    }
  }
}

function removeSpans(text: string, spans: Span[]): string {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let out = '';
  let pos = 0;
  for (const s of sorted) {
    if (s.start < pos) continue;
    out += text.slice(pos, s.start) + ' ';
    pos = s.end;
  }
  out += text.slice(pos);
  return out.replace(/\s+/g, ' ').trim();
}

/** "siapin sistem sto magang" -> { name: 'Magang', rest: 'siapin sistem sto' } when "Magang" is a known project. */
function trailingProject(title: string, names: readonly string[]): { name: string; rest: string } | null {
  const byLength = [...names].sort((a, b) => b.length - a.length);
  for (const name of byLength) {
    const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!escaped) continue;
    const re = new RegExp(`(?:^|\\s)(?:(?:project|proyek|projek|proj)\\s+)?#?${escaped}$`, 'iu');
    const m = re.exec(title);
    if (!m) continue;
    const rest = title.slice(0, m.index).trim();
    if (rest) return { name, rest };
  }
  return null;
}

function temporalLeftovers(title: string): string[] {
  return [...title.toLowerCase().matchAll(TEMPORAL_HINT)].map((m) => m[1]!);
}

/**
 * Parses a snooze argument: "1h", "30m", "2d", "1j" (jam), "besok", "lusa",
 * or any date/time phrase the task parser understands ("senin jam 9").
 */
export function parseSnooze(arg: string, opts: ParseOptions): Date | null {
  const a = arg.trim().toLowerCase();
  const m = /^(\d{1,3})\s*(m|mnt|menit|h|j|jam|d|hari)$/.exec(a);
  if (m) {
    const n = Number(m[1]);
    const unitMs = ['m', 'mnt', 'menit'].includes(m[2]!) ? 60_000 : ['h', 'j', 'jam'].includes(m[2]!) ? 3_600_000 : 86_400_000;
    return n > 0 ? new Date(opts.now.getTime() + n * unitMs) : null;
  }
  // Reuse the task parser with a placeholder title.
  const r = parseTaskText(`x ${arg}`, opts);
  if (!r.ok || !r.dueAt || r.title !== 'x') return null;
  return r.dueAt > opts.now ? r.dueAt : null;
}
