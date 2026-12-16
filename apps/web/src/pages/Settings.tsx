import { BellRing, Copy, ExternalLink, Link2, Link2Off, MessageCircle, Moon, Plus, Send, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReminderOffset, SettingsDto } from '@tt/shared';
import { INDONESIA_TZ } from '@/components/Layout';
import { useToast } from '@/components/toast';
import { Button, Card, CardHeader, Field, IconButton, Input, Select, Skeleton, Toggle } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { useChannelMutations, useChannels, useMe, useSettings, useSettingsMutation } from '@/lib/queries';

const BOT_USERNAME = import.meta.env.VITE_TELEGRAM_BOT_USERNAME ?? '';

// ------------------------------------------------------------------ Pairing

function useCountdown(until: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  if (!until) return 0;
  return Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000));
}

function TelegramCard({ tz }: { tz: string }) {
  const [code, setCode] = useState<{ code: string; expiresAt: string; linkedBefore: number } | null>(null);
  const left = useCountdown(code?.expiresAt ?? null);
  // While a code is showing, poll so the page notices the moment the chat links.
  const { data: channels, isLoading } = useChannels(code !== null && left > 0);
  const m = useChannelMutations();
  const toast = useToast();
  const linked = (channels ?? []).filter((c) => c.channel === 'telegram');

  useEffect(() => {
    if (code && linked.length > code.linkedBefore) {
      setCode(null);
      toast.success('Telegram terhubung! Azrael siap mengingatkan.');
    }
  }, [linked.length, code, toast]);

  const generate = () =>
    m.pair.mutate('telegram', {
      onSuccess: (r) => setCode({ ...r, linkedBefore: linked.length }),
      onError: toast.error,
    });

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg border-2 border-ink bg-sky text-on-accent"><Send className="size-4" aria-hidden /></span> Telegram
          </span>
        }
        subtitle="Tambah task, terima reminder, dan tandai selesai langsung dari chat."
      />
      <div className="space-y-4 p-5 sm:p-6">
        {isLoading ? (
          <Skeleton className="h-12" />
        ) : linked.length > 0 ? (
          <ul className="divide-y-2 divide-dashed divide-ink/15 rounded-xl border-2 border-ink">
            {linked.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex size-7 items-center justify-center rounded-full border-2 border-ink bg-mint text-on-accent"><Link2 className="size-3.5" aria-hidden /></span>
                  <div>
                    <p className="text-sm font-medium text-fg">Chat {c.externalId}</p>
                    <p className="text-xs text-muted">{c.verifiedAt ? `Terhubung ${formatDateTime(c.verifiedAt, tz)}` : 'Belum diverifikasi'}</p>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Link2Off className="size-4" />}
                  loading={m.unlink.isPending && m.unlink.variables === c.id}
                  onClick={() => m.unlink.mutate(c.id, { onSuccess: () => toast.info('Chat diputus'), onError: toast.error })}
                >
                  Putuskan
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Belum ada chat Telegram yang terhubung.</p>
        )}

        {code && left > 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-ink bg-sun p-5 text-on-accent">
            <p className="text-sm font-semibold">
              Kirim kode ini ke bot <b>azraelbot</b> di Telegram:
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span className="rounded-xl border-2 border-ink bg-surface px-3 py-1 font-mono text-3xl font-extrabold tracking-[0.3em] text-fg" aria-live="polite">
                {code.code}
              </span>
              <IconButton
                label="Salin kode"
                onClick={() => {
                  void navigator.clipboard?.writeText(code.code);
                  toast.info('Kode disalin');
                }}
              >
                <Copy className="size-4" />
              </IconButton>
              {BOT_USERNAME && (
                <a
                  href={`https://t.me/${BOT_USERNAME}?start=${code.code}`}
                  target="_blank"
                  rel="noreferrer"
                  className="sticker-sm press inline-flex h-9 items-center gap-2 bg-sky px-3 text-sm font-bold text-on-accent"
                >
                  Buka Telegram <ExternalLink className="size-4" aria-hidden />
                </a>
              )}
            </div>
            <p className="mt-3 text-xs font-semibold">
              Berlaku {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} lagi. Kode baru membatalkan kode lama.
            </p>
          </div>
        ) : (
          <Button variant={linked.length ? 'secondary' : 'primary'} icon={<Plus className="size-4" />} loading={m.pair.isPending} onClick={generate}>
            {linked.length ? 'Hubungkan chat lain' : 'Hubungkan Telegram'}
          </Button>
        )}
      </div>
    </Card>
  );
}

