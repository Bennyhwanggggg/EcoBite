import { describe, expect, it } from 'vitest';

import { PLACING_PROBE_INTERVAL_MS, createPlacing, sanitizeAllowance } from './placing';
import {
  MAX_PLACED_ITEMS,
  PLACED_KINDS,
  canPlace,
  createSession,
  type GameSession,
  type PlaceAllowance,
  type PlacedKind,
} from './sim';
import type { SimDispatch } from './sim/simHost';
import { runSimCommand, toWireReply, type SimWorkerState } from './sim/simThread';

const EVERYTHING: PlaceAllowance = { places: MAX_PLACED_ITEMS, kinds: PLACED_KINDS };

type Posted = { type: string } & Record<string, unknown>;

function rig() {
  const state: SimWorkerState = { session: createSession(20261128), lastBucket: -1 };
  const posted: Posted[] = [];
  const markers: ({ gridX: number; gridY: number; ok: boolean } | null)[] = [];
  let tile: { gridX: number; gridY: number } | null = { gridX: 0, gridY: 0 };
  let selected: { id: string; speciesId: string } | null = null;
  let autosaves = 0;
  let dispatched = 0;
  /** Ground the renderer draws at a tile where it differs from the tile's own, as on a sculpted flank. */
  const sculpted = new Map<string, string>();
  const placing = createPlacing({
    world: () => ({
      tileAtScreenCentre: () => tile,
      drawnGroundAt: (gridX, gridY) => sculpted.get(`${gridX},${gridY}`) ?? null,
      places: { setMarker: (marker) => markers.push(marker) },
      inspector: {
        getSelectedEntityId: () => selected?.id ?? null,
        getSelectedViewModel: () => (selected ? { speciesId: selected.speciesId } : null),
      },
    }),
    session: () => state.session!,
    dispatch: async (command: SimDispatch) => {
      dispatched += 1;
      return toWireReply({ id: 1, includeSession: command.includeSession ?? true }, runSimCommand(state, command), 0, 'main');
    },
    post: (payload) => posted.push(payload as Posted),
    autosave: async () => {
      autosaves += 1;
    },
  });
  const spotFor = (kind: PlacedKind) => {
    const session = state.session as GameSession;
    for (let gridY = 0; gridY < 32; gridY += 1) {
      for (let gridX = 0; gridX < 32; gridX += 1) {
        if (canPlace(session, kind, gridX, gridY, EVERYTHING).ok) return { gridX, gridY };
      }
    }
    throw new Error(`no spot for ${kind}`);
  };
  return {
    state,
    placing,
    posted,
    markers,
    spotFor,
    lookAt: (next: { gridX: number; gridY: number } | null) => {
      tile = next;
    },
    select: (next: { id: string; speciesId: string } | null) => {
      selected = next;
    },
    autosaves: () => autosaves,
    dispatched: () => dispatched,
    sculpt: (at: { gridX: number; gridY: number }, ground: string) => sculpted.set(`${at.gridX},${at.gridY}`, ground),
    of: (type: string) => posted.filter((message) => message.type === type),
  };
}

describe('what the shell may ask for', () => {
  it('reads an allowance and trusts nothing in it', () => {
    expect(sanitizeAllowance({ places: 3, kinds: ['oak-sapling', 'castle', 4, 'jetty'] })).toEqual({
      places: 3,
      kinds: ['oak-sapling', 'jetty'],
    });
    expect(sanitizeAllowance({ places: 400, kinds: [] }).places).toBe(MAX_PLACED_ITEMS);
    expect(sanitizeAllowance({ places: -2, kinds: 'oak-sapling' })).toEqual({ places: 0, kinds: [] });
    for (const junk of [null, undefined, 'x', 4, [], { places: Number.NaN }]) {
      expect(sanitizeAllowance(junk)).toEqual({ places: 0, kinds: [] });
    }
  });
});

