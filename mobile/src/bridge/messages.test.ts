import { describe, expect, it } from 'vitest';

import {
  MAX_PLACED_ITEMS,
  PLACE_REFUSALS,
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

  describe('placement', () => {
    const item = { id: 'pl-3', kind: 'oak-sapling', gridX: 4, gridY: 9, growth: 0.4, vitality: 0.8, flowering: 0, fruiting: 0, visitors: 1 };
    const parse = (payload: unknown) => parseWorldMessage(JSON.stringify(payload));

    it('reads what the world says about the spot under the marker', () => {
      expect(parse({ type: 'world:placing', spot: { kind: 'oak-sapling', ok: true, ground: 'turf', region: 'temperate', wetland: 'upland', gridX: 3, gridY: 4 } })).toEqual({
        type: 'world:placing',
        spot: { kind: 'oak-sapling', ok: true, ground: 'turf', region: 'temperate', wetland: 'upland' },
      });
      expect(parse({ type: 'world:placing', spot: { kind: 'oak-sapling', ok: false, reason: 'wrong-region', region: 'desert' } })).toEqual({
        type: 'world:placing',
        spot: { kind: 'oak-sapling', ok: false, reason: 'wrong-region', region: 'desert' },
      });
    });

    it('keeps every refusal the world can send, and treats one it does not know as a refusal still', () => {
      for (const reason of PLACE_REFUSALS) {
        expect(parse({ type: 'world:placing', spot: { kind: 'jetty', ok: false, reason } })).toEqual({
          type: 'world:placing',
          spot: { kind: 'jetty', ok: false, reason },
        });
      }
      expect(parse({ type: 'world:placing', spot: { kind: 'jetty', ok: false, reason: 'the moon' } })).toEqual({
        type: 'world:placing',
        spot: { kind: 'jetty', ok: false, reason: 'unknown-kind' },
      });
      // A reason on a good spot is dropped.
      expect(parse({ type: 'world:placing', spot: { kind: 'jetty', ok: true, reason: 'sea' } })).toEqual({
        type: 'world:placing',
        spot: { kind: 'jetty', ok: true },
      });
    });

    it('rejects a spot it cannot read', () => {
      for (const spot of [null, 'x', {}, { kind: 'oak-sapling' }, { kind: 'Oak Sapling!', ok: true }, { kind: '__proto__', ok: true }, { kind: 'x'.repeat(60), ok: true }]) {
        expect(parse({ type: 'world:placing', spot })).toBeNull();
      }
      expect(parse({ type: 'world:placing', spot: { kind: 'oak-sapling', ok: true, ground: '<b>', region: 7 } })).toEqual({
        type: 'world:placing',
        spot: { kind: 'oak-sapling', ok: true },
      });
    });

    it('reads the answer to a place request, with the item only when it was placed', () => {
      expect(parse({ type: 'world:placed', spot: { kind: 'oak-sapling', ok: true, ground: 'turf' }, item })).toEqual({
        type: 'world:placed',
        spot: { kind: 'oak-sapling', ok: true, ground: 'turf' },
        item,
      });
      expect(parse({ type: 'world:placed', spot: { kind: 'oak-sapling', ok: false, reason: 'occupied' }, item })).toEqual({
        type: 'world:placed',
        spot: { kind: 'oak-sapling', ok: false, reason: 'occupied' },
      });
      expect(parse({ type: 'world:placed', spot: { ok: true } })).toBeNull();
      expect(parse({ type: 'world:placed', kind: 'oak-sapling', ok: true })).toBeNull();
    });

    it('reads the placed items, clamps their numbers and drops what is not an item', () => {
      const parsed = parse({
        type: 'world:playerLayer',
        items: [
          item,
          { ...item, id: 'pl-3', kind: 'jetty' },
          { ...item, id: 'pl-4', growth: 9, vitality: -1, flowering: 'x', visitors: 40, gridX: 4.9 },
          { ...item, id: 'four' },
          { ...item, id: 'pl-5', kind: 'A Castle' },
          { ...item, id: 'pl-6', gridX: -1 },
          { ...item, id: 'pl-7', gridY: 4000 },
          null,
          7,
        ],
      });
      expect(parsed).toEqual({
        type: 'world:playerLayer',
        items: [item, { ...item, id: 'pl-4', growth: 1, vitality: 0, flowering: 0, visitors: 3, gridX: 4 }],
      });
      expect(parse({ type: 'world:playerLayer' })).toEqual({ type: 'world:playerLayer', items: [] });
      expect(parse({ type: 'world:playerLayer', items: 'none' })).toEqual({ type: 'world:playerLayer', items: [] });
      const many = Array.from({ length: 40 }, (_, i) => ({ ...item, id: `pl-${i + 1}` }));
      const capped = parse({ type: 'world:playerLayer', items: many });
      expect(capped?.type === 'world:playerLayer' && capped.items.length).toBe(MAX_PLACED_ITEMS);
    });

    it('reads which species was tapped, and nothing that is not a species name', () => {
      expect(parse({ type: 'world:spotted', speciesId: 'sea_otter' })).toEqual({ type: 'world:spotted', speciesId: 'sea_otter' });
      for (const speciesId of [undefined, '', 4, 'Sea Otter', '__proto__', 'x'.repeat(60)]) {
        expect(parse({ type: 'world:spotted', speciesId })).toBeNull();
      }
    });

    it('sends the allowance with every request to place', () => {
      const messages: ShellToWorldMessage[] = [
        { type: 'shell:placing', kind: 'oak-sapling', allowance: { places: 3, kinds: ['oak-sapling'] } },
        { type: 'shell:placing', kind: null },
        { type: 'shell:place', kind: 'oak-sapling', allowance: { places: 3, kinds: ['oak-sapling'] } },
        { type: 'shell:removePlaced', id: 'pl-3' },
      ];
      expect(JSON.parse(JSON.stringify(messages))).toEqual(messages);
    });
  });
});
