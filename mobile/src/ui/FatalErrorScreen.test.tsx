// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MockAppStateController,
  mountMobileElement,
  type MountedMobileHarness,
} from '../__tests__/helpers/mobileTestHarness';
import {
  buildReactNativeMockModule,
  buildSvgMockModule,
} from '../__tests__/helpers/rnComponentMocks';
import type { FatalError } from '../state/fatalError';

vi.mock('react-native', () => buildReactNativeMockModule(new MockAppStateController()));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('react-native-svg', () => buildSvgMockModule());

const { FatalErrorScreen } = await import('./FatalErrorScreen');

describe('FatalErrorScreen', () => {
  let screen: MountedMobileHarness | null = null;
  const taps: string[] = [];

  async function mount(error: FatalError) {
    taps.length = 0;
    screen = await mountMobileElement(
      React.createElement(FatalErrorScreen, {
        error,
        onRetry: () => taps.push('retry'),
        onStartNew: () => taps.push('startNew'),
      }),
    );
    return screen;
  }

  afterEach(async () => {
    await screen?.unmount();
    screen = null;
  });

  it('announces a world error as an alert and reloads on its one action', async () => {
    const app = await mount({ kind: 'world', detail: 'WebGL context lost' });
    const alert = app.container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain('Your world stopped');
    expect(alert!.textContent).toContain('Details: WebGL context lost');

    const buttons = Array.from(app.container.querySelectorAll('button')).map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(buttons).toEqual(['Reload World']);
    expect(await app.pressByLabel('Reload World')).toBe(true);
    expect(taps).toEqual(['retry']);
  });

  it('captures touches so nothing behind it can be used', async () => {
    const app = await mount({ kind: 'world', detail: 'x' });
    const root = app.container.firstElementChild as HTMLElement;
    // No `box-none` / `none`: the screen itself takes the touches.
    expect(root.getAttribute('data-pointer-events')).toBeNull();
    expect(root.querySelector('[data-pointer-events]')).toBeNull();
  });

  it('stacks above the title screen and the tour, which set their own z-order', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const zIndexes = (file: string) =>
      Array.from(readFileSync(resolve(here, file), 'utf8').matchAll(/zIndex:\s*(\d+)/g)).map(
        (m) => Number(m[1]),
      );
    const own = zIndexes('FatalErrorScreen.tsx');
    expect(own).toHaveLength(1);
    const others = [...zIndexes('TitleScreen.tsx'), ...zIndexes('OnboardingTour.tsx')];
    expect(others.length).toBeGreaterThan(0);
    expect(own[0]).toBeGreaterThan(Math.max(...others));
  });

  it('wires Try Again and Start a New World for a save the device could not read', async () => {
    const app = await mount({ kind: 'save', reason: 'storage' });
    expect(app.getTextContent()).toContain('Your saved world could not be read');
    expect(app.getTextContent()).not.toContain('Details:');
    expect(await app.pressByLabel('Try Again')).toBe(true);
    expect(await app.pressByLabel('Start a New World')).toBe(true);
    expect(taps).toEqual(['retry', 'startNew']);
  });

  it('offers only a new world for a damaged save', async () => {
    const app = await mount({ kind: 'save', reason: 'damaged' });
    expect(app.findByLabel('Try Again')).toBeNull();
    expect(await app.pressByLabel('Start a New World')).toBe(true);
    expect(taps).toEqual(['startNew']);
  });
});
