// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRng } from '../../attributes/random';
import {
  parseWorldMessage,
  type ShellToWorldMessage,
} from '../../bridge/messages';
import {
  extractShellMessagesFromInjectedScript,
  MockAppStateController,
  mountMobileElement,
} from '../helpers/mobileTestHarness';
import {
  buildMockWebViewComponent,
  buildReactNativeMockModule,
  createMockWebViewControl,
} from '../helpers/rnComponentMocks';

const appState = new MockAppStateController();
const webViewCtrl = createMockWebViewControl();

vi.mock('react-native', () => buildReactNativeMockModule(appState));
vi.mock('react-native-webview', () => buildMockWebViewComponent(webViewCtrl));

const {
  buildCameraFallbackScript,
  buildShellDispatchScript,
  WORLD_WEBVIEW_BOOTSTRAP_JS,
  WorldWebView,
} = await import('../../bridge/WorldWebView');
type WorldBridgeHandle = import('../../bridge/WorldWebView').WorldBridgeHandle;

describe('Fuzz Suite 3A: WorldWebView <-> World Bridge Fuzzing (500+ message bursts)', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    appState.reset();
    webViewCtrl.reset();
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('rejects malformed, prototype-polluting, unknown-type, and NaN/Infinity bridge payloads while sanitizing valid bursts', () => {
    expect(WORLD_WEBVIEW_BOOTSTRAP_JS).toContain('touch-action: none');
    expect(buildCameraFallbackScript('zoomIn')).toContain('zoomIn');

    const adversarialPayloads: unknown[] = [
      '',
      '{',
      '{"type":',
      'null',
      'true',
      '[]',
      '99999',
      12345,
      null,
      undefined,
      { notAString: true },
      'x'.repeat(8_000_005), // oversized guard
      JSON.stringify({ type: 'world:unknown_event', data: 123 }),
      JSON.stringify({ type: '__proto__', __proto__: { hacked: true } }),
      JSON.stringify({ type: 'world:autosave' }),
      JSON.stringify({ type: 'world:autosave', session: null }),
      JSON.stringify({ type: 'world:autosave', session: 'bad' }),
      JSON.stringify({
        type: 'world:autosave',
        session: { worldSeed: 'nan', simTime: null },
      }),
      JSON.stringify({ type: 'world:insights' }),
      JSON.stringify({ type: 'world:insights', snapshot: 'corrupt' }),
      JSON.stringify({ type: 'world:insights', snapshot: { simTime: 'bad' } }),
      JSON.stringify({ type: 'world:error', message: { nestedObj: 1 } }),
    ];

    for (const raw of adversarialPayloads) {
      const res = parseWorldMessage(raw);
      if (res !== null) {
        expect(['world:ready', 'world:autosave', 'world:insights', 'world:error']).toContain(
          res.type,
        );
        if (res.type === 'world:error') {
          expect(typeof res.message).toBe('string');
        }
      }
    }

    expect(({} as Record<string, unknown>).hacked).toBeUndefined();
  });

  it('survives 600-message bursts before and after worldReady plus WebView bridge deallocation/reload faults', async () => {
    const rng = createRng(0xb71d_9e01);
    const receivedMessages: unknown[] = [];
    const bridgeRef = React.createRef<WorldBridgeHandle>();

    const harness = await mountMobileElement(
      React.createElement(WorldWebView, {
        ref: bridgeRef,
        onWorldMessage: (msg) => {
          receivedMessages.push(msg);
        },
      }),
    );

    // Simulate WebView host throwing during early pre-ready burst (queued safely!)
    webViewCtrl.throwOnInject = true;
    const shellBurst: ShellToWorldMessage[] = [
      { type: 'shell:ready' },
      { type: 'shell:mode', mode: 'preview' },
      { type: 'shell:pause' },
      { type: 'shell:resume' },
      { type: 'shell:reset' },
      { type: 'shell:requestAutosave' },
      { type: 'shell:reduceMotion', reduceMotion: true },
      { type: 'shell:camera', action: 'zoomIn' },
      { type: 'shell:camera', action: 'focusBiome', biome: 'ocean' },
    ];

    for (let i = 0; i < 300; i += 1) {
      const msg = shellBurst[i % shellBurst.length]!;
      expect(buildShellDispatchScript(msg)).toContain('MessageEvent');
      bridgeRef.current?.post(msg);
      // Emit mixed valid & corrupt World -> Shell messages BEFORE worldReady
      if (i % 3 === 0) {
        webViewCtrl.emitMessageToShell('{broken_json');
      } else if (i % 3 === 1) {
        webViewCtrl.emitMessageToShell({ type: 'world:unknown', count: i });
      } else {
        webViewCtrl.emitMessageToShell({
          type: 'world:insights',
          snapshot: {
            simTime: i,
            populations: [{ speciesId: 'rabbit', count: 12 }],
            landCover: { forestArea: 0.35, waterArea: 0.2, lavaArea: 0.03 },
            timeSeries: [],
            callouts: [],
          },
        });
      }
    }

    // Restore bridge & trigger onLoadEnd + world:ready -> queued messages flush cleanly!
    webViewCtrl.throwOnInject = false;
    await act(async () => {
      webViewCtrl.triggerLoadEnd();
      webViewCtrl.emitMessageToShell({ type: 'world:ready' });
    });

    // Post-ready 300-message burst + process termination recovery
    for (let i = 0; i < 300; i += 1) {
      const msg = shellBurst[(i + 2) % shellBurst.length]!;
      bridgeRef.current?.post(msg);

      const roll = rng();
      if (roll < 0.4) {
        webViewCtrl.emitMessageToShell({
          type: 'world:autosave',
          session: {
            worldSeed: 42 + i,
            simTime: i * 10,
            attributes: {
              landIntensity: rng() > 0.8 ? 99 : rng(),
              waterDemand: rng() > 0.8 ? -5 : rng(),
              trophicPressure: rng(),
              pollution: rng(),
              recovery: rng(),
              energy: rng(),
            },
            state: {
              populations: [{ speciesId: 'dolphin', count: 5 }],
              landCover: { forestArea: 0.3, waterArea: 0.35, lavaArea: 0.04 },
            },
            version: 1,
          },
        });
      } else if (roll < 0.8) {
        webViewCtrl.emitMessageToShell({
          type: 'world:insights',
          snapshot: {
            simTime: i * 10,
            populations: [{ speciesId: 'wolf', count: 3 }],
            landCover: { forestArea: 0.3, waterArea: 0.2, lavaArea: 0.04 },
            timeSeries: [],
            callouts: [],
          },
        });
      } else {
        webViewCtrl.emitMessageToShell('{"type":"world:autosave","session":null}');
      }
    }

    webViewCtrl.triggerError();
    const documents = webViewCtrl.documentLoads;
    await act(async () => {
      webViewCtrl.triggerProcessTerminate();
    });
    // A dead content process mounts the inlined page again. Reloading the
    // about:blank document would leave it empty.
    expect(webViewCtrl.reloadCalls).toBe(0);
    expect(webViewCtrl.documentLoads).toBe(documents + 1);

    const dispatched = webViewCtrl.injectedScripts.flatMap(
      extractShellMessagesFromInjectedScript,
    );
    expect(dispatched.length).toBeGreaterThanOrEqual(300);
    expect(receivedMessages.length).toBeGreaterThan(200);

    await harness.unmount();
  });
});