describe('choosing a spot', () => {
  it('tells the shell about the tile at the middle of the screen, and only when the answer changes', async () => {
    const { placing, posted, markers, spotFor, lookAt, of } = rig();
    const good = spotFor('oak-sapling');
    lookAt(good);
    await placing.onShellMessage({ type: 'shell:placing', kind: 'oak-sapling', allowance: EVERYTHING });
    expect(placing.isPlacing()).toBe(true);
    expect(of('world:placing')).toHaveLength(1);
    expect(posted[posted.length - 1]).toMatchObject({
      type: 'world:placing',
      spot: { kind: 'oak-sapling', ok: true, ...good, region: 'temperate' },
    });
    expect(markers[markers.length - 1]).toEqual({ ...good, ok: true });

    // Looking at the same tile again says nothing new.
    placing.onFrame(1_000);
    placing.onFrame(1_000 + PLACING_PROBE_INTERVAL_MS);
    expect(of('world:placing')).toHaveLength(1);

    lookAt({ gridX: -1, gridY: -1 });
    placing.onFrame(1_000 + PLACING_PROBE_INTERVAL_MS + 10);
    expect(of('world:placing')).toHaveLength(1);
    placing.onFrame(1_000 + PLACING_PROBE_INTERVAL_MS * 2);
    expect(posted[posted.length - 1]).toMatchObject({ spot: { ok: false, reason: 'outside-patch' } });
    expect(markers[markers.length - 1]).toBeNull();

    lookAt(null);
    placing.onFrame(1_000 + PLACING_PROBE_INTERVAL_MS * 3);
    expect(of('world:placing')).toHaveLength(2);
  });

  it('says why a spot is refused, with the ground and the region it found', async () => {
    const { state, placing, posted, lookAt } = rig();
    const session = state.session!;
    let sea: { gridX: number; gridY: number } | null = null;
    for (const tile of session.state.terrain.tiles) {
      if (tile.biome === 'open_ocean') sea = { gridX: tile.gx, gridY: tile.gy };
    }
    lookAt(sea);
    await placing.onShellMessage({ type: 'shell:placing', kind: 'oak-sapling', allowance: EVERYTHING });
    expect(posted[posted.length - 1]).toMatchObject({
      spot: { ok: false, reason: 'sea', ground: 'abyssal_ooze', region: 'marine', ...sea! },
    });

    await placing.onShellMessage({ type: 'shell:placing', kind: 'oak-sapling', allowance: { places: 4, kinds: ['jetty'] } });
    expect(posted[posted.length - 1]).toMatchObject({ spot: { ok: false, reason: 'not-unlocked' } });
  });

  it('goes by the ground the player can see where the renderer has sculpted over a tile', async () => {
    const { state, placing, posted, spotFor, lookAt, sculpt, dispatched, of } = rig();
    const flank = spotFor('oak-sapling');
    // The tile is turf. The mountain drawn over it is scree, which roots no tree.
    sculpt(flank, 'scree');
    lookAt(flank);
    await placing.onShellMessage({ type: 'shell:placing', kind: 'oak-sapling', allowance: EVERYTHING });
    expect(posted[posted.length - 1]).toMatchObject({
      spot: { kind: 'oak-sapling', ok: false, reason: 'cannot-root', ground: 'scree' },
    });
    // The worker is not asked to place where the bar has just refused.
    await placing.onShellMessage({ type: 'shell:place', kind: 'oak-sapling', allowance: EVERYTHING });
    expect(dispatched()).toBe(0);
    expect(of('world:placed').pop()).toMatchObject({ spot: { ok: false, reason: 'cannot-root', ground: 'scree' } });
    expect(state.session!.playerLayer).toBeUndefined();

    // A bilberry roots in scree, and a cairn stands on it, so the same flank takes those.
    await placing.onShellMessage({ type: 'shell:placing', kind: 'berry-bush', allowance: EVERYTHING });
    expect(posted[posted.length - 1]).toMatchObject({ spot: { kind: 'berry-bush', ok: true } });
    await placing.onShellMessage({ type: 'shell:placing', kind: 'stone-cairn', allowance: EVERYTHING });
    expect(posted[posted.length - 1]).toMatchObject({ spot: { kind: 'stone-cairn', ok: true } });
    // Snow drawn over the tile takes nothing that grows and nothing that stands.
    sculpt(flank, 'snow');
    await placing.onShellMessage({ type: 'shell:placing', kind: 'stone-cairn', allowance: EVERYTHING });
    expect(posted[posted.length - 1]).toMatchObject({ spot: { ok: false, reason: 'wrong-ground', ground: 'snow' } });
    expect(await placing.debugPlace('stone-cairn', flank.gridX, flank.gridY)).toMatchObject({ ok: false, reason: 'wrong-ground' });
  });

  it('stops when the shell puts the item down', async () => {
    const { placing, markers, spotFor, lookAt, of } = rig();
    lookAt(spotFor('stone-cairn'));
    await placing.onShellMessage({ type: 'shell:placing', kind: 'stone-cairn', allowance: EVERYTHING });
    await placing.onShellMessage({ type: 'shell:placing', kind: null });
    expect(placing.isPlacing()).toBe(false);
    expect(markers[markers.length - 1]).toBeNull();
    const before = of('world:placing').length;
    lookAt({ gridX: 3, gridY: 3 });
    placing.onFrame(50_000);
    expect(of('world:placing')).toHaveLength(before);
  });

  it('leaves other shell messages alone', async () => {
    const { placing, posted } = rig();
    expect(await placing.onShellMessage({ type: 'shell:setAttributes' })).toBe(false);
    expect(posted).toEqual([]);
  });
});

