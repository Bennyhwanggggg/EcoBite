import React from 'react';
import type { WebViewMessageEvent } from 'react-native-webview';

import type { MockAppStateController } from './mobileTestHarness';

export type MockWebViewControl = {
  injectedScripts: string[];
  throwOnInject: boolean;
  emitMessageToShell: (rawPayload: unknown) => void;
  triggerLoadEnd: () => void;
  triggerError: () => void;
  triggerProcessTerminate: () => void;
  reloadCalls: number;
  reset: () => void;
};

export function createMockWebViewControl(): MockWebViewControl {
  let latestOnMessage: ((event: WebViewMessageEvent) => void) | undefined;
  let latestOnLoadEnd: (() => void) | undefined;
  let latestOnError: (() => void) | undefined;
  let latestOnTerminate: (() => void) | undefined;

  const ctrl: MockWebViewControl & {
    __bindHandlers: (handlers: {
      onMessage?: (event: WebViewMessageEvent) => void;
      onLoadEnd?: () => void;
      onError?: () => void;
      onContentProcessDidTerminate?: () => void;
    }) => void;
  } = {
    injectedScripts: [],
    throwOnInject: false,
    reloadCalls: 0,
    __bindHandlers(handlers) {
      latestOnMessage = handlers.onMessage;
      latestOnLoadEnd = handlers.onLoadEnd;
      latestOnError = handlers.onError;
      latestOnTerminate = handlers.onContentProcessDidTerminate;
    },
    emitMessageToShell(rawPayload: unknown) {
      const data =
        typeof rawPayload === 'string' ? rawPayload : JSON.stringify(rawPayload);
      latestOnMessage?.({
        nativeEvent: { data },
      } as unknown as WebViewMessageEvent);
    },
    triggerLoadEnd() {
      latestOnLoadEnd?.();
    },
    triggerError() {
      latestOnError?.();
    },
    triggerProcessTerminate() {
      latestOnTerminate?.();
    },
    reset() {
      ctrl.injectedScripts.length = 0;
      ctrl.throwOnInject = false;
      ctrl.reloadCalls = 0;
    },
  };

  return ctrl;
}

