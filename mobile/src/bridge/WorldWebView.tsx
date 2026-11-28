import { useCallback, useEffect, useMemo, useRef } from 'react';
import { StyleSheet } from 'react-native';
import RNWebView, { type WebViewMessageEvent } from 'react-native-webview';

import { loadSession, saveSession } from '../persistence/autosave';
import { WORLD_HTML } from './generatedWorldHtml';
import {
  parseWorldMessage,
  type ShellToWorldMessage,
  type WorldToShellMessage,
} from './messages';

type WebViewHost = {
  injectJavaScript: (script: string) => void;
};

type Props = {
  onWorldMessage?: (message: WorldToShellMessage) => void;
};

export function WorldWebView({ onWorldMessage }: Props) {
  const webRef = useRef<WebViewHost | null>(null);

  const postToWorld = useCallback((message: ShellToWorldMessage) => {
    const js = `window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(
      JSON.stringify(message),
    )} })); true;`;
    webRef.current?.injectJavaScript(js);
  }, []);

  const onMessage = useCallback(
    async (event: WebViewMessageEvent) => {
      const message = parseWorldMessage(event.nativeEvent.data);
      if (!message) return;
      onWorldMessage?.(message);

      if (message.type === 'world:ready') {
        const session = await loadSession();
        postToWorld({ type: 'shell:load', session });
      }

      if (message.type === 'world:autosave') {
        await saveSession(message.session);
      }
    },
    [onWorldMessage, postToWorld],
  );

  useEffect(() => {
    postToWorld({ type: 'shell:ready' });
  }, [postToWorld]);

  const source = useMemo(() => ({ html: WORLD_HTML }), []);

  // RN WebView component typings are incompatible with React 19's JSX checker.
  const WebView = RNWebView as unknown as React.ComponentType<{
    ref?: React.Ref<WebViewHost>;
    originWhitelist?: string[];
    source: { html: string };
    style?: object;
    onMessage?: (event: WebViewMessageEvent) => void;
    allowFileAccess?: boolean;
    domStorageEnabled?: boolean;
    javaScriptEnabled?: boolean;
    mediaPlaybackRequiresUserAction?: boolean;
    setSupportMultipleWindows?: boolean;
    androidLayerType?: 'none' | 'software' | 'hardware';
  }>;

  return (
    <WebView
      ref={webRef}
      originWhitelist={['*']}
      source={source}
      style={styles.webview}
      onMessage={onMessage}
      allowFileAccess
      domStorageEnabled
      javaScriptEnabled
      mediaPlaybackRequiresUserAction={false}
      setSupportMultipleWindows={false}
      androidLayerType="hardware"
    />
  );
}

const styles = StyleSheet.create({
  webview: {
    flex: 1,
    backgroundColor: '#1a2e1f',
  },
});