describe('placing and removing', () => {
  it('places at the middle of the screen, reports the item, and saves', async () => {
    const { state, placing, spotFor, lookAt, of, autosaves } = rig();
    const spot = spotFor('wildflower-patch');
    lookAt(spot);
    await placing.onShellMessage({ type: 'shell:placing', kind: 'wildflower-patch', allowance: EVERYTHING });
    expect(await placing.onShellMessage({ type: 'shell:place', kind: 'wildflower-patch', allowance: EVERYTHING })).toBe(true);

    expect(state.session!.playerLayer!.items).toHaveLength(1);
    expect(of('world:placed')).toEqual([
      expect.objectContaining({
        spot: expect.objectContaining({ ok: true, kind: 'wildflower-patch', ...spot }),
        item: expect.objectContaining({ id: 'pl-1', ...spot }),
      }),
    ]);
    expect(of('world:playerLayer').pop()).toMatchObject({ items: [{ id: 'pl-1', kind: 'wildflower-patch' }] });
    expect(autosaves()).toBe(1);
    // The same tile is now taken, and the shell hears so.
    expect(of('world:placing').pop()).toMatchObject({ spot: { ok: false, reason: 'occupied' } });
  });

  it('answers a refusal from the worker with its reason and saves nothing', async () => {
    const { state, placing, lookAt, of, autosaves } = rig();
    lookAt({ gridX: -1, gridY: -1 });
    await placing.onShellMessage({ type: 'shell:place', kind: 'oak-sapling', allowance: EVERYTHING });
    expect(of('world:placed')).toEqual([
      { type: 'world:placed', spot: expect.objectContaining({ ok: false, reason: 'outside-patch' }) },
    ]);
    expect(state.session!.playerLayer).toBeUndefined();

    lookAt({ gridX: 4, gridY: 4 });
    await placing.onShellMessage({ type: 'shell:place', kind: 'oak-sapling', allowance: { places: 3 } });
    expect(of('world:placed').pop()).toMatchObject({ spot: { ok: false, reason: 'not-unlocked' } });
    await placing.onShellMessage({ type: 'shell:place', kind: 'a castle', allowance: EVERYTHING });
    expect(of('world:placed').pop()).toMatchObject({ spot: { ok: false, reason: 'unknown-kind' } });
    expect(autosaves()).toBe(0);
    expect(of('world:playerLayer')).toEqual([]);
  });

  it('removes an item, tells the shell what is left, and saves', async () => {
    const { state, placing, spotFor, lookAt, of, autosaves } = rig();
    lookAt(spotFor('stone-cairn'));
    await placing.onShellMessage({ type: 'shell:place', kind: 'stone-cairn', allowance: EVERYTHING });
    await placing.onShellMessage({ type: 'shell:removePlaced', id: 'pl-1' });
    expect(state.session!.playerLayer!.items).toEqual([]);
    expect(of('world:playerLayer').pop()).toEqual({ type: 'world:playerLayer', items: [] });
    expect(autosaves()).toBe(2);
    expect(await placing.onShellMessage({ type: 'shell:removePlaced', id: 7 })).toBe(true);
    expect(autosaves()).toBe(2);
  });
});

