import { DateTime } from 'luxon';
import { describe, expect, it } from 'vitest';
import { parseSnooze, parseTaskText, type ParseOptions } from './parser.js';

const TZ = 'Asia/Jakarta';
// Rabu, 16 Desember 2026, 10:00 WIB.
const NOW = DateTime.fromISO('2026-12-16T10:00', { zone: TZ }).toJSDate();
const opts = (over: Partial<ParseOptions> = {}): ParseOptions => ({ now: NOW, timezone: TZ, ...over });

const parse = (text: string, o?: Partial<ParseOptions>) => parseTaskText(text, opts(o));
const local = (d: Date | null, tz = TZ) => (d ? DateTime.fromJSDate(d, { zone: tz }).toFormat('yyyy-MM-dd HH:mm') : null);

function ok(text: string, o?: Partial<ParseOptions>) {
  const r = parse(text, o);
  if (!r.ok) throw new Error(`expected ok for "${text}", got ${r.reason}: ${r.message}`);
  return r;
}
const dueOf = (text: string, o?: Partial<ParseOptions>) => local(ok(text, o).dueAt);

describe('parseTaskText: the spec example', () => {
  it('besok jam 3 sore kirim laporan jurnal #timedoor !tinggi', () => {
    const r = ok('besok jam 3 sore kirim laporan jurnal #timedoor !tinggi');
    expect(r).toMatchObject({ title: 'kirim laporan jurnal', project: 'timedoor', priority: 'high', hasTime: true });
    expect(local(r.dueAt)).toBe('2026-12-17 15:00');
    expect(r.dueAt!.toISOString()).toBe('2026-12-17T08:00:00.000Z');
  });

  it('M2 acceptance: besok jam 3 sore kirim laporan #kerja !tinggi', () => {
    const r = ok('besok jam 3 sore kirim laporan #kerja !tinggi');
    expect(r).toMatchObject({ title: 'kirim laporan', project: 'kerja', priority: 'high' });
    expect(local(r.dueAt)).toBe('2026-12-17 15:00');
  });
});

describe('parseTaskText: no date', () => {
  it('plain text goes to the Inbox without due', () => {
    expect(ok('kirim laporan')).toMatchObject({ title: 'kirim laporan', dueAt: null, project: null, priority: null });
  });
  it('keeps words that merely contain date words', () => {
    expect(ok('laporan harian')).toMatchObject({ title: 'laporan harian', dueAt: null });
  });
  it('"jam" without a number is part of the title, flagged as unparsed', () => {
    const r = ok('beli jam tangan');
    expect(r).toMatchObject({ title: 'beli jam tangan', dueAt: null });
    expect(r.unparsedTemporal).toContain('jam');
  });
  it('flags unknown time phrases for the LLM fallback', () => {
    expect(ok('rapat sebelum maghrib').unparsedTemporal).toEqual(['sebelum', 'maghrib']);
  });
});

describe('parseTaskText: relative days', () => {
  it('besok without time -> 09:00, hasTime false', () => {
    const r = ok('besok kirim laporan');
    expect(local(r.dueAt)).toBe('2026-12-17 09:00');
    expect(r.hasTime).toBe(false);
  });
  it('lusa', () => expect(dueOf('lusa rapat')).toBe('2026-12-18 09:00'));
  it('hari ini after the default time -> 23:59 today', () => expect(dueOf('hari ini bayar listrik')).toBe('2026-12-16 23:59'));
  it('hari ini before the default time -> 09:00', () =>
    expect(dueOf('hari ini bayar', { now: DateTime.fromISO('2026-12-16T07:00', { zone: TZ }).toJSDate() })).toBe(
      '2026-12-16 09:00',
    ));
  it('hari ini jam 14', () => expect(dueOf('hari ini jam 14 bayar')).toBe('2026-12-16 14:00'));
  it('custom default time', () => expect(dueOf('besok x', { defaultTime: '07:30' })).toBe('2026-12-17 07:30'));
  it('besok pagi -> 08:00 with time', () => {
    const r = ok('besok pagi lari');
    expect(local(r.dueAt)).toBe('2026-12-17 08:00');
    expect(r.title).toBe('lari');
    expect(r.hasTime).toBe(true);
  });
  it('nanti sore -> today 16:00', () => expect(dueOf('nanti sore beli galon')).toBe('2026-12-16 16:00'));
  it('bulan depan', () => expect(dueOf('bulan depan servis motor')).toBe('2027-01-16 09:00'));
});

