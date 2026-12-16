import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb, runMigrations } from './db/client.js';

const config = loadConfig();
const { db, pool } = createDb(config.DATABASE_URL);

if (config.RUN_MIGRATIONS) await runMigrations(db);

const app = await buildApp({ config, db });

// Housekeeping: drop expired sessions once an hour.
const sessionSweep = setInterval(() => {
  app.services.auth.purgeExpiredSessions().catch((err) => app.log.warn({ err }, 'session sweep failed'));
}, 3_600_000);
sessionSweep.unref();

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  clearInterval(sessionSweep);
  await app.close();
  await pool.end();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: config.HOST, port: config.PORT });
