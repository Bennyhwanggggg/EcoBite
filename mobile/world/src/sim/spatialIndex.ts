import { PATCH_HALF_SIZE, PATCH_SIZE, wrapGridIndex, wrapSimCoord, wrapSimDelta } from './terrain';
import type { AnimalEntity } from './types';

const REGIONS_PER_AXIS = 8;
const REGION_SIZE = PATCH_SIZE / REGIONS_PER_AXIS;

/**
 * Toroidal / spherical regional spatial hash over the seamless 360°-wrapping simulation domain.
 * Buckets live AnimalEntity instances into coarse 6m × 6m cells and queries across wrap seams.
 */
export class SpatialEntityIndex {
  private readonly buckets: AnimalEntity[][];

  constructor(entities: readonly AnimalEntity[]) {
    this.buckets = Array.from(
      { length: REGIONS_PER_AXIS * REGIONS_PER_AXIS },
      () => [],
    );
    for (const entity of entities) {
      const { rx, ry } = this.toRegion(entity.position.x, entity.position.z);
      this.buckets[ry * REGIONS_PER_AXIS + rx]!.push(entity);
    }
  }

  private toRegion(x: number, z: number): { rx: number; ry: number } {
    const wx = wrapSimCoord(x, PATCH_SIZE);
    const wz = wrapSimCoord(z, PATCH_SIZE);
    const rx = wrapGridIndex(
      Math.floor((wx + PATCH_HALF_SIZE) / REGION_SIZE),
      REGIONS_PER_AXIS,
    );
    const ry = wrapGridIndex(
      Math.floor((wz + PATCH_HALF_SIZE) / REGION_SIZE),
      REGIONS_PER_AXIS,
    );
    return { rx, ry };
  }

  private regionEdgeSqrDist(x: number, z: number, rx: number, ry: number): number {
    const cx = -PATCH_HALF_SIZE + (rx + 0.5) * REGION_SIZE;
    const cz = -PATCH_HALF_SIZE + (ry + 0.5) * REGION_SIZE;
    const ox = Math.max(0, Math.abs(wrapSimDelta(x - cx, PATCH_SIZE)) - REGION_SIZE * 0.5);
    const oz = Math.max(0, Math.abs(wrapSimDelta(z - cz, PATCH_SIZE)) - REGION_SIZE * 0.5);
    return ox * ox + oz * oz;
  }

  queryInRadius(
    x: number,
    z: number,
    radius: number,
    predicate?: (entity: AnimalEntity) => boolean,
  ): AnimalEntity[] {
    const { rx: orx, ry: ory } = this.toRegion(x, z);
    const span = Math.min(
      Math.floor(REGIONS_PER_AXIS / 2),
      Math.max(1, Math.ceil(radius / REGION_SIZE)),
    );
    const rSqr = radius * radius;
    const out: AnimalEntity[] = [];
    const visited = new Set<number>();

    for (let dy = -span; dy <= span; dy += 1) {
      const ry = wrapGridIndex(ory + dy, REGIONS_PER_AXIS);
      for (let dx = -span; dx <= span; dx += 1) {
        const rx = wrapGridIndex(orx + dx, REGIONS_PER_AXIS);
        const key = ry * REGIONS_PER_AXIS + rx;
        if (visited.has(key)) continue;
        visited.add(key);
        if (this.regionEdgeSqrDist(x, z, rx, ry) > rSqr) continue;

        const bucket = this.buckets[key]!;
        for (const entity of bucket) {
          if (predicate && !predicate(entity)) continue;
          const ex = wrapSimDelta(entity.position.x - x, PATCH_SIZE);
          const ez = wrapSimDelta(entity.position.z - z, PATCH_SIZE);
          if (ex * ex + ez * ez <= rSqr) {
            out.push(entity);
          }
        }
      }
    }

    return out;
  }

  closestInRadius(
    x: number,
    z: number,
    radius: number,
    predicate?: (entity: AnimalEntity) => boolean,
  ): AnimalEntity | null {
    const { rx: orx, ry: ory } = this.toRegion(x, z);
    const span = Math.min(
      Math.floor(REGIONS_PER_AXIS / 2),
      Math.max(1, Math.ceil(radius / REGION_SIZE)),
    );
    const rSqr = radius * radius;
    const visited = new Set<number>();

    const candidates: { key: number; edgeSqr: number }[] = [];
    for (let dy = -span; dy <= span; dy += 1) {
      const ry = wrapGridIndex(ory + dy, REGIONS_PER_AXIS);
      for (let dx = -span; dx <= span; dx += 1) {
        const rx = wrapGridIndex(orx + dx, REGIONS_PER_AXIS);
        const key = ry * REGIONS_PER_AXIS + rx;
        if (visited.has(key)) continue;
        visited.add(key);
        const edgeSqr = this.regionEdgeSqrDist(x, z, rx, ry);
        if (edgeSqr <= rSqr) {
          candidates.push({ key, edgeSqr });
        }
      }
    }
    candidates.sort((a, b) => a.edgeSqr - b.edgeSqr);

    let best: AnimalEntity | null = null;
    let bestSqr = rSqr + 1e-6;

    for (const region of candidates) {
      if (bestSqr <= region.edgeSqr) break;
      const bucket = this.buckets[region.key]!;
      for (const entity of bucket) {
        if (predicate && !predicate(entity)) continue;
        const dx = wrapSimDelta(entity.position.x - x, PATCH_SIZE);
        const dz = wrapSimDelta(entity.position.z - z, PATCH_SIZE);
        const sqr = dx * dx + dz * dz;
        if (sqr < bestSqr) {
          bestSqr = sqr;
          best = entity;
        }
      }
    }

    return best;
  }
}
