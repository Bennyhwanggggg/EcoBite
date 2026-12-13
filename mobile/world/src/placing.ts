/**
 * Placing mode, between the shell and the world.
 *
 * The shell says which item the player is holding and what the Journal allows. This
 * reads the tile at the middle of the screen, tells the shell whether the item can go
 * there and why not, and on "Place here" asks the sim worker, which checks again itself.
 * It also tells the shell what is placed, and which animal the player has just tapped.
 */
import {
  MAX_PLACED_ITEMS,
  PLACED_KINDS,
  canPlace,
  groundRefusal,
  isPlacedKind,
  type GameSession,
  type PlaceAllowance,
  type PlaceVerdict,
  type PlacedItem,
  type PlacedKind,
  type PlayerLayer,
} from './sim';
import type { GroundType } from './environment/rules';
import type { SimDispatch } from './sim/simHost';
import type { WireReply } from './sim/simThread';

export type PlacingWorld = {
  tileAtScreenCentre: () => { gridX: number; gridY: number } | null;
  /** The ground drawn at a tile's centre. Null when the world cannot say. */
  drawnGroundAt: (gridX: number, gridY: number) => string | null;
  places: { setMarker: (marker: { gridX: number; gridY: number; ok: boolean } | null) => void };
  inspector: {
    getSelectedEntityId: () => string | null;
    getSelectedViewModel: () => { speciesId: string } | null;
  };
};

export type PlacingDeps = {
  world: () => PlacingWorld;
  session: () => GameSession;
  dispatch: (command: SimDispatch) => Promise<WireReply>;
  post: (payload: unknown) => void;
  autosave: () => Promise<void>;
};

export type PlacingShellMessage = {
  type: string;
  kind?: unknown;
  allowance?: unknown;
  id?: unknown;
};

/** How often the spot under the marker is read while placing. */
export const PLACING_PROBE_INTERVAL_MS = 200;

const NO_ALLOWANCE: PlaceAllowance = { places: 0, kinds: [] };

export function sanitizeAllowance(raw: unknown): PlaceAllowance {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return NO_ALLOWANCE;
  const blob = raw as { places?: unknown; kinds?: unknown };
  const places =
    typeof blob.places === 'number' && Number.isFinite(blob.places)
      ? Math.min(MAX_PLACED_ITEMS, Math.max(0, Math.floor(blob.places)))
      : 0;
  const kinds = Array.isArray(blob.kinds) ? blob.kinds.filter(isPlacedKind) : [];
  return { places, kinds };
}

function spotOf(kind: string, verdict: PlaceVerdict) {
  return {
    kind,
    ok: verdict.ok,
    ...(verdict.ok ? {} : { reason: verdict.reason }),
    ...(verdict.site
      ? {
          gridX: verdict.site.gridX,
          gridY: verdict.site.gridY,
          ground: verdict.site.ground,
          region: verdict.site.region,
          wetland: verdict.site.wetland,
        }
      : {}),
  };
}

/** What changes in an item that the shell shows: its size in tenths, how it is doing, its visitors. */
function layerSignature(layer: PlayerLayer | undefined): string {
  if (!layer) return '';
  return layer.items
    .map(
      (item: PlacedItem) =>
        `${item.id}:${item.kind}:${Math.floor(item.growth * 10)}:${Math.floor(item.vitality * 10)}:${item.visitors}`,
    )
    .join('|');
}

