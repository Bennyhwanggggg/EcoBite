// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountMobileElement, type MountedMobileHarness } from '../__tests__/helpers/mobileTestHarness';
import { motion } from '../theme';
import { easeOutCubic, useEasedNumber } from './useEasedNumber';

describe('a number that moves to show a change', () => {
  let harness: MountedMobileHarness | null = null;
  let seen: number[] = [];

  function Probe({ from, to, animate }: { from: number; to: number; animate: boolean }) {
    const value = useEasedNumber(from, to, { animate });
    seen.push(value);
    return React.createElement('span', null, String(Math.round(value)));
  }

  const mount = async (props: { from: number; to: number; animate: boolean }) => {
    seen = [];
    harness = await mountMobileElement(React.createElement(Probe, props));
    return harness;
  };

  const pass = async (ms: number) => {
    await act(async () => {
      vi.advanceTimersByTime(ms);
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(async () => {
    await harness?.unmount();
    harness = null;
    vi.useRealTimers();
  });

  it('starts where things stood, moves quickly at first, and lands exactly on where they stand', async () => {
    const app = await mount({ from: 3, to: 20, animate: true });
    expect(seen[0]).toBe(3);
    await pass(motion.duration.reveal / 4);
    const early = seen[seen.length - 1]!;
    // Ease-out: well past a quarter of the way after a quarter of the time.
    expect(early).toBeGreaterThan(3 + 17 * 0.4);
    expect(early).toBeLessThan(20);
    await pass(motion.duration.reveal);
    expect(seen[seen.length - 1]).toBe(20);
    expect(app.getTextContent()).toBe('20');
    // It never passes the value it is going to, and never goes back.
    for (let i = 1; i < seen.length; i += 1) {
      expect(seen[i]!).toBeGreaterThanOrEqual(seen[i - 1]!);
      expect(seen[i]!).toBeLessThanOrEqual(20);
    }
    // Nothing is left ticking once it has arrived.
    const draws = seen.length;
    await pass(2_000);
    expect(seen.length).toBe(draws);
  });

  it('is the final value from the first draw when motion is reduced or nothing changed', async () => {
    await mount({ from: 3, to: 20, animate: false });
    expect(seen).toEqual([20]);
    await pass(2_000);
    expect(seen).toEqual([20]);
    await harness!.unmount();
    await mount({ from: 20, to: 20, animate: true });
    expect(seen).toEqual([20]);
  });

  it('stops when the sheet it is in closes', async () => {
    await mount({ from: 0, to: 10, animate: true });
    await pass(80);
    const draws = seen.length;
    await harness!.unmount();
    harness = null;
    await pass(2_000);
    expect(seen.length).toBe(draws);
  });

  it('eases out: fast, then settling', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875, 6);
    expect(easeOutCubic(-3)).toBe(0);
    expect(easeOutCubic(7)).toBe(1);
  });
});
