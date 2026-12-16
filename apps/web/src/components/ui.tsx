import { clsx } from 'clsx';
import { Loader2 } from 'lucide-react';
import { createPortal } from 'react-dom';
import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import type { Priority, TaskStatus } from '@tt/shared';
import { PRIORITY_LABEL, STATUS_LABEL } from '@/lib/format';
import type { Mood } from '@/lib/mascot';
import { Azrael } from './Azrael';

export const cx = clsx;

// ------------------------------------------------------------------ Button

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
const VARIANT: Record<Variant, string> = {
  primary: 'sticker-sm press bg-sun text-on-accent',
  secondary: 'sticker-sm press bg-surface text-fg',
  outline: 'sticker-sm press bg-surface text-fg',
  danger: 'sticker-sm press bg-tomato text-on-accent',
  ghost: 'rounded-xl text-fg hover:bg-surface-2',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md';
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, icon, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        'inline-flex cursor-pointer items-center justify-center gap-2 font-bold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-55',
        size === 'sm' ? 'h-9 px-3 text-sm' : 'h-11 px-4 text-[15px]',
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

/** Square icon button; `label` is required for screen readers. The tone colours its hover fill. */
export function IconButton({
  label,
  className,
  children,
  tone = 'default',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; tone?: 'default' | 'success' | 'info' | 'warn' | 'danger' }) {
  const tones = {
    default: 'hover:bg-surface-2',
    success: 'hover:bg-mint hover:text-on-accent',
    info: 'hover:bg-sky hover:text-on-accent',
    warn: 'hover:bg-sun hover:text-on-accent',
    danger: 'hover:bg-tomato hover:text-on-accent',
  };
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border-2 border-transparent text-fg transition-colors duration-150 hover:border-ink disabled:opacity-50',
        tones[tone],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ Card

export function Card({ className, children, as: As = 'section' }: { className?: string; children: ReactNode; as?: 'section' | 'div' | 'article' }) {
  return <As className={cx('sticker', className)}>{children}</As>;
}

export function CardHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-6">
      <div className="min-w-0">
        <h2 className="text-xl font-extrabold text-fg">{title}</h2>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

// ------------------------------------------------------------------ Badges

const STATUS_STYLE: Record<TaskStatus, string> = {
  todo: 'bg-surface text-fg',
  doing: 'bg-sky text-on-accent',
  waiting: 'bg-grape text-on-accent',
  done: 'bg-mint text-on-accent',
  cancelled: 'bg-surface-2 text-muted line-through',
};

export function StatusBadge({ status }: { status: TaskStatus }) {
  return (
    <span className={cx('inline-flex items-center rounded-lg border-2 border-ink px-2 py-px text-xs font-bold whitespace-nowrap', STATUS_STYLE[status])}>
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Only "high" gets a loud chip; normal and low stay quiet so the list doesn't shout. */
export function PriorityBadge({ priority }: { priority: Priority }) {
  if (priority === 'high')
    return (
      <span className="inline-flex items-center rounded-lg border-2 border-ink bg-tomato px-2 py-px text-xs font-bold whitespace-nowrap text-on-accent">
        !! {PRIORITY_LABEL.high}
      </span>
    );
  return <span className="text-xs font-semibold whitespace-nowrap text-muted">{PRIORITY_LABEL[priority]}</span>;
}

export function ProjectChip({ name, color }: { name: string; color: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 truncate text-sm font-semibold text-fg">
      <span className="size-3 shrink-0 rounded-full border-2 border-ink" style={{ backgroundColor: color }} aria-hidden />
      <span className="truncate">{name}</span>
    </span>
  );
}

export function CountBadge({ children, tone = 'brand' }: { children: ReactNode; tone?: 'brand' | 'red' | 'muted' }) {
  const t = {
    brand: 'bg-ink text-bg',
    red: 'bg-tomato text-on-accent border-2 border-ink',
    muted: 'bg-surface-2 text-fg',
  }[tone];
  return <span className={cx('inline-flex min-w-6 items-center justify-center rounded-full px-1.5 text-xs leading-5 font-extrabold tabular-nums', t)}>{children}</span>;
}

// ------------------------------------------------------------------ Form controls

/** Full width unless the caller passes its own width (w-*). */
const width = (className?: string) => (/(^|\s)w-/.test(className ?? '') ? undefined : 'w-full');

const field =
  'h-11 rounded-xl border-2 border-ink bg-surface px-3 text-[15px] text-fg placeholder:text-muted/80 transition-shadow focus:shadow-[3px_3px_0_var(--color-sun)] focus:outline-none disabled:opacity-60';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx(field, width(className), className)} {...rest} />;
});

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(field, width(className), 'cursor-pointer pr-8 font-semibold', className)} {...rest}>
      {children}
    </select>
  );
}