describe('parseTaskText: times', () => {
  it('jam 3 sore today', () => expect(dueOf('jam 3 sore meeting')).toBe('2026-12-16 15:00'));
  it('a time already passed today rolls to tomorrow', () => expect(dueOf('jam 9 meeting')).toBe('2026-12-17 09:00'));
  it('bare 15.30', () => expect(dueOf('15.30 telpon ibu')).toBe('2026-12-16 15:30'));
  it('bare 15:30', () => expect(ok('telpon 15:30').title).toBe('telpon'));
  it('pukul 10.30 pagi', () => expect(dueOf('pukul 10.30 pagi standup')).toBe('2026-12-16 10:30'));
  it('jam 3 without period means 15:00', () => expect(dueOf('jam 3 rapat')).toBe('2026-12-16 15:00'));
  it('jam 7 without period means 07:00 (passed -> tomorrow)', () => expect(dueOf('jam 7 rapat')).toBe('2026-12-17 07:00'));
  it('leading zero is literal: jam 03.00 -> 03:00', () => expect(dueOf('jam 03.00 deploy')).toBe('2026-12-17 03:00'));
  it('jam 12 siang', () => expect(dueOf('jam 12 siang makan')).toBe('2026-12-16 12:00'));
  it('jam 1 siang', () => expect(dueOf('jam 1 siang makan')).toBe('2026-12-16 13:00'));
  it('jam 8 malam', () => expect(dueOf('jam 8 malam nonton')).toBe('2026-12-16 20:00'));
  it('jam 12 malam -> 23:59 the same day', () => expect(dueOf('jam 12 malam submit tugas')).toBe('2026-12-16 23:59'));
  it('besok jam 12 malam -> 23:59 tomorrow', () => expect(dueOf('besok jam 12 malam submit')).toBe('2026-12-17 23:59'));
  it('jam 24 -> 23:59', () => expect(dueOf('besok jam 24 x')).toBe('2026-12-17 23:59'));
  it('time before date also works', () => expect(dueOf('jam 7 pagi besok olahraga')).toBe('2026-12-17 07:00'));
});

describe('parseTaskText: weekdays', () => {
  it('senin -> next Monday', () => expect(dueOf('senin rapat')).toBe('2026-12-21 09:00'));
  it('same weekday without time -> next week', () => expect(dueOf('rabu rapat')).toBe('2026-12-23 09:00'));
  it('same weekday with a time still ahead -> today', () => expect(dueOf('rabu jam 4 sore rapat')).toBe('2026-12-16 16:00'));
  it('same weekday with a time already passed -> next week', () => expect(dueOf('rabu jam 8 rapat')).toBe('2026-12-23 08:00'));
  it("jum'at with apostrophe", () => expect(dueOf("jum'at sholat")).toBe('2026-12-18 09:00'));
  it('jumat depan -> Friday of next week', () => expect(dueOf('jumat depan presentasi')).toBe('2026-12-25 09:00'));
  it('senin depan', () => expect(dueOf('senin depan kickoff')).toBe('2026-12-21 09:00'));
  it('minggu depan -> Monday of next week', () => {
    const r = ok('minggu depan review sprint');
    expect(r.title).toBe('review sprint');
    expect(local(r.dueAt)).toBe('2026-12-21 09:00');
  });
  it('hari minggu -> Sunday', () => expect(dueOf('hari minggu jalan-jalan')).toBe('2026-12-20 09:00'));
  it('minggu alone -> Sunday', () => expect(dueOf('minggu beli sayur')).toBe('2026-12-20 09:00'));
});

