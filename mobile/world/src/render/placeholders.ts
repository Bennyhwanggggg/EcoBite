/**
 * @deprecated Prefer `animals.ts` + `biome.ts`.
 * Kept as a thin re-export so older imports keep typechecking during the greybox cutover.
 */
export { createAnimalSystem as createPlaceholderCritters } from './animals';
export type { AnimalSystem } from './animals';

/** No-op legacy helper — animation now lives on AnimationMixer in animals.ts. */
export function animatePlaceholders(_group: unknown, _time: number): void {
  void _group;
  void _time;
}
