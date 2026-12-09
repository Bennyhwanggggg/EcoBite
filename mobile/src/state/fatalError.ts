/**
 * Problems the player cannot play through. They stay on screen until dealt with;
 * everything else goes quietly to the event history behind the bell.
 */
export type FatalError =
  /** The world view reported that it could not run. */
  | { kind: 'world'; detail: string }
  /**
   * A save exists on this device but could not be opened: `storage` when the read
   * itself failed, `damaged` when what came back is not a usable save.
   */
  | { kind: 'save'; reason: 'storage' | 'damaged' };

export type FatalErrorAction = {
  id: 'retry' | 'startNew';
  label: string;
  hint: string;
};

export type FatalErrorView = {
  title: string;
  body: string;
  /** Technical detail from the world, shown small under the body. */
  detail: string | null;
  /** The line recorded in the event history. */
  logText: string;
  /** First action is the recommended one. */
  actions: FatalErrorAction[];
};

const START_NEW: FatalErrorAction = {
  id: 'startNew',
  label: 'Start a New World',
  hint: 'Continues without the old save. The next autosave replaces it.',
};

export function describeFatalError(error: FatalError): FatalErrorView {
  if (error.kind === 'world') {
    const detail = error.detail.trim() || 'World runtime error';
    return {
      title: 'Your world stopped',
      body: 'EcoBite could not draw your world. Reload it to try again. Anything already saved is kept.',
      detail,
      logText: `World view error: ${detail}`,
      actions: [
        {
          id: 'retry',
          label: 'Reload World',
          hint: 'Loads the world view again',
        },
      ],
    };
  }

  if (error.reason === 'storage') {
    return {
      title: 'Your saved world could not be read',
      body: 'EcoBite could not read the save from this device’s storage. Try again, or start a new world, which replaces the old save.',
      detail: null,
      logText: 'Could not read your saved world from this device’s storage.',
      actions: [
        { id: 'retry', label: 'Try Again', hint: 'Reads the saved world again' },
        START_NEW,
      ],
    };
  }

  return {
    title: 'Your saved world is damaged',
    body: 'The save on this device cannot be opened, so your world cannot be restored. Starting a new world replaces it.',
    detail: null,
    logText: 'Your saved world is damaged and could not be opened.',
    actions: [START_NEW],
  };
}
