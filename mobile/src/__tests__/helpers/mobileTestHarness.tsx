import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { ShellToWorldMessage } from '../../bridge/messages';
import type { AppStateStatus } from 'react-native';

// Enable React 19 act() environment without warnings.
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

export type AppStateListener = (state: AppStateStatus) => void;

export type FaultStorageMode =
  | 'healthy'
  | 'out_of_space_640'
  | 'quota_exceeded'
  | 'io_error'
  | 'read_error';

export function createCocoaOutOfSpaceError(): Error {
  const err = new Error(
    'Failed to write value. Error Domain=NSCocoaErrorDomain Code=640 "You can\'t save the file "be347f43303db3b3fcaecd3dd51ec764" because the volume "Data" is out of space." UserInfo={NSUserStringVariant=(Folder), NSFilePath=/Users/bhwang/Library/Developer/CoreSimulator/Devices/Application Support/RCTAsyncLocalStorage_V1}',
  );
  err.name = 'Error';
  return err;
}

export function createQuotaExceededError(): Error {
  const err = new Error('QuotaExceededError: The quota has been exceeded.');
  err.name = 'QuotaExceededError';
  return err;
}

export class FaultInjectingAsyncStorage {
  readonly data = new Map<string, string>();
  mode: FaultStorageMode = 'healthy';
  writeDelayMs = 0;
  readDelayMs = 0;
  setItemCalls = 0;
  getItemCalls = 0;
  readKeys: string[] = [];
  removeItemCalls = 0;
  customWriteInterceptor: ((key: string, value: string) => Promise<void> | void) | null =
    null;

  reset(): void {
    this.data.clear();
    this.mode = 'healthy';
    this.writeDelayMs = 0;
    this.readDelayMs = 0;
    this.setItemCalls = 0;
    this.getItemCalls = 0;
    this.readKeys = [];
    this.removeItemCalls = 0;
    this.customWriteInterceptor = null;
  }

  /** How many times one key was read: the save and the journal are separate keys. */
  getItemCallsFor(key: string): number {
    return this.readKeys.filter((read) => read === key).length;
  }

  getItem = async (key: string): Promise<string | null> => {
    this.getItemCalls += 1;
    this.readKeys.push(key);
    if (this.readDelayMs > 0) {
      await new Promise<void>((r) => setTimeout(r, this.readDelayMs));
    }
    if (this.mode === 'read_error') {
      throw new Error('EACCES: Sandbox read permission denied');
    }
    return this.data.get(key) ?? null;
  };

  setItem = async (key: string, value: string): Promise<void> => {
    this.setItemCalls += 1;
    if (this.writeDelayMs > 0) {
      await new Promise<void>((r) => setTimeout(r, this.writeDelayMs));
    }
    if (this.customWriteInterceptor) {
      await this.customWriteInterceptor(key, value);
      return;
    }
    if (this.mode === 'out_of_space_640') {
      throw createCocoaOutOfSpaceError();
    }
    if (this.mode === 'quota_exceeded') {
      throw createQuotaExceededError();
    }
    if (this.mode === 'io_error') {
      throw new Error('EIO: Simulated storage write failure');
    }
    this.data.set(key, value);
  };

  removeItem = async (key: string): Promise<void> => {
    this.removeItemCalls += 1;
    if (this.mode === 'out_of_space_640') {
      throw createCocoaOutOfSpaceError();
    }
    if (this.mode === 'io_error') {
      throw new Error('EIO: Simulated removeItem failure');
    }
    this.data.delete(key);
  };
}

export class MockAppStateController {
  currentState: AppStateStatus = 'active';
  private listeners = new Set<AppStateListener>();

  addEventListener = (_type: string, handler: AppStateListener) => {
    this.listeners.add(handler);
    return {
      remove: () => {
        this.listeners.delete(handler);
      },
    };
  };

  emit(nextState: AppStateStatus): void {
    this.currentState = nextState;
    for (const fn of [...this.listeners]) {
      fn(nextState);
    }
  }

  get listenerCount(): number {
    return this.listeners.size;
  }

  reset(): void {
    this.currentState = 'active';
    this.listeners.clear();
  }
}

/** The phone's light or dark setting, as `useColorScheme` reports it. */
export class MockAppearanceController {
  scheme: 'light' | 'dark' = 'light';
  private listeners = new Set<() => void>();

  getScheme = (): 'light' | 'dark' => this.scheme;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The player changes the system setting while the app is open. */
  set(next: 'light' | 'dark'): void {
    this.scheme = next;
    for (const listener of [...this.listeners]) listener();
  }

