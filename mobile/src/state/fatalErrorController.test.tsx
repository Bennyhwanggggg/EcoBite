// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ShellToWorldMessage } from '../bridge/messages';
import {
  FaultInjectingAsyncStorage,
  MockAppStateController,
  mountMobileElement,
  type MountedMobileHarness,
} from '../__tests__/helpers/mobileTestHarness';
import {
  buildMockWebViewComponent,
  buildReactNativeMockModule,
  buildSvgMockModule,
  createMockWebViewControl,
} from '../__tests__/helpers/rnComponentMocks';

const storage = new FaultInjectingAsyncStorage();
const appState = new MockAppStateController();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) => storage.setItem(key, value),
    removeItem: (key: string) => storage.removeItem(key),
  },
}));
vi.mock('react-native', () => buildReactNativeMockModule(appState));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('react-native-svg', () => buildSvgMockModule());
vi.mock('react-native-webview', () => buildMockWebViewComponent(createMockWebViewControl()));

const { createEmptyShellSave, flushAutosaveQueue, resetAutosaveStateForTests, SAVE_KEY } =
  await import('../persistence/autosave');
const { useGameController } = await import('./useGameController');

type Controller = ReturnType<typeof useGameController>;

describe('game controller fatal errors', () => {
  let harness: MountedMobileHarness | null = null;
  let ctrl: Controller;
  let posted: ShellToWorldMessage[] = [];
  let reloads = 0;
  let warnSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  async function mountController(): Promise<void> {
    const bridgeRef = {
      current: {
        post: (message: ShellToWorldMessage) => {
          posted.push(message);
        },
        reload: () => {
          reloads += 1;
        },
      },
    };
    function Probe() {
      ctrl = useGameController({ bridgeRef: bridgeRef as never });
      return null;
    }
    harness = await mountMobileElement(React.createElement(Probe));
    await act(async () => {
      await Promise.resolve();
    });
  }

  function storeSavedWorld(): string {
    const save = createEmptyShellSave();
    save.onboardingComplete = true;
    const json = JSON.stringify(save);
    storage.data.set(SAVE_KEY, json);
    return json;
  }

  beforeEach(() => {
    storage.reset();
    appState.reset();
    resetAutosaveStateForTests();
    posted = [];
    reloads = 0;
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await harness?.unmount();
    harness = null;
    await flushAutosaveQueue();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('holds a world error on screen, logs it, and clears it when the world is reloaded', async () => {
    await mountController();
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:ready' });
      ctrl.startPlay();
      ctrl.finishTour();
      ctrl.setSheet('insights');
    });
    expect(ctrl.fatalError).toBeNull();

    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:error', message: 'Missing #app root' });
    });
    expect(ctrl.fatalError).toEqual({ kind: 'world', detail: 'Missing #app root' });
    // A sheet would cover the error screen.
    expect(ctrl.sheet).toBeNull();
    expect(ctrl.eventLog.events.map((e) => [e.category, e.text])).toEqual([
      ['system', 'World view error: Missing #app root'],
    ]);

    posted = [];
    await act(async () => {
      ctrl.retryAfterFatalError();
    });
    expect(reloads).toBe(1);
    expect(ctrl.fatalError).toBeNull();

    // The reloaded world announces itself and is put back into play.
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:ready' });
    });
    expect(posted.some((m) => m.type === 'shell:mode' && m.mode === 'play')).toBe(true);
    expect(ctrl.phase).toBe('play');

    // If the reload did not help, the error comes back.
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:error', message: 'Missing #app root' });
    });
    expect(ctrl.fatalError).toEqual({ kind: 'world', detail: 'Missing #app root' });
    expect(ctrl.eventLog.events).toHaveLength(1);
    expect(ctrl.eventLog.events[0]!.count).toBe(2);
  });

  it('cannot be dismissed as a failed save, and has nothing to do when there is no error', async () => {
    await mountController();
    await act(async () => {
      ctrl.retryAfterFatalError();
      ctrl.startNewAfterFailedLoad();
    });
    expect(reloads).toBe(0);

    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:error', message: '' });
      ctrl.startNewAfterFailedLoad();
    });
    expect(ctrl.fatalError).toEqual({ kind: 'world', detail: '' });
    expect(ctrl.eventLog.events[0]!.text).toBe('World view error: World runtime error');
  });

  it('blocks on a save the device could not read, keeps it untouched, and loads it on retry', async () => {
    const savedJson = storeSavedWorld();
    storage.mode = 'read_error';
    await mountController();

    expect(ctrl.fatalError).toEqual({ kind: 'save', reason: 'storage' });
    expect(ctrl.phase).toBe('loading');
    expect(ctrl.hasSavedWorld).toBe(false);
    expect(ctrl.eventLog.events.map((e) => [e.category, e.text])).toEqual([
      ['system', 'Could not read your saved world from this device’s storage.'],
    ]);

    // Still unreadable: the error stays, and nothing was written over the save.
    await act(async () => {
      ctrl.retryAfterFatalError();
      await Promise.resolve();
    });
    await flushAutosaveQueue();
    expect(ctrl.fatalError).toEqual({ kind: 'save', reason: 'storage' });
    expect(storage.setItemCalls).toBe(0);
    expect(storage.data.get(SAVE_KEY)).toBe(savedJson);

    storage.mode = 'healthy';
    await act(async () => {
      ctrl.retryAfterFatalError();
      await Promise.resolve();
    });
    expect(ctrl.fatalError).toBeNull();
    expect(ctrl.phase).toBe('title');
    expect(ctrl.hasSavedWorld).toBe(true);
    // The failure is still on record after the save loaded.
    expect(ctrl.eventLog.events.map((e) => e.category)).toEqual(['system']);
    expect(ctrl.eventLog.events[0]!.count).toBe(2);
  });

  it('blocks on a damaged save until the player starts a new world', async () => {
    storage.data.set(SAVE_KEY, '{"version":3,"onboardingComplete":true,"meals":[{"id":"m1"');
    await mountController();

    expect(ctrl.fatalError).toEqual({ kind: 'save', reason: 'damaged' });
    expect(ctrl.phase).toBe('loading');
    expect(ctrl.eventLog.events.map((e) => e.text)).toEqual([
      'Your saved world is damaged and could not be opened.',
    ]);
    await flushAutosaveQueue();
    expect(storage.setItemCalls).toBe(0);

    await act(async () => {
      ctrl.startNewAfterFailedLoad();
    });
    expect(ctrl.fatalError).toBeNull();
    expect(ctrl.phase).toBe('title');
    expect(ctrl.hasSavedWorld).toBe(false);
    expect(ctrl.eventLog.events).toHaveLength(1);
  });

  it('deals with an unopenable save before a world error that arrived with it', async () => {
    storage.data.set(SAVE_KEY, 'not a save');
    await mountController();
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:error', message: 'Missing #app root' });
    });
    // The save comes first: there is nothing to reload the world into yet.
    expect(ctrl.fatalError).toEqual({ kind: 'save', reason: 'damaged' });
    expect(ctrl.eventLog.events.map((e) => e.text)).toEqual([
      'Your saved world is damaged and could not be opened.',
      'World view error: Missing #app root',
    ]);

    await act(async () => {
      ctrl.startNewAfterFailedLoad();
    });
    expect(ctrl.phase).toBe('title');
    expect(ctrl.fatalError).toEqual({ kind: 'world', detail: 'Missing #app root' });

    await act(async () => {
      ctrl.retryAfterFatalError();
    });
    expect(reloads).toBe(1);
    expect(ctrl.fatalError).toBeNull();
  });

  it('starts normally when there is simply no save yet', async () => {
    await mountController();
    expect(ctrl.fatalError).toBeNull();
    expect(ctrl.phase).toBe('title');
    expect(ctrl.eventLog.events).toEqual([]);
  });

  it('clears a fatal error on a game reset', async () => {
    await mountController();
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:error', message: 'WebGL context lost' });
    });
    expect(ctrl.fatalError).not.toBeNull();
    await act(async () => {
      await ctrl.resetWorld();
    });
    expect(ctrl.fatalError).toBeNull();
    expect(ctrl.eventLog.events).toEqual([]);
  });
});
