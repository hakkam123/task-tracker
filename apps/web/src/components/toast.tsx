import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { cx } from './ui';

type Tone = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  tone: Tone;
  text: string;
}

const Ctx = createContext<{ push: (tone: Tone, text: string) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((tone: Tone, text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, tone, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 3500);
  }, []);
  const Icon = { success: CheckCircle2, error: XCircle, info: Info };
  return (
    <Ctx.Provider value={{ push }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:right-6 sm:left-auto sm:items-end" aria-live="polite">
        {toasts.map((t) => {
          const I = Icon[t.tone];
          return (
            <div
              key={t.id}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className="sticker pointer-events-auto flex w-full max-w-sm items-center gap-3 px-3 py-2.5 text-sm font-semibold text-fg"
            >
              <span
                className={cx(
                  'flex size-8 shrink-0 items-center justify-center rounded-lg border-2 border-ink text-on-accent',
                  t.tone === 'success' && 'bg-mint',
                  t.tone === 'error' && 'bg-tomato',
                  t.tone === 'info' && 'bg-sky',
                )}
                aria-hidden
              >
                <I className="size-4" />
              </span>
              <p className="flex-1">{t.text}</p>
              <button
                type="button"
                aria-label="Tutup"
                className="cursor-pointer text-muted hover:text-fg"
                onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}
              >
                <X className="size-4" />
              </button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useToast outside ToastProvider');
  return {
    success: (t: string) => ctx.push('success', t),
    info: (t: string) => ctx.push('info', t),
    error: (e: unknown) => ctx.push('error', e instanceof ApiError || e instanceof Error ? e.message : String(e)),
  };
}
