/** Service-worker cache for GET /api/v1/* (see vite.config.ts). */
export const API_CACHE = 'tt-api';

/** Drop cached API responses so the next person on this device sees nothing offline. */
export const clearApiCache = () => (typeof caches === 'undefined' ? Promise.resolve(false) : caches.delete(API_CACHE));

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export async function api<T>(path: string, opts: { method?: Method; body?: unknown } = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  // Offline the app is read-only: refuse writes up front instead of letting them hang.
  if (method !== 'GET' && typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ApiError(0, 'offline', 'Sedang offline. Perubahan baru bisa disimpan setelah tersambung lagi.');
  }
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'include',
      headers: opts.body !== undefined ? { 'content-type': 'application/json' } : {},
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', 'Tidak bisa terhubung ke server. Cek koneksi.');
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as { error?: string; message?: string; details?: unknown } | null;
  if (!res.ok) {
    throw new ApiError(res.status, data?.error ?? 'error', data?.message ?? 'Terjadi kesalahan', data?.details);
  }
  return data as T;
}

/** Builds "?a=1&b=x" skipping empty values. */
export function qs(params: Record<string, string | number | boolean | string[] | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) continue;
    sp.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}
