import { describe, expect, it } from 'vitest';

import { describeFatalError } from './fatalError';

describe('fatal error wording and actions', () => {
  it('offers a reload for a world error and shows the world’s own detail', () => {
    const view = describeFatalError({ kind: 'world', detail: '  WebGL context lost ' });
    expect(view.title).toBe('Your world stopped');
    expect(view.detail).toBe('WebGL context lost');
    expect(view.logText).toBe('World view error: WebGL context lost');
    expect(view.actions.map((a) => [a.id, a.label])).toEqual([['retry', 'Reload World']]);

    expect(describeFatalError({ kind: 'world', detail: '' })).toMatchObject({
      detail: 'World runtime error',
      logText: 'World view error: World runtime error',
    });
  });

  it('offers a retry first when the device could not read the save', () => {
    const view = describeFatalError({ kind: 'save', reason: 'storage' });
    expect(view.title).toBe('Your saved world could not be read');
    expect(view.detail).toBeNull();
    expect(view.actions.map((a) => [a.id, a.label])).toEqual([
      ['retry', 'Try Again'],
      ['startNew', 'Start a New World'],
    ]);
    // Starting over costs the old save, and the screen says so before the tap.
    expect(view.body).toContain('replaces the old save');
  });

  it('offers only a new world when the save is damaged, since reading it again cannot help', () => {
    const view = describeFatalError({ kind: 'save', reason: 'damaged' });
    expect(view.title).toBe('Your saved world is damaged');
    expect(view.actions.map((a) => a.id)).toEqual(['startNew']);
    expect(view.body).toContain('replaces it');
  });

  it('gives every action a label and a hint for assistive tech', () => {
    for (const error of [
      { kind: 'world', detail: 'x' },
      { kind: 'save', reason: 'storage' },
      { kind: 'save', reason: 'damaged' },
    ] as const) {
      const view = describeFatalError(error);
      expect(view.actions.length).toBeGreaterThan(0);
      for (const action of view.actions) {
        expect(action.label.length).toBeGreaterThan(0);
        expect(action.hint.length).toBeGreaterThan(0);
      }
      expect(view.logText.length).toBeGreaterThan(0);
    }
  });
});
