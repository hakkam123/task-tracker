import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().url(),
  /** Signs cookies. At least 32 chars. */
  SESSION_SECRET: z.string().min(32),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  /** Set to "true" behind HTTPS (production). */
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  RUN_MIGRATIONS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  LOGIN_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(5),

  /** How often the reminder worker polls the database. */
  REMINDER_POLL_SECONDS: z.coerce.number().int().min(5).max(600).default(30),
  /** From @BotFather. Empty = Telegram bot disabled. */
  TELEGRAM_BOT_TOKEN: z.string().default(''),
  /** Ask an LLM when the rule-based parser cannot read a message. */
  LLM_FALLBACK: z.enum(['on', 'off']).default('off'),
  GROQ_API_KEY: z.string().default(''),
  GROQ_MODEL: z.string().default('llama-3.3-70b-versatile'),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
  }
  if (parsed.data.LLM_FALLBACK === 'on' && !parsed.data.GROQ_API_KEY) {
    throw new Error('Invalid environment:\n  GROQ_API_KEY wajib diisi bila LLM_FALLBACK=on');
  }
  return parsed.data;
}
