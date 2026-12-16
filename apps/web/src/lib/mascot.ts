import { useEffect, useRef, useState } from 'react';

export type Mood = 'idle' | 'hello' | 'celebrate' | 'sleep' | 'curious' | 'alert' | 'confused' | 'shy';

interface Reaction {
  mood: Mood;
  ms: number;
}

/**
 * App-wide reactions: anything can make Azrael react (a task marked done, typing in
 * quick-add, a parse error) without knowing where the owl is drawn.
 */
const bus = new EventTarget();

export const mascot = {
  react(mood: Mood, ms = 2400) {
    bus.dispatchEvent(new CustomEvent<Reaction>('react', { detail: { mood, ms } }));
  },
};

/**
 * The mood to show: a transient reaction while one is active, otherwise `base`.
 * `nonce` changes whenever an animation should restart (e.g. a second celebration).
 */
export function useMascotMood(base: Mood, { greet = false }: { greet?: boolean } = {}) {
  const [reaction, setReaction] = useState<Reaction | null>(greet ? { mood: 'hello', ms: 2200 } : null);
  const [nonce, setNonce] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const on = (e: Event) => {
      const r = (e as CustomEvent<Reaction>).detail;
      setReaction((prev) => {
        if (prev?.mood !== r.mood || r.mood === 'celebrate') setNonce((x) => x + 1);
        return r;
      });
    };
    bus.addEventListener('react', on);
    return () => bus.removeEventListener('react', on);
  }, []);

  useEffect(() => {
    if (!reaction) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setReaction(null), reaction.ms);
    return () => clearTimeout(timer.current);
  }, [reaction]);

  return { mood: reaction?.mood ?? base, nonce };
}
