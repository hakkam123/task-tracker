/**
 * Admin CLI. There is no public sign-up: users are created here.
 *
 *   npm run user:create -- --email you@example.com --name "Nama" [--password ...] [--timezone Asia/Jakarta]
 *   npm run db:migrate
 *   node dist/cli.js user:password --email you@example.com
 */
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { z } from 'zod';
import { timezoneSchema } from '@tt/shared';
import { createDb, runMigrations } from './db/client.js';
import { AuthService } from './modules/auth/auth.service.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL belum di-set');
  process.exit(1);
}

async function promptPassword(): Promise<string> {
  if (!process.stdin.isTTY) throw new Error('Gunakan --password saat tidak interaktif');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const pw = await rl.question('Password (min 8 karakter): ');
  rl.close();
  return pw;
}

const [command, ...rest] = process.argv.slice(2);
const { values } = parseArgs({
  args: rest,
  options: {
    email: { type: 'string' },
    name: { type: 'string' },
    password: { type: 'string' },
    timezone: { type: 'string' },
  },
});

const { db, pool } = createDb(databaseUrl);
try {
  switch (command) {
    case 'migrate': {
      await runMigrations(db);
      console.log('Migrasi selesai.');
      break;
    }
    case 'user:create': {
      const input = z
        .object({
          email: z.email(),
          name: z.string().min(1),
          password: z.string().min(8, 'Password minimal 8 karakter'),
          timezone: timezoneSchema.optional(),
        })
        .parse({ ...values, password: values.password ?? (await promptPassword()) });
      const user = await new AuthService(db, 30).createUser(input);
      console.log(`User dibuat: #${user.id} ${user.name} <${user.email}> (${user.timezone})`);
      break;
    }
    case 'user:password': {
      const email = z.email().parse(values.email);
      const password = z.string().min(8).parse(values.password ?? (await promptPassword()));
      const ok = await new AuthService(db, 30).setPassword(email, password);
      console.log(ok ? 'Password diperbarui.' : `User ${email} tidak ditemukan.`);
      if (!ok) process.exitCode = 1;
      break;
    }
    default:
      console.log('Perintah: migrate | user:create | user:password');
      process.exitCode = 1;
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
