import mysql from 'mysql2/promise';
import { createDb, runMigrations } from '../src/db/client.js';
import { TEST_DATABASE_URL } from './env.js';

/** Recreates the test database from scratch and applies every migration. */
export default async function setup() {
  const url = new URL(TEST_DATABASE_URL);
  const dbName = url.pathname.replace(/^\//, '');
  if (!/test/i.test(dbName)) throw new Error(`Refusing to reset non-test database "${dbName}"`);
  url.pathname = '/';
  const admin = await mysql.createConnection({ uri: url.toString() });
  await admin.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
  await admin.query(`CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.end();

  const { db, pool } = createDb(TEST_DATABASE_URL);
  await runMigrations(db);
  await pool.end();
}