export function buildReactNativeMockModule(appState: MockAppStateController) {
  const View = React.forwardRef<
    HTMLDivElement,
    {
      children?: React.ReactNode;
      accessibilityLabel?: string;
      accessibilityRole?: string;
      onLayout?: (e: { nativeEvent: { layout: { width: number; height: number } } }) => void;
      onResponderGrant?: (e: { nativeEvent: { locationX: number } }) => void;
      onResponderMove?: (e: { nativeEvent: { locationX: number } }) => void;
    } & Record<string, unknown>
  >(function MockView(props, ref) {
    return React.createElement(
      'div',
      {
        ref,
        'aria-label': props.accessibilityLabel,
        role: props.accessibilityRole,
        'data-pointer-events': props.pointerEvents as string | undefined,
      },
      props.children as React.ReactNode,
    );
  });

  const Text = ({
    children,
    accessibilityLabel,
  }: {
    children?: React.ReactNode;
    accessibilityLabel?: string;
  } & Record<string, unknown>) =>
    React.createElement('span', { 'aria-label': accessibilityLabel }, children);

  const Pressable = ({
    children,
    onPress,
    disabled,
    accessibilityLabel,
    accessibilityRole,
  }: {
    children?: React.ReactNode | ((state: { pressed: boolean }) => React.ReactNode);
    onPress?: () => void;
    disabled?: boolean;
    accessibilityLabel?: string;
    accessibilityRole?: string;
  } & Record<string, unknown>) =>
    React.createElement(
      'button',
      {
        type: 'button',
        disabled: Boolean(disabled),
        'aria-label': accessibilityLabel,
        role: accessibilityRole ?? 'button',
        onClick: (ev: React.MouseEvent) => {
          ev.stopPropagation();
          if (!disabled) onPress?.();
        },
      },
      typeof children === 'function' ? children({ pressed: false }) : children,
    );

  const Switch = ({
    value,
    onValueChange,
    accessibilityLabel,
  }: {
    value?: boolean;
    onValueChange?: (next: boolean) => void;
    accessibilityLabel?: string;
  } & Record<string, unknown>) =>
    React.createElement('input', {
      type: 'checkbox',
      checked: Boolean(value),
      'aria-label': accessibilityLabel,
      onChange: (ev: React.ChangeEvent<HTMLInputElement>) => {
        onValueChange?.(ev.target.checked);
      },
      ref: (el: HTMLInputElement | null) => {
        if (el) {
          (el as unknown as { __rnValueChange?: (next: boolean) => void }).__rnValueChange =
            onValueChange;
        }
      },
    });

  const TextInput = ({
    value,
    onChangeText,
    placeholder,
    accessibilityLabel,
    maxLength,
  }: {
    value?: string;
    onChangeText?: (txt: string) => void;
    placeholder?: string;
    accessibilityLabel?: string;
    maxLength?: number;
  } & Record<string, unknown>) =>
    React.createElement('input', {
      type: 'text',
      value: value ?? '',
      placeholder,
      maxLength,
      'aria-label': accessibilityLabel,
      onChange: (ev: React.ChangeEvent<HTMLInputElement>) => {
        onChangeText?.(ev.target.value);
      },
      ref: (el: HTMLInputElement | null) => {
        if (el) {
          (el as unknown as { __rnChangeText?: (txt: string) => void }).__rnChangeText =
            onChangeText;
        }
      },
    });

  const ScrollView = ({ children }: { children?: React.ReactNode } & Record<string, unknown>) =>
    React.createElement('div', null, children);

  const Modal = ({
    visible,
    children,
  }: {
    visible?: boolean;
    children?: React.ReactNode;
  } & Record<string, unknown>) =>
    visible ? React.createElement('div', { 'data-modal': 'true' }, children) : null;

  return {
    View,
    Text,
    Pressable,
    Switch,
    TextInput,
    ScrollView,
    Modal,
    StyleSheet: {
      create: <T extends Record<string, unknown>>(styles: T): T => styles,
      absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
      hairlineWidth: 1,
    },
    AppState: appState,
    // Matches the 430x932 phone the WebGL journeys drive.
    useWindowDimensions: () => ({ width: 430, height: 932, scale: 3, fontScale: 1 }),
    Platform: { OS: 'ios', select: <T,>(obj: { ios?: T; default?: T }) => obj.ios ?? obj.default },
  };
}

export function buildMockWebViewComponent(webViewCtrl: MockWebViewControl) {
  const MockRNWebView = React.forwardRef<
    { injectJavaScript: (script: string) => void; reload: () => void },
    {
      onMessage?: (event: WebViewMessageEvent) => void;
      onLoadEnd?: () => void;
      onError?: () => void;
      onContentProcessDidTerminate?: () => void;
    } & Record<string, unknown>
  >(function MockRNWebViewImpl(props, ref) {
    (
      webViewCtrl as unknown as {
        __bindHandlers: (p: typeof props) => void;
      }
    ).__bindHandlers(props);

    React.useImperativeHandle(ref, () => ({
      injectJavaScript: (script: string) => {
        if (webViewCtrl.throwOnInject) {
          throw new Error('Simulated WKWebView bridge deallocated');
        }
        webViewCtrl.injectedScripts.push(script);
      },
      reload: () => {
        webViewCtrl.reloadCalls += 1;
      },
    }));

    return React.createElement('div', { 'aria-label': 'Embedded 3D World WebView' });
  });

  return { default: MockRNWebView };
}

export function buildSvgMockModule() {
  const mk = (tag: string) => {
    const SvgComp = ({ children }: { children?: React.ReactNode } & Record<string, unknown>) =>
      React.createElement(tag, null, children);
    SvgComp.displayName = `Mock${tag}`;
    return SvgComp;
  };
  const Svg = mk('svg');
  return {
    default: Svg,
    Svg,
    Path: mk('path'),
    Circle: mk('circle'),
    Ellipse: mk('ellipse'),
    Polygon: mk('polygon'),
    Polyline: mk('polyline'),
    Rect: mk('rect'),
    G: mk('g'),
    Line: mk('line'),
    Text: mk('text'),
    Defs: mk('defs'),
    LinearGradient: mk('linearGradient'),
    Stop: mk('stop'),
  };
}
