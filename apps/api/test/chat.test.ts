import { DateTime } from 'luxon';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServices, type Services } from '../src/app.js';
import type { OutgoingMessage } from '../src/modules/channels/channel.js';
import { ChatService, parseCommand } from '../src/modules/chat/chat.service.js';
import type { LlmDraft, TaskLlm } from '../src/modules/chat/llm.js';
import { createTestApp, resetDb, TEST_PASSWORD, testConfig, type TestContext } from './helpers.js';

const TZ = 'Asia/Jakarta';
// Rabu 16 Des 2026, 10:00 WIB.
let clock = DateTime.fromISO('2026-12-16T10:00', { zone: TZ }).toJSDate();
const now = () => clock;
const CHAT = '777001';

let ctx: TestContext;
let services: Services;
let userId: number;
const silentLog = { error: vi.fn() };

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => ctx.close());

beforeEach(async () => {
  clock = DateTime.fromISO('2026-12-16T10:00', { zone: TZ }).toJSDate();
  await resetDb(ctx.db);
  // Fresh services per test: PairingService keeps lockout state in memory.
  services = createServices(ctx.db, testConfig(), now);
  const user = await services.auth.createUser({ name: 'Hakkam', email: 'h@example.com', password: TEST_PASSWORD });
  userId = user.id;
});

function makeChat(llm: TaskLlm | null = null) {
  return new ChatService({ ...services, llm, now, log: silentLog });
}

async function pair(chat: ChatService, channel: 'telegram' | 'whatsapp' = 'telegram', externalId = CHAT) {
  const { code } = await services.pairing.createCode(userId, channel);
  return chat.handleMessage({ channel, externalId, text: code }, channel === 'telegram');
}

/** Sends a Telegram text message and returns the replies. */
const tg = (chat: ChatService, text: string) =>
  chat.handleMessage({ channel: 'telegram', externalId: CHAT, text }, true);
