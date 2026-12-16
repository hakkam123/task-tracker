import type { z } from 'zod';
import type { UserRow } from '../db/schema.js';
import { unauthorized } from './errors.js';

/** Validates with zod; failures become 400 responses via the error handler. */
export const parse = <T extends z.ZodType>(schema: T, value: unknown): z.infer<T> => schema.parse(value);

export function requireUser(req: { user: UserRow | null }): UserRow {
  if (!req.user) throw unauthorized();
  return req.user;
}
