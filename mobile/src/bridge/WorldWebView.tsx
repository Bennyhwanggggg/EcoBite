import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet } from 'react-native';
import RNWebView, { type WebViewMessageEvent } from 'react-native-webview';

import { WORLD_HTML } from './generatedWorldHtml';
import {
  parseWorldMessage,
  type ShellToWorldMessage,
  type WorldPerfFrame,
  type WorldToShellMessage,
} from './messages';
import { ECOBITE_PERF_ENABLE_JS, isEcobitePerfEnabled } from './perfFlag';
import {
  buildCameraFallbackScript,
  buildShellDispatchScript,
  buildThemePreloadScript,
  WORLD_WEBVIEW_BOOTSTRAP_JS,
} from './worldBridgeScripts';
import { useTheme } from '../theme/ThemeContext';

export {
  buildCameraFallbackScript,
  buildShellDispatchScript,
  WORLD_WEBVIEW_BOOTSTRAP_JS,
};

type WebViewHost = {
  injectJavaScript: (script: string) => void;
  reload?: () => void;
};

export type WorldBridgeHandle = {
  post: (message: ShellToWorldMessage) => void;
  /** Load the world page again from scratch, e.g. to recover from a world error. */
  reload?: () => void;
};

type Props = {
  onWorldMessage?: (message: WorldToShellMessage) => void;
};

const MAX_PRELOAD_QUEUE = 32;

function logPerfFrames(frames: readonly WorldPerfFrame[]): void {
  for (const frame of frames) {
    console.info(
      `EcoBitePerf frame frameMs=${frame.frameMs.toFixed(2)} jsMs=${frame.jsMs.toFixed(2)} renderMs=${frame.renderMs.toFixed(2)} pan=${frame.panning ? 1 : 0} calls=${Math.round(frame.calls)} triangles=${Math.round(frame.triangles)} creatures=${Math.round(frame.creatures)} flora=${Math.round(frame.flora)}`,
    );
  }
}

