import { DateTime } from 'luxon';
import { z } from 'zod';
import { PRIORITIES, type Priority } from '@tt/shared';

export interface LlmDraft {
  title: string;
  dueAt: Date | null;
  project: string | null;
  priority: Priority | null;
}

export interface LlmContext {
  now: Date;
  timezone: string;
  /** Names of the user's existing projects, so the model can file the task without a #tag. */
  projects?: readonly string[];
}

/** Fallback interpreter for messages the rule-based parser could not fully read. */
export interface TaskLlm {
  parse(text: string, ctx: LlmContext): Promise<LlmDraft | null>;
}

const outputSchema = z.object({
  title: z.string().trim().min(1).max(255),
  due: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/)
    .nullable(),
  project: z
    .string()
    .trim()
    .regex(/^[\p{L}\p{N}_-]+$/u)
    .max(80)
    .nullable()
    .catch(null),
  priority: z.enum(PRIORITIES).nullable().catch(null),
});

export function buildPrompt(text: string, now: Date, timezone: string, projects: readonly string[] = []) {
  const local = DateTime.fromJSDate(now, { zone: timezone }).setLocale('id');
  const system = [
    'Kamu mengubah pesan bahasa Indonesia menjadi task. Balas HANYA JSON:',
    '{"title": string, "due": "YYYY-MM-DDTHH:mm" | null, "project": string | null, "priority": "low"|"normal"|"high"|null}',
    'Aturan:',
    `- Sekarang ${local.toFormat("cccc, d LLLL yyyy 'jam' HH:mm")} (zona ${timezone}). "due" adalah waktu lokal zona itu.`,
    '- title: ringkas dan jelas (maks. 8 kata), berupa kalimat perintah, inti pekerjaannya saja. Pertahankan istilah/singkatan penting (mis. STO), buang kata waktu, #project, !prioritas, dan basa-basi ("bakal ada", "harus", "nanti").',
    '- due null bila pesan tidak menyebut waktu. Bila hanya tanggal tanpa jam, pakai 09:00.',
    '- Waktu sholat perkiraan: subuh 04:30, dzuhur 12:00, ashar 15:00, maghrib 18:00, isya 19:00. "sebelum X" = 30 menit sebelum X.',
    '- "akhir pekan"/"weekend" = Sabtu terdekat. "akhir bulan" = tanggal terakhir bulan ini.',
    projects.length
      ? `- project: kata setelah # tanpa tanda #. Tanpa #, pilih salah satu project yang ada bila pesan jelas menyebutnya: ${projects.map((p) => JSON.stringify(p)).join(', ')}. Selain itu null.`
      : '- project: kata setelah # tanpa tanda #, atau null.',
    '- priority: !tinggi=high, !rendah=low, selain itu null.',
    '- Jangan mengarang waktu yang tidak disebut.',
  ].join('\n');
  return { system, user: text };
}

/** Converts validated model output into a draft; drops due dates in the past. */
export function toDraft(raw: unknown, now: Date, timezone: string): LlmDraft | null {
  const parsed = outputSchema.safeParse(raw);
  if (!parsed.success) return null;
  const o = parsed.data;
  let dueAt: Date | null = null;
  if (o.due) {
    const dt = DateTime.fromISO(o.due.replace(' ', 'T'), { zone: timezone });
    if (dt.isValid && dt.toMillis() > now.getTime() - 60_000) dueAt = dt.toJSDate();
  }
  return { title: o.title, dueAt, project: o.project, priority: o.priority };
}

/** Groq's OpenAI-compatible chat completions endpoint (free tier). */
export class GroqTaskLlm implements TaskLlm {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly log: { warn(obj: object, msg: string): void },
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async parse(text: string, ctx: LlmContext): Promise<LlmDraft | null> {
    const { system, user } = buildPrompt(text, ctx.now, ctx.timezone, ctx.projects);
    try {
      const res = await this.fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          temperature: 0,
          max_tokens: 200,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        this.log.warn({ status: res.status, body: (await res.text()).slice(0, 300) }, 'groq request failed');
        return null;
      }
      const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = body.choices?.[0]?.message?.content;
      if (!content) return null;
      return toDraft(JSON.parse(content), ctx.now, ctx.timezone);
    } catch (err) {
      this.log.warn({ err }, 'groq parse failed');
      return null;
    }
  }
}