const one = async (p: Promise<OutgoingMessage[]>) => {
  const r = await p;
  expect(r).toHaveLength(1);
  return r[0]!;
};
const idIn = (m: OutgoingMessage) => Number(/#(\d+)/.exec(m.text)![1]);

describe('pairing', () => {
  it('ignores ordinary messages from an unknown chat', async () => {
    const chat = makeChat();
    expect(await tg(chat, 'besok kirim laporan')).toEqual([]);
    expect((await services.tasks.list(userId)).total).toBe(0);
  });

  it('explains pairing on /start with the mascot', async () => {
    const m = await one(tg(makeChat(), '/start'));
    expect(m.image).toBe('hello');
    expect(m.text).toContain('Settings');
  });

  it('links the chat with a valid code, greeting the user by name', async () => {
    const chat = makeChat();
    const [m] = await pair(chat);
    expect(m!.image).toBe('done');
    expect(m!.text).toContain('Hakkam');
    expect(await services.pairing.userFor('telegram', CHAT)).toBe(userId);
  });

  it('accepts "/start <code>" (Telegram deep link)', async () => {
    const chat = makeChat();
    const { code } = await services.pairing.createCode(userId, 'telegram');
    await tg(chat, `/start ${code}`);
    expect(await services.pairing.userFor('telegram', CHAT)).toBe(userId);
  });

  it('rejects wrong, expired, reused and superseded codes', async () => {
    const chat = makeChat();
    expect((await one(tg(chat, '000000'))).text).toMatch(/salah atau sudah kedaluwarsa/);

    const { code: old } = await services.pairing.createCode(userId, 'telegram');
    await services.pairing.createCode(userId, 'telegram'); // supersedes `old`
    expect((await one(tg(chat, old))).text).toMatch(/kedaluwarsa/);

    const { code: expiring } = await services.pairing.createCode(userId, 'telegram');
    clock = new Date(clock.getTime() + 11 * 60_000);
    expect((await one(tg(chat, expiring))).text).toMatch(/kedaluwarsa/);
    expect(await services.pairing.userFor('telegram', CHAT)).toBeNull();
  });

  it('a code for WhatsApp does not work on Telegram', async () => {
    const { code } = await services.pairing.createCode(userId, 'whatsapp');
    await tg(makeChat(), code);
    expect(await services.pairing.userFor('telegram', CHAT)).toBeNull();
  });

  it('locks a chat out after 5 wrong codes', async () => {
    const chat = makeChat();
    for (let i = 0; i < 5; i++) await tg(chat, `00000${i}`);
    const { code } = await services.pairing.createCode(userId, 'telegram');
    expect(await tg(chat, code)).toEqual([]);
    expect(await services.pairing.userFor('telegram', CHAT)).toBeNull();
  });
});

describe('free text -> task (M2 acceptance)', () => {
  it('"besok jam 3 sore kirim laporan #kerja !tinggi" creates the right task', async () => {
    const chat = makeChat();
    await pair(chat);
    const m = await one(tg(chat, 'besok jam 3 sore kirim laporan #kerja !tinggi'));

    const task = await services.tasks.get(userId, idIn(m));
    expect(task).toMatchObject({
      title: 'kirim laporan',
      dueAt: '2026-12-17T08:00:00.000Z',
      priority: 'high',
      status: 'todo',
      source: 'telegram',
    });
    const project = (await services.projects.list(userId)).find((p) => p.id === task.projectId);
    expect(project?.name).toBe('kerja');

    expect(m.text).toContain('kirim laporan');
    expect(m.text).toContain('Besok · 15:00');
    expect(m.text).toContain('project baru');
    expect(m.text).toContain('Prioritas tinggi');
    expect(m.buttons!.flat().map((b) => b.data)).toEqual([
      `done:${task.id}`,
      `doing:${task.id}`,
      `snz:${task.id}:1h`,
      `snz:${task.id}:besok`,
    ]);
  });

  it('reuses an existing project, case-insensitively', async () => {
    const chat = makeChat();
    await pair(chat);
    const { id } = await services.projects.create(userId, { name: 'Kerja' });
    const m = await one(tg(chat, 'rapat #KERJA'));
    expect((await services.tasks.get(userId, idIn(m))).projectId).toBe(id);
    expect(m.text).not.toContain('project baru');
  });

  it('puts the task in the Inbox when auto-create is off', async () => {
    const chat = makeChat();
    await pair(chat);
    await services.settings.update(userId, { autoCreateProjects: false });
    const m = await one(tg(chat, 'rapat #baru'));
    expect((await services.tasks.get(userId, idIn(m))).projectId).toBeNull();
    expect(m.text).toContain('belum ada');
    expect(await services.projects.list(userId)).toHaveLength(0);
  });

  it('plain text without a date goes to the Inbox', async () => {
    const chat = makeChat();
    await pair(chat);
    const m = await one(tg(chat, 'beli galon'));
    expect(await services.tasks.get(userId, idIn(m))).toMatchObject({ dueAt: null, projectId: null });
    expect(m.text).toContain('Inbox');
  });

  it('asks back instead of guessing when ambiguous (no LLM)', async () => {
    const chat = makeChat();
    await pair(chat);
    const m = await one(tg(chat, 'jam 12 pagi deploy'));
    expect(m.text).toMatch(/ambigu/);
    expect((await services.tasks.list(userId)).total).toBe(0);
  });

  it('asks for a title when only a date is sent', async () => {
    const chat = makeChat();
    await pair(chat);
    expect((await one(tg(chat, 'besok'))).text).toMatch(/Judul/);
  });
});

describe('commands', () => {
  let chat: ChatService;
  beforeEach(async () => {
    chat = makeChat();
    await pair(chat);
  });
  const create = async (text: string) => idIn(await one(tg(chat, text)));

  it('/done marks the task done and logs the source', async () => {
    const id = await create('kirim laporan');
    const m = await one(tg(chat, `/done ${id}`));
    expect(m.text).toContain('Selesai');
    expect(m.buttons).toBeUndefined();
    expect((await services.tasks.get(userId, id)).status).toBe('done');
    const events = await services.tasks.events(userId, id);
    expect(events.at(-1)).toMatchObject({ type: 'done', payload: { source: 'telegram' } });
  });

  it('accepts "done 12", "/done #12" and "/done@azraelbot 12"', async () => {
    const a = await create('a');
    const b = await create('b');
    const c = await create('c');
    await tg(chat, `done ${a}`);
    await tg(chat, `/done #${b}`);
    await tg(chat, `/done@azraelbot ${c}`);
    for (const id of [a, b, c]) expect((await services.tasks.get(userId, id)).status).toBe('done');
  });

  it('/doing', async () => {
    const id = await create('x');
    await tg(chat, `/doing ${id}`);
    expect((await services.tasks.get(userId, id)).status).toBe('doing');
  });

  it('/snooze with a duration, a phrase and a default', async () => {
    const id = await create('x');
    await tg(chat, `/snooze ${id} 2d`);
    expect((await services.tasks.get(userId, id)).dueAt).toBe('2026-12-18T03:00:00.000Z');
    await tg(chat, `/snooze ${id} senin jam 9`);
    expect((await services.tasks.get(userId, id)).dueAt).toBe('2026-12-21T02:00:00.000Z');
    await tg(chat, `/snooze ${id}`);
    expect((await services.tasks.get(userId, id)).dueAt).toBe('2026-12-16T04:00:00.000Z');
    expect((await one(tg(chat, `/snooze ${id} kapan-kapan`))).text).toMatch(/tidak kukenali/);
  });

  it('/edit re-parses the text: title, due, project, priority', async () => {
    const id = await create('draft');
    await tg(chat, `/edit ${id} jumat jam 10 kirim revisi #skripsi !tinggi`);
    const t = await services.tasks.get(userId, id);
    expect(t).toMatchObject({ title: 'kirim revisi', dueAt: '2026-12-18T03:00:00.000Z', priority: 'high' });
    expect((await services.projects.list(userId)).find((p) => p.id === t.projectId)?.name).toBe('skripsi');
  });

  it('/del deletes', async () => {
    const id = await create('hapus aku');
    expect((await one(tg(chat, `/del ${id}`))).text).toContain('dihapus');
    await expect(services.tasks.get(userId, id)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('says so when the id is missing or not yours', async () => {
    expect((await one(tg(chat, '/done'))).text).toMatch(/Sertakan ID/);
    expect((await one(tg(chat, '/done 99999'))).text).toMatch(/tidak ditemukan/);
  });

  it('/today shows due today and overdue, plus the Inbox count', async () => {
    await create('rapat jam 3 sore #kerja');
    await services.tasks.create(userId, { title: 'telat', dueAt: '2026-12-15T02:00:00Z' });
    await create('besok lainnya');
    await create('ide liar');
    const m = await one(tg(chat, '/today'));
    expect(m.text).toContain('rapat');
    expect(m.text).toContain('Terlewat (1)');
    expect(m.text).toContain('telat');
    expect(m.text).not.toContain('lainnya');
    expect(m.text).toMatch(/3 task di Inbox/);
  });

  it('/list, /list <project>, /overdue, /inbox, /projects', async () => {
    await create('a #kerja');
    await create('b #pribadi');
    await create('c');
    expect((await one(tg(chat, '/list'))).text).toContain('(3)');
    const kerja = (await one(tg(chat, '/list kerja'))).text;
    expect(kerja).toContain('a');
    expect(kerja).not.toContain('#2');
    expect((await one(tg(chat, '/list nope'))).text).toMatch(/tidak ditemukan/);
    expect((await one(tg(chat, '/overdue'))).text).toMatch(/Tidak ada yang terlewat/);
    expect((await one(tg(chat, '/inbox'))).text).toContain('(1)');
    const projects = (await one(tg(chat, '/projects'))).text;
    expect(projects).toContain('kerja');
    expect(projects).toContain('0/1 selesai');
  });

  it('unknown slash command', async () => {
    expect((await one(tg(chat, '/foo'))).text).toMatch(/tidak dikenal/);
  });

  it('on Telegram "list belanja" is a task, not a command', async () => {
    const m = await one(tg(chat, 'list belanja'));
    expect((await services.tasks.get(userId, idIn(m))).title).toBe('list belanja');
  });
});

describe('inline buttons', () => {
  let chat: ChatService;
  beforeEach(async () => {
    chat = makeChat();
    await pair(chat);
  });
  const press = (data: string) => chat.handleAction({ channel: 'telegram', externalId: CHAT, data });

  it('done / doing buttons update the task and the message', async () => {
    const id = idIn(await one(tg(chat, 'x')));
    const doing = await press(`doing:${id}`);
    expect(doing.edit!.text).toContain('Sedang dikerjakan');
    expect(doing.edit!.buttons!.flat().map((b) => b.data)).not.toContain(`doing:${id}`);
    const done = await press(`done:${id}`);
    expect(done.toast).toMatch(/selesai/i);
    expect((await services.tasks.get(userId, id)).status).toBe('done');
  });

  it('snooze buttons: 1 hour and tomorrow 09:00', async () => {
    const id = idIn(await one(tg(chat, 'x')));
    await press(`snz:${id}:1h`);
    expect((await services.tasks.get(userId, id)).dueAt).toBe('2026-12-16T04:00:00.000Z');
    const r = await press(`snz:${id}:besok`);
    expect((await services.tasks.get(userId, id)).dueAt).toBe('2026-12-17T02:00:00.000Z');
    expect(r.toast).toContain('Besok · 09:00');
  });

  it('refuses buttons from an unpaired chat', async () => {
    const id = idIn(await one(tg(chat, 'x')));
    const r = await chat.handleAction({ channel: 'telegram', externalId: 'stranger', data: `done:${id}` });
    expect(r.toast).toMatch(/belum terhubung/);
    expect((await services.tasks.get(userId, id)).status).toBe('todo');
  });

  it('turns errors into a toast', async () => {
    expect((await press('done:99999')).toast).toMatch(/tidak ditemukan/);
  });
});

describe('channels without buttons (WhatsApp)', () => {
  const wa = (chat: ChatService, text: string) =>
    chat.handleMessage({ channel: 'whatsapp', externalId: '628123', text }, false);

  it('uses text hints and accepts bare commands', async () => {
    const chat = makeChat();
    await pair(chat, 'whatsapp', '628123');
    const [m] = await wa(chat, 'besok rapat #kerja');
    expect(m!.buttons).toBeUndefined();
    expect(m!.text).toMatch(/Balas: done \d+/);
    const [today] = await wa(chat, 'today');
    expect(today!.text).toContain('📋');
    const [list] = await wa(chat, 'list kerja');
    expect(list!.text).toContain('rapat');
  });
});

describe('LLM fallback', () => {
  const draft: LlmDraft = {
    title: 'rapat',
    dueAt: DateTime.fromISO('2026-12-16T17:30', { zone: TZ }).toJSDate(),
    project: 'kerja',
    priority: null,
  };
  const fakeLlm = (result: LlmDraft | null) => ({ parse: vi.fn(async () => result) });

  it('is not called when the rules understood everything', async () => {
    const llm = fakeLlm(draft);
    const chat = makeChat(llm);
    await pair(chat);
    await tg(chat, 'besok jam 3 sore kirim laporan #kerja');
    expect(llm.parse).not.toHaveBeenCalled();
  });

  it('proposes its reading for unknown time words and saves on confirm', async () => {
    const llm = fakeLlm(draft);
    const chat = makeChat(llm);
    await pair(chat);
    const m = await one(tg(chat, 'rapat sebelum maghrib #kerja'));
    expect(llm.parse).toHaveBeenCalledOnce();
    expect(m.text).toContain('benar?');
    expect(m.text).toContain('Hari ini · 17:30');
    expect((await services.tasks.list(userId)).total).toBe(0);

    const [ok] = m.buttons![0]!;
    const res = await chat.handleAction({ channel: 'telegram', externalId: CHAT, data: ok!.data });
    expect(res.edit!.text).toContain('dicatat');
    const { items } = await services.tasks.list(userId);
    expect(items[0]).toMatchObject({ title: 'rapat', dueAt: '2026-12-16T10:30:00.000Z', source: 'telegram' });

    // The same confirmation cannot be used twice.
    const again = await chat.handleAction({ channel: 'telegram', externalId: CHAT, data: ok!.data });
    expect(again.toast).toMatch(/kedaluwarsa/);
  });

  it('cancel discards the proposal', async () => {
    const chat = makeChat(fakeLlm(draft));
    await pair(chat);
    const m = await one(tg(chat, 'rapat sebelum maghrib'));
    const cancel = m.buttons![0]![1]!;
    const res = await chat.handleAction({ channel: 'telegram', externalId: CHAT, data: cancel.data });
    expect(res.edit!.text).toMatch(/dibatalkan/);
    expect((await services.tasks.list(userId)).total).toBe(0);
  });

  it('also handles ambiguous input, and "ya" confirms on WhatsApp', async () => {
    const chat = makeChat(fakeLlm({ ...draft, title: 'deploy', project: null }));
    await pair(chat, 'whatsapp', '628123');
    const wa = (text: string) => chat.handleMessage({ channel: 'whatsapp', externalId: '628123', text }, false);
    const [m] = await wa('jam 12 pagi deploy');
    expect(m!.text).toMatch(/Balas "ya"/);
    await wa('ya');
    expect((await services.tasks.list(userId)).items[0]).toMatchObject({ title: 'deploy', source: 'whatsapp' });
  });

  it('files a message ending in an existing project name there, without #', async () => {
    const chat = makeChat();
    await pair(chat);
    await services.projects.create(userId, { name: 'Magang' });
    const m = await one(tg(chat, 'siapin sistem sto tanggal 21 dsember magang'));
    const task = await services.tasks.get(userId, idIn(m));
    expect(task).toMatchObject({ title: 'siapin sistem sto', dueAt: '2026-12-21T02:00:00.000Z' });
    expect(task.projectId).not.toBeNull();
  });

  it('asks the LLM to shorten a wordy message, keeping the date the rules read', async () => {
    const llm = fakeLlm({ title: 'Siapkan sistem STO sparepart', dueAt: null, project: 'Magang', priority: null });
    const chat = makeChat(llm);
    await pair(chat);
    await services.projects.create(userId, { name: 'Magang' });
    const text = 'bakal ada sto sparepart machine, harus nyiapin sistem sto tanggal 21 dsember magang';
    const m = await one(tg(chat, text));
    expect(llm.parse).toHaveBeenCalledWith(text, expect.objectContaining({ projects: ['Magang'] }));
    expect(m.text).toContain('Siapkan sistem STO sparepart');
    expect(m.text).toContain('Magang');

    await chat.handleAction({ channel: 'telegram', externalId: CHAT, data: m.buttons![0]![0]!.data });
    const task = (await services.tasks.list(userId)).items[0]!;
    expect(task).toMatchObject({ title: 'Siapkan sistem STO sparepart', dueAt: '2026-12-21T02:00:00.000Z', notes: text });
  });

  it('saves a wordy message as is when the LLM fails', async () => {
    const chat = makeChat(fakeLlm(null));
    await pair(chat);
    const text = 'nanti kalau sempat tolong beresin lemari baju yang di kamar belakang';
    const m = await one(tg(chat, text));
    expect((await services.tasks.get(userId, idIn(m))).title).toBe(text);
  });

  it('falls back to the rule result when the LLM finds no date or fails', async () => {
    const chat = makeChat(fakeLlm(null));
    await pair(chat);
    const m = await one(tg(chat, 'beli jam tangan'));
    expect((await services.tasks.get(userId, idIn(m))).title).toBe('beli jam tangan');
  });

  it('still asks back when the LLM fails on ambiguous input', async () => {
    const chat = makeChat(fakeLlm(null));
    await pair(chat);
    expect((await one(tg(chat, 'jam 2 malam deploy'))).text).toMatch(/ambigu/);
  });
});

describe('parseCommand', () => {
  it('parses slash commands, aliases and bot mentions', () => {
    expect(parseCommand('/done 12', true)).toEqual({ name: 'done', arg: '12' });
    expect(parseCommand('/selesai 12', true)).toEqual({ name: 'done', arg: '12' });
    expect(parseCommand('/list@azraelbot kerja', true)).toEqual({ name: 'list', arg: 'kerja' });
    expect(parseCommand('/whatever', true)).toEqual({ name: 'unknown', arg: '' });
  });
  it('only treats bare words as commands when unambiguous', () => {
    expect(parseCommand('done 12', true)).toEqual({ name: 'done', arg: '12' });
    expect(parseCommand('done laporan', true)).toBeNull();
    expect(parseCommand('today', true)).toBeNull();
    expect(parseCommand('today', false)).toEqual({ name: 'today', arg: '' });
    expect(parseCommand('hapus 5', false)).toEqual({ name: 'del', arg: '5' });
    expect(parseCommand('beli galon', false)).toBeNull();
  });
});
