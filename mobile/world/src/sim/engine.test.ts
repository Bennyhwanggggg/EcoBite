import { describe, expect, it } from 'vitest';

import { createSession, tick } from './engine';

describe('sim engine stub', () => {
  it('advances simTime', () => {
    const session = createSession(7);
    const next = tick(session, 1);
    expect(next.simTime).toBe(1);
    expect(next.state.populations.length).toBeGreaterThan(0);
  });
});
