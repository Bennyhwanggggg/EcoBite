import { describe, expect, it } from 'vitest';

import {
  parseWorldMessage,
  type ShellToWorldMessage,
} from './messages';

describe('bridge messages', () => {
  it('parses valid world:insights messages without altering counts', () => {
    const raw = JSON.stringify({
      type: 'world:insights',
      snapshot: {
        simTime: 22,
        populations: [
          { speciesId: 'rabbit', count: 15 },
          { speciesId: 'dolphin', count: 4 },
          { speciesId: 'frog', count: 8 },
        ],
        landCover: {
          forestArea: 0.35,
          treeArea: 0.3,
          waterArea: 0.22,
          dirtArea: 0.15,
          lavaArea: 0.05,
          flowerArea: 0.23,
        },
        timeSeries: [],
        callouts: [],
      },
    });

    const parsed = parseWorldMessage(raw);
    expect(parsed?.type).toBe('world:insights');
    if (parsed?.type === 'world:insights') {
      expect(parsed.snapshot.populations).toEqual([
        { speciesId: 'rabbit', count: 15 },
        { speciesId: 'dolphin', count: 4 },
        { speciesId: 'frog', count: 8 },
      ]);
    }
  });

  it('keeps which sim thread is in use on the ready message', () => {
    expect(parseWorldMessage(JSON.stringify({ type: 'world:ready', simThread: 'worker' }))).toEqual({
      type: 'world:ready',
      simThread: 'worker',
    });
    expect(parseWorldMessage(JSON.stringify({ type: 'world:simThread', simThread: 'main' }))).toEqual({
      type: 'world:simThread',
      simThread: 'main',
    });
    expect(parseWorldMessage(JSON.stringify({ type: 'world:ready' }))).toEqual({ type: 'world:ready' });
  });

  it('rejects malformed payloads safely', () => {
    expect(parseWorldMessage('not-json')).toBeNull();
    expect(parseWorldMessage(JSON.stringify({ hello: 'world' }))).toBeNull();
  });

  it('supports shell:mode preview/play and shell:camera helper messages', () => {
    const previewMsg: ShellToWorldMessage = {
      type: 'shell:mode',
      mode: 'preview',
    };
    const camBiomeMsg: ShellToWorldMessage = {
      type: 'shell:camera',
      action: 'focusBiome',
      biome: 'mountains',
    };
    const camResetMsg: ShellToWorldMessage = {
      type: 'shell:camera',
      action: 'reset',
    };

    expect(JSON.parse(JSON.stringify(previewMsg))).toEqual({
      type: 'shell:mode',
      mode: 'preview',
    });
    expect(JSON.parse(JSON.stringify(camBiomeMsg))).toEqual({
      type: 'shell:camera',
      action: 'focusBiome',
      biome: 'mountains',
    });
    expect(camResetMsg.action).toBe('reset');
  });
});