export function createPlacing(deps: PlacingDeps) {
  let holding: { kind: PlacedKind; allowance: PlaceAllowance } | null = null;
  let lastProbeMs = 0;
  let lastSpotKey = '';
  let lastLayerKey: string | null = null;
  let lastSelected: string | null = null;

  const postLayer = (layer: PlayerLayer | undefined, force = false) => {
    const key = layerSignature(layer);
    if (!force && key === lastLayerKey) return;
    lastLayerKey = key;
    deps.post({ type: 'world:playerLayer', items: layer?.items ?? [] });
  };

  /**
   * What the rules say about a tile, then what the player can see. Where the renderer has
   * sculpted a mountain flank over a tile of turf, the ground drawn there decides, so the
   * bar never calls bare scree a good spot for an oak.
   */
  const verdictAt = (
    kind: unknown,
    gridX: number,
    gridY: number,
    allowance: PlaceAllowance,
  ): PlaceVerdict => {
    const verdict = canPlace(deps.session(), kind, gridX, gridY, allowance);
    if (!verdict.ok || !isPlacedKind(kind)) return verdict;
    const drawn = deps.world().drawnGroundAt(gridX, gridY) as GroundType | null;
    if (!drawn || drawn === verdict.site.ground) return verdict;
    const refusal = groundRefusal(kind, drawn);
    return refusal ? { ok: false, reason: refusal, site: { ...verdict.site, ground: drawn } } : verdict;
  };

  const probe = (force = false) => {
    if (!holding) return;
    const world = deps.world();
    const tile = world.tileAtScreenCentre();
    const verdict = verdictAt(holding.kind, tile?.gridX ?? -1, tile?.gridY ?? -1, holding.allowance);
    world.places.setMarker(
      tile && tile.gridX >= 0 ? { gridX: tile.gridX, gridY: tile.gridY, ok: verdict.ok } : null,
    );
    const spot = spotOf(holding.kind, verdict);
    const key = JSON.stringify(spot);
    if (!force && key === lastSpotKey) return;
    lastSpotKey = key;
    deps.post({ type: 'world:placing', spot });
  };

  const stop = () => {
    holding = null;
    lastSpotKey = '';
    deps.world().places.setMarker(null);
  };

  return {
    /** Returns true when the message was one of placement's. */
    async onShellMessage(message: PlacingShellMessage): Promise<boolean> {
      if (message.type === 'shell:placing') {
        if (!isPlacedKind(message.kind)) {
          stop();
          return true;
        }
        holding = { kind: message.kind, allowance: sanitizeAllowance(message.allowance) };
        lastProbeMs = 0;
        probe(true);
        return true;
      }
      if (message.type === 'shell:place') {
        const kind = typeof message.kind === 'string' ? message.kind : '';
        const allowance = sanitizeAllowance(message.allowance);
        const tile = deps.world().tileAtScreenCentre();
        const gridX = tile?.gridX ?? -1;
        const gridY = tile?.gridY ?? -1;
        let verdict = verdictAt(kind, gridX, gridY, allowance);
        let layer: PlayerLayer | undefined;
        if (verdict.ok) {
          // The worker checks the spot again itself, and its answer is the one that counts.
          const reply = await deps.dispatch({ op: 'place', kind, gridX, gridY, allowance, includeSession: true });
          verdict = reply.placement ?? { ok: false, reason: 'outside-patch', site: null };
          layer = reply.session?.playerLayer;
        }
        const item = verdict.ok
          ? layer?.items.find((it) => it.gridX === verdict.site.gridX && it.gridY === verdict.site.gridY)
          : undefined;
        deps.post({ type: 'world:placed', spot: spotOf(kind, verdict), ...(item ? { item } : {}) });
        if (verdict.ok) {
          postLayer(layer, true);
          await deps.autosave();
        }
        probe(true);
        return true;
      }
      if (message.type === 'shell:removePlaced') {
        if (typeof message.id !== 'string') return true;
        const reply = await deps.dispatch({ op: 'removePlaced', itemId: message.id, includeSession: true });
        postLayer(reply.session?.playerLayer, true);
        await deps.autosave();
        probe(true);
        return true;
      }
      return false;
    },

    /** Once a frame. Cheap unless the player is placing. */
    onFrame(nowMs: number): void {
      const world = deps.world();
      const selected = world.inspector.getSelectedEntityId();
      if (selected !== lastSelected) {
        lastSelected = selected;
        const speciesId = selected ? world.inspector.getSelectedViewModel()?.speciesId : undefined;
        if (speciesId) deps.post({ type: 'world:spotted', speciesId });
      }
      if (!holding || nowMs - lastProbeMs < PLACING_PROBE_INTERVAL_MS) return;
      lastProbeMs = nowMs;
      probe();
    },

    /** With each picture of the world. Tells the shell when what it shows of the layer has changed. */
    onLayer(layer: PlayerLayer | undefined): void {
      postLayer(layer);
    },

    /** After a load or a reset, so the shell starts from what this world holds. */
    announce(layer: PlayerLayer | undefined): void {
      postLayer(layer, true);
    },

    isPlacing: () => holding !== null,

    /**
     * For tests and captures: place `kind` on a tile as if every item were unlocked.
     * The worker still checks the spot, so the ecology rules hold.
     */
    async debugPlace(kind: string, gridX: number, gridY: number): Promise<PlaceVerdict> {
      const seen = verdictAt(kind, gridX, gridY, EVERYTHING);
      if (!seen.ok) return seen;
      const reply = await deps.dispatch({
        op: 'place',
        kind,
        gridX,
        gridY,
        allowance: EVERYTHING,
        includeSession: true,
      });
      postLayer(reply.session?.playerLayer, true);
      return reply.placement ?? { ok: false, reason: 'outside-patch', site: null };
    },

    /** For tests and captures: place each kind on the first tile that takes it. Returns what was placed. */
    async debugFurnish(kinds: readonly string[]): Promise<PlacedItem[]> {
      for (const kind of kinds) {
        const { width, height } = deps.session().state.terrain;
        search: for (let gridY = 0; gridY < height; gridY += 1) {
          for (let gridX = 0; gridX < width; gridX += 1) {
            if (!verdictAt(kind, gridX, gridY, EVERYTHING).ok) continue;
            await this.debugPlace(kind, gridX, gridY);
            break search;
          }
        }
      }
      return deps.session().playerLayer?.items ?? [];
    },
  };
}

const EVERYTHING: PlaceAllowance = { places: MAX_PLACED_ITEMS, kinds: PLACED_KINDS };

export type Placing = ReturnType<typeof createPlacing>;
