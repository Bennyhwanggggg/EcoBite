/**
 * EcoBite attribute package — public API for UI / sim / render workers.
 *
 * Presentation and simulation depend only on {@link AttributeVector}.
 * Swap {@link RandomAttributeProvider} for on-device food / Health in P1.
 */
export {
  ATTRIBUTE_KEYS,
  DEFAULT_ATTRIBUTES,
  clampAttributeVector,
  type AttributeVector,
} from './types';

export { mergeAttributes, blendAttributes } from './merge';

export {
  DEFAULT_DIET_SHARES,
  dietToAttributes,
  normalizeDietShares,
  type DietShares,
} from './diet';

export {
  DietAttributeProvider,
  RandomAttributeProvider,
  createSeededRng,
  resolveProviders,
  type IAttributeProvider,
  type RandomAttributeKind,
} from './providers';