export const WorldWebView = forwardRef<WorldBridgeHandle, Props>(function WorldWebView(
  { onWorldMessage },
  ref,
) {
  const { colors, scheme } = useTheme();
  const webRef = useRef<WebViewHost | null>(null);
  const preloadQueueRef = useRef<ShellToWorldMessage[]>([]);
  /**
   * The inlined page's URL stays about:blank. Mounting a fresh WebView loads
   * `source.html` again. The platform reload keeps that empty URL, so the view
   * comes back as a flat colour and the shell never hears `world:ready`.
   */
  const [documentGeneration, setDocumentGeneration] = useState(0);

  const injectSafely = useCallback((script: string): boolean => {
    const host = webRef.current;
    if (!host || typeof host.injectJavaScript !== 'function') {
      return false;
    }
    try {
      host.injectJavaScript(script);
      return true;
    } catch {
      return false;
    }
  }, []);

  const postToWorld = useCallback(
    (message: ShellToWorldMessage) => {
      if (!message || typeof message !== 'object' || typeof message.type !== 'string') {
        return;
      }
      let script: string;
      try {
        script = buildShellDispatchScript(message);
      } catch {
        return;
      }
      if (!injectSafely(script)) {
        const q = preloadQueueRef.current;
        q.push(message);
        if (q.length > MAX_PRELOAD_QUEUE) {
          q.splice(0, q.length - MAX_PRELOAD_QUEUE);
        }
      }
    },
    [injectSafely],
  );

  const reloadWorld = useCallback(() => {
    // Drop the dead host so posts queue until the new page's load ends.
    webRef.current = null;
    setDocumentGeneration((generation) => generation + 1);
  }, []);

  useImperativeHandle(ref, () => ({ post: postToWorld, reload: reloadWorld }), [
    postToWorld,
    reloadWorld,
  ]);

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      try {
        const raw = event?.nativeEvent?.data;
        const message = parseWorldMessage(raw);
        if (!message) return;
        if (message.type === 'world:perf') {
          if ('frames' in message) {
            logPerfFrames(message.frames);
          } else {
            console.info(`EcoBitePerf summary ${JSON.stringify(message.summary)}`);
          }
        }
        onWorldMessage?.(message);
      } catch {
        // Never allow malformed WebView messages to crash the RN shell.
      }
    },
    [onWorldMessage],
  );

  // Read again on every load, so a reloaded world starts in the theme in use by then.
  const preloadJavaScript = `${buildThemePreloadScript(scheme)}\n${WORLD_WEBVIEW_BOOTSTRAP_JS}`;

  const perfEnabled = isEcobitePerfEnabled();
  const injectedJavaScript = perfEnabled
    ? `${WORLD_WEBVIEW_BOOTSTRAP_JS}\n${ECOBITE_PERF_ENABLE_JS}`
    : WORLD_WEBVIEW_BOOTSTRAP_JS;

  const onLoadEnd = useCallback(() => {
    injectSafely(WORLD_WEBVIEW_BOOTSTRAP_JS);
    if (perfEnabled) injectSafely(ECOBITE_PERF_ENABLE_JS);
    postToWorld({ type: 'shell:ready' });
    if (preloadQueueRef.current.length > 0) {
      const queued = preloadQueueRef.current.splice(0);
      for (const msg of queued) {
        try {
          injectSafely(buildShellDispatchScript(msg));
        } catch {
          // Ignore individual malformed preload items.
        }
      }
    }
  }, [injectSafely, perfEnabled, postToWorld]);

  const onWebViewProcessTerminated = reloadWorld;

  const onWebViewError = useCallback(() => {
    console.warn('[EcoBite] Embedded world view reported a transient load issue.');
  }, []);

  useEffect(() => {
    postToWorld({ type: 'shell:ready' });
  }, [postToWorld]);

  const source = useMemo(() => ({ html: WORLD_HTML }), []);

  // RN WebView component typings are incompatible with React 19's JSX checker.
  const WebView = RNWebView as unknown as React.ComponentType<{
    ref?: React.Ref<WebViewHost>;
    originWhitelist?: string[];
    source: { html: string };
    style?: object | object[];
    onMessage?: (event: WebViewMessageEvent) => void;
    onLoadEnd?: () => void;
    onError?: () => void;
    onContentProcessDidTerminate?: () => void;
    onRenderProcessGone?: () => void;
    injectedJavaScriptBeforeContentLoaded?: string;
    injectedJavaScript?: string;
    allowFileAccess?: boolean;
    domStorageEnabled?: boolean;
    javaScriptEnabled?: boolean;
    mediaPlaybackRequiresUserAction?: boolean;
    setSupportMultipleWindows?: boolean;
    androidLayerType?: 'none' | 'software' | 'hardware';
    scrollEnabled?: boolean;
    bounces?: boolean;
    overScrollMode?: 'always' | 'content' | 'never';
    scalesPageToFit?: boolean;
    setBuiltInZoomControls?: boolean;
    setDisplayZoomControls?: boolean;
    showsHorizontalScrollIndicator?: boolean;
    showsVerticalScrollIndicator?: boolean;
    allowsBackForwardNavigationGestures?: boolean;
  }>;

  return (
    <WebView
      key={documentGeneration}
      ref={webRef}
      originWhitelist={['*']}
      source={source}
      style={[styles.webview, { backgroundColor: colors.surface.app }]}
      onMessage={onMessage}
      onLoadEnd={onLoadEnd}
      onError={onWebViewError}
      onContentProcessDidTerminate={onWebViewProcessTerminated}
      onRenderProcessGone={onWebViewProcessTerminated}
      injectedJavaScriptBeforeContentLoaded={preloadJavaScript}
      injectedJavaScript={injectedJavaScript}
      allowFileAccess
      domStorageEnabled
      javaScriptEnabled
      mediaPlaybackRequiresUserAction={false}
      setSupportMultipleWindows={false}
      androidLayerType="hardware"
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      scalesPageToFit={false}
      setBuiltInZoomControls={false}
      setDisplayZoomControls={false}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      allowsBackForwardNavigationGestures={false}
    />
  );
});

const styles = StyleSheet.create({
  webview: {
    flex: 1,
  },
});