describe('parseTaskText: calendar dates', () => {
  it('20 des', () => expect(dueOf('20 des ulang tahun')).toBe('2026-12-20 09:00'));
  it('20 desember 2027', () => expect(dueOf('20 desember 2027 reuni')).toBe('2027-12-20 09:00'));
  it('20/12', () => expect(dueOf('20/12 bayar')).toBe('2026-12-20 09:00'));
  it('20-12-27 with short year', () => expect(dueOf('20-12-27 x')).toBe('2027-12-20 09:00'));
  it('a past date without year -> next year', () => expect(dueOf('10/12 x')).toBe('2027-12-10 09:00'));
  it('1/1 crosses the year', () => expect(dueOf('1/1 tahun baru')).toBe('2027-01-01 09:00'));
  it('5 jan jam 10 kickoff', () => expect(dueOf('5 jan jam 10 kickoff')).toBe('2027-01-05 10:00'));
  it('tgl 25', () => expect(dueOf('tgl 25 bayar kos')).toBe('2026-12-25 09:00'));
  it('tgl 5 already passed -> next month', () => expect(dueOf('tanggal 5 bayar')).toBe('2027-01-05 09:00'));
  it('invalid date 31/02', () => expect(parse('31/02 x')).toMatchObject({ ok: false, reason: 'invalid_date' }));
  it('year boundary: besok on 31 Dec', () =>
    expect(dueOf('besok jam 9 x', { now: DateTime.fromISO('2026-12-31T22:00', { zone: TZ }).toJSDate() })).toBe(
      '2027-01-01 09:00',
    ));
});

describe('parseTaskText: relative durations', () => {
  it('dalam 2 jam', () => {
    const r = ok('dalam 2 jam cek oven');
    expect(r.title).toBe('cek oven');
    expect(local(r.dueAt)).toBe('2026-12-16 12:00');
    expect(r.hasTime).toBe(true);
  });
  it('2 jam lagi', () => expect(dueOf('2 jam lagi cek')).toBe('2026-12-16 12:00'));
  it('30 menit lagi', () => expect(dueOf('30 menit lagi angkat jemuran')).toBe('2026-12-16 10:30'));
  it('dalam 3 hari', () => expect(dueOf('dalam 3 hari kumpulkan')).toBe('2026-12-19 10:00'));
  it('setengah jam lagi', () => expect(dueOf('setengah jam lagi x')).toBe('2026-12-16 10:30'));
  it('2 minggu lagi', () => expect(dueOf('2 minggu lagi x')).toBe('2026-12-30 10:00'));
});

describe('parseTaskText: project & priority', () => {
  it('keeps the project name as written', () => expect(ok('#Timedoor x').project).toBe('Timedoor'));
  it('!rendah / !1 / !3', () => {
    expect(ok('!rendah baca buku').priority).toBe('low');
    expect(ok('x !1').priority).toBe('high');
    expect(ok('x !3').priority).toBe('low');
  });
  it('an unknown !word stays in the title', () => expect(ok('wow !keren')).toMatchObject({ title: 'wow !keren', priority: null }));
  it('cleans connector words left behind', () => expect(ok('rapat pada besok').title).toBe('rapat'));
});