export const textareaClass = cx(field, 'h-auto w-full py-2.5');

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-bold text-fg">
        {label}
      </label>
      {children(id)}
      {error ? (
        <p className="text-sm font-semibold text-tomato" role="alert">
          {error}
        </p>
      ) : (
        hint && <p className="text-xs text-muted">{hint}</p>
      )}
    </div>
  );
}

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span>
        <span className="block text-sm font-bold text-fg">{label}</span>
        {description && <span className="block text-xs text-muted">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-ink transition-colors', checked ? 'bg-mint' : 'bg-surface-2')}
      >
        <span
          className={cx(
            'absolute top-0.5 left-0.5 size-5 rounded-full border-2 border-ink bg-surface transition-transform duration-200',
            checked ? 'translate-x-5' : 'translate-x-0',
          )}
        />
      </button>
    </label>
  );
}

// ------------------------------------------------------------------ Feedback

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('size-5 animate-spin text-fg', className)} aria-label="Memuat" />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-xl bg-surface-2', className)} aria-hidden />;
}

export function EmptyState({ mood = 'idle', title, children }: { mood?: Mood; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-8 text-center">
      <Azrael mood={mood} size={112} className="mb-2" />
      <p className="text-lg font-extrabold text-fg">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ Popover menu

export function Menu({
  trigger,
  children,
  align = 'right',
}: {
  trigger: (props: { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // The panel is portalled to <body> with fixed coordinates, so cards with overflow-hidden
  // can't clip it; it opens upward when there is no room below the trigger.
  useLayoutEffect(() => {
    if (!open) return setPos(null);
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const p = panel.current;
      if (!a || !p) return;
      const gap = 8;
      const h = p.offsetHeight;
      const w = p.offsetWidth;
      const below = a.bottom + gap + h <= window.innerHeight - gap;
      const top = below ? a.bottom + gap : Math.max(gap, a.top - gap - h);
      const raw = align === 'right' ? a.right - w : a.left;
      setPos({ top, left: Math.min(Math.max(gap, raw), window.innerWidth - w - gap) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !panel.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={anchor} className="relative inline-block">
      {trigger({ onClick: () => setOpen((o) => !o), 'aria-expanded': open, 'aria-haspopup': 'menu' })}
      {open &&
        createPortal(
          <div
            ref={panel}
            role="menu"
            style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: 'hidden' }}
            className="sticker fixed z-50 min-w-48 overflow-hidden py-1.5"
          >
            {children(() => setOpen(false))}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function MenuItem({ onClick, children, icon, danger }: { onClick: () => void; children: ReactNode; icon?: ReactNode; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cx(
        'flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2.5 text-left text-sm font-semibold text-fg transition-colors',
        danger ? 'hover:bg-tomato hover:text-on-accent' : 'hover:bg-sun hover:text-on-accent',
      )}
    >
      {icon}
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ Drawer

export function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end sm:p-3">
      <div className="absolute inset-0 bg-[#1f1b2e]/45" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="sticker relative flex h-full w-full max-w-lg flex-col overflow-y-auto rounded-none outline-none sm:rounded-[1.25rem]"
      >
        {children}
      </div>
    </div>
  );
}