  reset(): void {
    this.scheme = 'light';
    this.listeners.clear();
  }
}

export type MountedMobileHarness = {
  container: HTMLDivElement;
  root: Root;
  getTextContent: () => string;
  findByLabel: (label: string | RegExp) => HTMLElement | null;
  findAllByLabel: (label: string | RegExp) => HTMLElement[];
  pressByLabel: (label: string | RegExp) => Promise<boolean>;
  changeTextByLabel: (label: string | RegExp, value: string) => Promise<boolean>;
  toggleSwitchByLabel: (label: string | RegExp, next: boolean) => Promise<boolean>;
  unmount: () => Promise<void>;
};

export async function mountMobileElement(
  element: React.ReactElement,
): Promise<MountedMobileHarness> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(element);
  });

  const matchAttr = (el: Element, matcher: string | RegExp): boolean => {
    const val = el.getAttribute('aria-label') ?? '';
    return typeof matcher === 'string' ? val === matcher : matcher.test(val);
  };

  const findAllByLabel = (label: string | RegExp): HTMLElement[] => {
    const all = Array.from(container.querySelectorAll('[aria-label]'));
    return all.filter((el): el is HTMLElement => matchAttr(el, label));
  };

  const findByLabel = (label: string | RegExp): HTMLElement | null =>
    findAllByLabel(label)[0] ?? null;

  const pressByLabel = async (label: string | RegExp): Promise<boolean> => {
    const target = findByLabel(label);
    if (!target) return false;
    await act(async () => {
      target.click();
    });
    return true;
  };

  const changeTextByLabel = async (
    label: string | RegExp,
    value: string,
  ): Promise<boolean> => {
    const target = findByLabel(label) as HTMLInputElement | null;
    if (!target) return false;
    const customSetter = (
      target as unknown as { __rnChangeText?: (v: string) => void }
    ).__rnChangeText;
    await act(async () => {
      if (customSetter) {
        customSetter(value);
      } else {
        target.value = value;
        target.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    return true;
  };

  const toggleSwitchByLabel = async (
    label: string | RegExp,
    next: boolean,
  ): Promise<boolean> => {
    const target = findByLabel(label);
    if (!target) return false;
    const toggleFn = (
      target as unknown as { __rnValueChange?: (v: boolean) => void }
    ).__rnValueChange;
    if (!toggleFn) return false;
    await act(async () => {
      toggleFn(next);
    });
    return true;
  };

  const unmount = async () => {
    await act(async () => {
      root.unmount();
    });
    if (container.parentNode) {
      container.parentNode.removeChild(container);
    }
  };

  return {
    container,
    root,
    getTextContent: () => container.textContent ?? '',
    findByLabel,
    findAllByLabel,
    pressByLabel,
    changeTextByLabel,
    toggleSwitchByLabel,
    unmount,
  };
}

/**
 * Wrap a screen so a test can make React run its effects again with its state and
 * refs kept, by hiding the screen and showing it again. A Metro hot update does the
 * same to a running app, so anything the screen does on mount (reading the save)
 * happens a second time in the same JS session.
 */
export function withRerunnableEffects(screen: React.ReactElement): {
  element: React.ReactElement;
  rerunEffects: () => Promise<void>;
} {
  let setShown: (shown: boolean) => void = () => undefined;
  function Host() {
    const [shown, set] = React.useState(true);
    setShown = set;
    return <React.Activity mode={shown ? 'visible' : 'hidden'}>{screen}</React.Activity>;
  }
  const rerunEffects = async () => {
    await act(async () => {
      setShown(false);
    });
    await act(async () => {
      setShown(true);
    });
    await act(async () => {
      await Promise.resolve();
    });
  };
  return { element: <Host />, rerunEffects };
}

/** Parse dispatched shell messages from `WorldWebView`'s `injectJavaScript` calls. */
export function extractShellMessagesFromInjectedScript(
  script: string,
): ShellToWorldMessage[] {
  const out: ShellToWorldMessage[] = [];
  const re = /MessageEvent\('message',\s*\{\s*data:\s*("(?:\\.|[^"\\])*")\s*\}\)/g;
  let match: RegExpExecArray | null = re.exec(script);
  while (match) {
    try {
      const innerJson = JSON.parse(match[1]!) as string;
      const parsed = JSON.parse(innerJson) as ShellToWorldMessage;
      if (parsed && typeof parsed.type === 'string') {
        out.push(parsed);
      }
    } catch {
      // Ignore non-message scripts such as bootstrap CSS injection.
    }
    match = re.exec(script);
  }
  return out;
}