describe('keeping the shell up to date', () => {
  it('posts the layer when what the shell shows of it changes, not on every picture', async () => {
    const { state, placing, spotFor, lookAt, of } = rig();
    placing.onLayer(undefined);
    placing.onLayer(undefined);
    expect(of('world:playerLayer')).toEqual([{ type: 'world:playerLayer', items: [] }]);

    lookAt(spotFor('oak-sapling'));
    await placing.onShellMessage({ type: 'shell:place', kind: 'oak-sapling', allowance: EVERYTHING });
    const count = of('world:playerLayer').length;
    const layer = state.session!.playerLayer!;
    placing.onLayer(layer);
    placing.onLayer({ ...layer, items: [{ ...layer.items[0]!, growth: layer.items[0]!.growth + 0.004 }] });
    expect(of('world:playerLayer')).toHaveLength(count);
    placing.onLayer({ ...layer, items: [{ ...layer.items[0]!, growth: layer.items[0]!.growth + 0.2 }] });
    placing.onLayer({ ...layer, items: [{ ...layer.items[0]!, growth: layer.items[0]!.growth + 0.2, visitors: 2 }] });
    expect(of('world:playerLayer')).toHaveLength(count + 2);
  });

  it('announces what a loaded world holds even when it is the same as before', () => {
    const { placing, of } = rig();
    placing.announce(undefined);
    placing.announce(undefined);
    expect(of('world:playerLayer')).toHaveLength(2);
  });

  it('tells the shell once each time the player taps an animal', () => {
    const { placing, select, of } = rig();
    placing.onFrame(1);
    select({ id: 'fox-3', speciesId: 'fox' });
    placing.onFrame(2);
    placing.onFrame(3);
    select({ id: 'deer-9', speciesId: 'deer' });
    placing.onFrame(4);
    select(null);
    placing.onFrame(5);
    select({ id: 'fox-3', speciesId: 'fox' });
    placing.onFrame(6);
    expect(of('world:spotted')).toEqual([
      { type: 'world:spotted', speciesId: 'fox' },
      { type: 'world:spotted', speciesId: 'deer' },
      { type: 'world:spotted', speciesId: 'fox' },
    ]);
  });
});

describe('placing for tests and captures', () => {
  it('places on a named tile through the worker, which still checks the spot', async () => {
    const { state, placing, spotFor, of } = rig();
    const spot = spotFor('lighthouse');
    expect(await placing.debugPlace('lighthouse', spot.gridX, spot.gridY)).toMatchObject({ ok: true });
    expect(await placing.debugPlace('lighthouse', spot.gridX, spot.gridY)).toMatchObject({ ok: false, reason: 'occupied' });
    expect(await placing.debugPlace('oak-sapling', -4, 2)).toMatchObject({ ok: false, reason: 'outside-patch' });
    expect(state.session!.playerLayer!.items.map((item) => item.kind)).toEqual(['lighthouse']);
    expect(of('world:playerLayer').pop()).toMatchObject({ items: [{ kind: 'lighthouse' }] });
  });

  it('fills the places with one of each kind asked for, wherever each first fits', async () => {
    const { state, placing } = rig();
    const placed = await placing.debugFurnish([...PLACED_KINDS, 'castle']);
    // Fourteen kinds asked for and twelve places: the last two find no room.
    expect(placed).toHaveLength(MAX_PLACED_ITEMS);
    expect(placed.map((item) => item.kind)).toEqual(PLACED_KINDS.slice(0, MAX_PLACED_ITEMS));
    expect(new Set(placed.map((item) => `${item.gridX},${item.gridY}`)).size).toBe(MAX_PLACED_ITEMS);
    expect(state.session!.playerLayer!.items).toEqual(placed);
  });
});
