import { useEffect, useState } from 'react';

import { motion } from '../theme';

/** How often the eased value is redrawn. Twenty-five frames a second is plenty for a number and a bar. */
const FRAME_MS = 40;

/** Starts fast and settles, so a count lands gently on its final value. */
export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return 1 - (1 - clamped) ** 3;
}

/**
 * A number that moves from `from` to `to` once, when the component mounts, to show a
 * change that has just happened. With `animate` false (Reduce Motion, or nothing changed)
 * it is `to` from the first draw.
 */
export function useEasedNumber(
  from: number,
  to: number,
  options: { animate: boolean; durationMs?: number },
): number {
  const durationMs = options.durationMs ?? motion.duration.reveal;
  // Decided once, at mount: this shows the change that was new when the sheet opened.
  const [start] = useState(() => ({
    from,
    moving: options.animate && from !== to && durationMs > 0,
  }));
  const [progress, setProgress] = useState(start.moving ? 0 : 1);

  useEffect(() => {
    if (!start.moving) return undefined;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const t = (Date.now() - startedAt) / durationMs;
      if (t >= 1) clearInterval(timer);
      setProgress(Math.min(1, t));
    }, FRAME_MS);
    return () => clearInterval(timer);
  }, [start, durationMs]);

  return progress >= 1 ? to : start.from + (to - start.from) * easeOutCubic(progress);
}