function WhatsAppCard() {
  return (
    <Card className="opacity-80">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg border-2 border-ink bg-mint text-on-accent"><MessageCircle className="size-4" aria-hidden /></span> WhatsApp
          </span>
        }
        subtitle="Segera hadir."
      />
      <div className="p-5 sm:p-6">
        <Button variant="secondary" disabled>
          Belum tersedia
        </Button>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ Preferences

const OFFSET_PRESETS = [
  { label: '15 menit sebelum', value: 15 },
  { label: '30 menit sebelum', value: 30 },
  { label: '1 jam sebelum', value: 60 },
  { label: '3 jam sebelum', value: 180 },
  { label: '1 hari sebelum', value: 1440 },
];

function describeOffset(o: ReminderOffset) {
  if (o.type === 'day_before_at') return `H-1 jam ${o.time}`;
  const p = OFFSET_PRESETS.find((x) => x.value === o.minutes);
  if (p) return p.label;
  return o.minutes % 60 === 0 ? `${o.minutes / 60} jam sebelum` : `${o.minutes} menit sebelum`;
}

function PreferencesForm({ settings }: { settings: SettingsDto }) {
  const save = useSettingsMutation();
  const toast = useToast();
  const [draft, setDraft] = useState(settings);
  useEffect(() => setDraft(settings), [settings]);

  const [newOffset, setNewOffset] = useState('60');
  const [dayBeforeTime, setDayBeforeTime] = useState('20:00');
  const zones = useMemo(() => {
    try {
      return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone');
    } catch {
      return INDONESIA_TZ.map((z) => z.value);
    }
  }, []);

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);
  const offsets = draft.defaultReminderOffsets;
  const addOffset = () => {
    const o: ReminderOffset = newOffset === 'day_before' ? { type: 'day_before_at', time: dayBeforeTime } : { type: 'before', minutes: Number(newOffset) };
    if (offsets.some((x) => JSON.stringify(x) === JSON.stringify(o))) return;
    setDraft({ ...draft, defaultReminderOffsets: [...offsets, o] });
  };

  const submit = () =>
    save.mutate(draft, {
      onSuccess: () => toast.success('Pengaturan disimpan'),
      onError: toast.error,
    });

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg border-2 border-ink bg-sun text-on-accent">
              <BellRing className="size-4" aria-hidden />
            </span>
            Reminder & preferensi
          </span>
        }
        subtitle="Berlaku untuk task baru dan pengingat berikutnya."
      />
      <form
        className="space-y-6 p-5 sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Zona waktu" hint="Semua jam di web dan chat ditampilkan dalam zona ini.">
            {(id) => (
              <Select id={id} value={draft.timezone} onChange={(e) => setDraft({ ...draft, timezone: e.target.value })}>
                <optgroup label="Indonesia">
                  {INDONESIA_TZ.map((z) => (
                    <option key={z.value} value={z.value}>
                      {z.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Lainnya">
                  {zones
                    .filter((z) => !INDONESIA_TZ.some((i) => i.value === z))
                    .map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                </optgroup>
              </Select>
            )}
          </Field>
          <Field label="Ringkasan harian" hint="Azrael mengirim daftar task hari ini di jam ini.">
            {(id) => <Input id={id} type="time" value={draft.dailyDigestTime} onChange={(e) => setDraft({ ...draft, dailyDigestTime: e.target.value })} required />}
          </Field>
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm font-medium text-fg">Reminder default</legend>
          <p className="text-xs text-muted">Maksimal 5. Task tanpa jam memakai pengingat jam 09:00 di hari-H.</p>
          <ul className="flex flex-wrap gap-2">
            {offsets.length === 0 && <li className="text-sm text-muted">Tidak ada reminder default.</li>}
            {offsets.map((o, i) => (
              <li key={i} className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-surface-2 py-0.5 pr-1 pl-3 text-sm font-bold text-fg">
                {describeOffset(o)}
                <button
                  type="button"
                  aria-label={`Hapus ${describeOffset(o)}`}
                  onClick={() => setDraft({ ...draft, defaultReminderOffsets: offsets.filter((_, j) => j !== i) })}
                  className="flex size-6 cursor-pointer items-center justify-center rounded-full text-fg hover:bg-tomato hover:text-on-accent"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          {offsets.length < 5 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-52">
              <Select aria-label="Jenis reminder" value={newOffset} onChange={(e) => setNewOffset(e.target.value)}>
                {OFFSET_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
                <option value="day_before">H-1 pada jam…</option>
              </Select>
              </div>
              {newOffset === 'day_before' && (
                <Input aria-label="Jam H-1" type="time" value={dayBeforeTime} onChange={(e) => setDayBeforeTime(e.target.value)} className="w-32" />
              )}
              <Button type="button" variant="secondary" icon={<Plus className="size-4" />} onClick={addOffset}>
                Tambah
              </Button>
            </div>
          )}
        </fieldset>

        <div className="space-y-3 rounded-xl border-2 border-ink p-4">
          <Toggle
            checked={!!draft.quietHours}
            onChange={(v) => setDraft({ ...draft, quietHours: v ? { start: '22:00', end: '07:00' } : null })}
            label="Jam tenang"
            description="Reminder yang jatuh di rentang ini ditunda sampai jam tenang selesai."
          />
          {draft.quietHours && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Moon className="size-4 text-muted" aria-hidden />
              <Input
                aria-label="Mulai jam tenang"
                type="time"
                value={draft.quietHours.start}
                onChange={(e) => setDraft({ ...draft, quietHours: { ...draft.quietHours!, start: e.target.value } })}
                className="w-32"
              />
              <span className="text-sm text-muted">sampai</span>
              <Input
                aria-label="Selesai jam tenang"
                type="time"
                value={draft.quietHours.end}
                onChange={(e) => setDraft({ ...draft, quietHours: { ...draft.quietHours!, end: e.target.value } })}
                className="w-32"
              />
            </div>
          )}
        </div>

        <div className="rounded-xl border-2 border-ink p-4">
          <Toggle
            checked={draft.autoCreateProjects}
            onChange={(v) => setDraft({ ...draft, autoCreateProjects: v })}
            label="Buat project otomatis"
            description="Kalau #nama belum ada, project baru dibuat. Kalau mati, task masuk Inbox."
          />
        </div>

        <div className="flex items-center gap-3 border-t-2 border-dashed border-ink/25 pt-5">
          <Button type="submit" disabled={!dirty} loading={save.isPending}>
            Simpan perubahan
          </Button>
          {dirty && (
            <Button type="button" variant="ghost" onClick={() => setDraft(settings)}>
              Batalkan
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}

export function SettingsPage() {
  const { data: me } = useMe();
  const { data: settings, isLoading } = useSettings();
  const tz = me?.timezone ?? 'Asia/Jakarta';
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-4xl font-extrabold text-fg">
          <span className="marker">Settings</span>
        </h1>
        <p className="mt-1 text-sm text-muted">Hubungkan chat dan atur kapan Azrael mengingatkanmu.</p>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <TelegramCard tz={tz} />
        <WhatsAppCard />
      </div>
      {isLoading || !settings ? <Skeleton className="h-96" /> : <PreferencesForm settings={settings} />}
    </div>
  );
}
