import { useEffect, useId, useMemo, useRef } from 'react';
import rigSvg from '@mascot/rig.svg?raw';
import type { Mood } from '@/lib/mascot';
import { cx } from './ui';

/** Where the pupils look for moods that have a natural gaze (rig units). */
const GAZE: Partial<Record<Mood, [number, number]>> = { curious: [-7, 7], confused: [-7, -7], alert: [0, -3] };
const FOLLOWS: Mood[] = ['idle', 'hello', 'alert'];

/**
 * Azrael, drawn inline from the generated rig so CSS can move each part.
 * `follow`: the eyes follow the pointer (idle/hello/alert only).
 * The rig is our own build output (scripts/build-mascot.mjs), not user content.
 */
export function Azrael({
  mood = 'idle',
  size = 160,
  follow = false,
  label,
  className,
}: {
  mood?: Mood;
  size?: number;
  follow?: boolean;
  /** Accessible name; omit for decorative use. */
  label?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Each instance needs its own filter id: a filter inside a hidden copy would otherwise break the rest.
  const id = `az${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const html = useMemo(() => rigSvg.replaceAll('az-stk', id), [id]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fixed = GAZE[mood];
    el.style.setProperty('--gx', `${fixed?.[0] ?? 0}px`);
    el.style.setProperty('--gy', `${fixed?.[1] ?? 0}px`);
    if (!follow || !FOLLOWS.includes(mood)) return;

    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height * 0.42);
        const d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, d / 260) * 9;
        el.style.setProperty('--gx', `${((dx / d) * k).toFixed(1)}px`);
        el.style.setProperty('--gy', `${((dy / d) * k).toFixed(1)}px`);
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
    };
  }, [mood, follow]);

  return (
    <div
      ref={ref}
      className={cx('az', `m-${mood}`, className)}
      style={{ width: size, height: size }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