describe('parseTaskText: ambiguity and errors', () => {
  it('jam 12 pagi asks back', () => expect(parse('jam 12 pagi x')).toMatchObject({ ok: false, reason: 'ambiguous' }));
  it('jam 2 malam asks back', () => expect(parse('jam 2 malam x')).toMatchObject({ ok: false, reason: 'ambiguous' }));
  it('two dates', () => expect(parse('besok senin rapat')).toMatchObject({ ok: false, reason: 'ambiguous' }));
  it('two times', () => expect(parse('jam 3 jam 4 rapat')).toMatchObject({ ok: false, reason: 'ambiguous' }));
  it('relative plus date', () => expect(parse('besok 2 jam lagi x')).toMatchObject({ ok: false, reason: 'ambiguous' }));
  it('jam 25 is invalid', () => expect(parse('jam 25 x')).toMatchObject({ ok: false, reason: 'invalid_date' }));
  it('only a date -> empty title', () => expect(parse('besok')).toMatchObject({ ok: false, reason: 'empty_title' }));
  it('only tags -> empty title', () => expect(parse('#kerja !tinggi')).toMatchObject({ ok: false, reason: 'empty_title' }));
});

describe('parseTaskText: timezones', () => {
  it('interprets times in the user timezone', () => {
    const r = ok('besok jam 3 sore x', { timezone: 'Asia/Makassar' });
    expect(r.dueAt!.toISOString()).toBe('2026-12-17T07:00:00.000Z');
  });
});

describe('parseSnooze', () => {
  const s = (a: string) => local(parseSnooze(a, opts()));
  it('durations', () => {
    expect(s('1h')).toBe('2026-12-16 11:00');
    expect(s('1j')).toBe('2026-12-16 11:00');
    expect(s('30m')).toBe('2026-12-16 10:30');
    expect(s('2d')).toBe('2026-12-18 10:00');
  });
  it('phrases', () => {
    expect(s('besok')).toBe('2026-12-17 09:00');
    expect(s('senin jam 9')).toBe('2026-12-21 09:00');
  });
  it('rejects nonsense and zero', () => {
    expect(parseSnooze('kapan-kapan', opts())).toBeNull();
    expect(parseSnooze('0h', opts())).toBeNull();
  });
});

describe('parseTaskText: month typos', () => {
  it('tanggal 21 dsember', () => {
    const r = ok('harus nyiapin sistem sto tanggal 21 dsember');
    expect(r.title).toBe('harus nyiapin sistem sto');
    expect(local(r.dueAt)).toBe('2026-12-21 09:00');
  });
  it('one typo in a long month name', () => {
    expect(dueOf('5 novmber 2027 reuni')).toBe('2027-11-05 09:00');
    expect(dueOf('3 agstus 2027 libur')).toBe('2027-08-03 09:00');
  });
  it('does not turn ordinary words into months', () => {
    expect(ok('beli 3 karet')).toMatchObject({ title: 'beli 3 karet', dueAt: null });
    expect(ok('beli 2 roti')).toMatchObject({ title: 'beli 2 roti', dueAt: null });
    expect(ok('tanggal 25 bayar kos').title).toBe('bayar kos');
  });
});

describe('parseTaskText: known project at the end', () => {
  const known = { knownProjects: ['Magang', 'Skripsi', 'Tugas Akhir'] };
  it('takes a trailing existing project name without #', () => {
    const r = ok('siapin sistem sto tanggal 21 desember magang', known);
    expect(r).toMatchObject({ title: 'siapin sistem sto', project: 'Magang' });
    expect(local(r.dueAt)).toBe('2026-12-21 09:00');
  });
  it('accepts "proyek <name>" and multi-word names', () => {
    expect(ok('revisi bab 2 proyek skripsi', known)).toMatchObject({ title: 'revisi bab 2', project: 'Skripsi' });
    expect(ok('cari referensi tugas akhir', known)).toMatchObject({ title: 'cari referensi', project: 'Tugas Akhir' });
  });
  it('leaves unknown words, a #tag, or a title that is only the name alone', () => {
    expect(ok('beli kopi', known).project).toBeNull();
    expect(ok('besok laporan magang #kerja', known)).toMatchObject({ title: 'laporan magang', project: 'kerja' });
    expect(ok('magang', known)).toMatchObject({ title: 'magang', project: null });
    expect(ok('laporan magang').project).toBeNull();
  });
});
