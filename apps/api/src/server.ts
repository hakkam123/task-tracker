import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb, runMigrations } from './db/client.js';
import type { ChannelAdapter } from './modules/channels/channel.js';
import { TelegramAdapter } from './modules/channels/telegram.adapter.js';
import { ChatService } from './modules/chat/chat.service.js';
import { GroqTaskLlm } from './modules/chat/llm.js';

const config = loadConfig();
const { db, pool } = createDb(config.DATABASE_URL);

if (config.RUN_MIGRATIONS) await runMigrations(db);

const app = await buildApp({ config, db });
const log = app.log;

// ---- chat channels ----
const llm =
  config.LLM_FALLBACK === 'on' ? new GroqTaskLlm(config.GROQ_API_KEY, config.GROQ_MODEL, log.child({ mod: 'llm' })) : null;
const chat = new ChatService({ ...app.services, llm, log: log.child({ mod: 'chat' }) });

const adapters: ChannelAdapter[] = [];
if (config.TELEGRAM_BOT_TOKEN) adapters.push(new TelegramAdapter(config.TELEGRAM_BOT_TOKEN, log.child({ mod: 'telegram' })));
else log.warn('TELEGRAM_BOT_TOKEN kosong: bot Telegram tidak dijalankan');

for (const adapter of adapters) {
  await adapter.start({
    onMessage: (m) => chat.handleMessage(m, adapter.supportsButtons),
    onAction: (a) => chat.handleAction(a),
  });
}
log.info({ channels: adapters.map((a) => a.channel), llmFallback: !!llm }, 'chat ready');

// Housekeeping: drop expired sessions once an hour.
const sessionSweep = setInterval(() => {
  app.services.auth.purgeExpiredSessions().catch((err) => log.warn({ err }, 'session sweep failed'));
}, 3_600_000);
sessionSweep.unref();

const shutdown = async (signal: string) => {
  log.info({ signal }, 'shutting down');
  clearInterval(sessionSweep);
  await Promise.allSettled(adapters.map((a) => a.stop()));
  await app.close();
  await pool.end();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: config.HOST, port: config.PORT });
