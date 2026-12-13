// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  extractShellMessagesFromInjectedScript,
  MockAppStateController,
  mountMobileElement,
} from '../__tests__/helpers/mobileTestHarness';
import {
  buildMockWebViewComponent,
  buildReactNativeMockModule,
  createMockWebViewControl,
} from '../__tests__/helpers/rnComponentMocks';

const appState = new MockAppStateController();
const webViewCtrl = createMockWebViewControl();

vi.mock('react-native', () => buildReactNativeMockModule(appState));
vi.mock('react-native-webview', () => buildMockWebViewComponent(webViewCtrl));

const { WorldWebView } = await import('./WorldWebView');
type WorldBridgeHandle = import('./WorldWebView').WorldBridgeHandle;

function shellMessages() {
  return webViewCtrl.injectedScripts.flatMap(extractShellMessagesFromInjectedScript);
}

describe('WorldWebView reloads the inlined page', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    appState.reset();
    webViewCtrl.reset();
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    errorSpy.mockRestore();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  async function mountWorld() {
    const ref = React.createRef<WorldBridgeHandle>();
    const harness = await mountMobileElement(
      React.createElement(WorldWebView, { ref }),
    );
    return { ref, harness };
  }

  it('mounts the HTML again after an iOS content-process death, an Android renderer death, and a shell reload', async () => {
    const { ref, harness } = await mountWorld();
    expect(webViewCtrl.documentLoads).toBe(1);
    expect(webViewCtrl.htmlLoads[0]).toContain('id="app"');
    expect(webViewCtrl.htmlLoads[0]!.length).toBeGreaterThan(100_000);

    await act(async () => {
      webViewCtrl.triggerLoadEnd();
    });
    expect(shellMessages().some((message) => message.type === 'shell:ready')).toBe(true);

    await act(async () => {
      webViewCtrl.triggerProcessTerminate();
    });
    expect(webViewCtrl.reloadCalls).toBe(0);
    expect(webViewCtrl.documentLoads).toBe(2);
    expect(webViewCtrl.htmlLoads[1]).toBe(webViewCtrl.htmlLoads[0]);

    await act(async () => {
      webViewCtrl.triggerRenderProcessGone();
    });
    expect(webViewCtrl.reloadCalls).toBe(0);
    expect(webViewCtrl.documentLoads).toBe(3);
    expect(webViewCtrl.htmlLoads[2]).toBe(webViewCtrl.htmlLoads[0]);

    await act(async () => {
      ref.current?.reload?.();
    });
    expect(webViewCtrl.reloadCalls).toBe(0);
    expect(webViewCtrl.documentLoads).toBe(4);
    expect(webViewCtrl.htmlLoads[3]).toBe(webViewCtrl.htmlLoads[0]);

    const beforeReady = shellMessages().length;
    await act(async () => {
      webViewCtrl.triggerLoadEnd();
    });
    const afterLoad = shellMessages().slice(beforeReady);
    expect(afterLoad.some((message) => message.type === 'shell:ready')).toBe(true);

    await harness.unmount();
  });
});
