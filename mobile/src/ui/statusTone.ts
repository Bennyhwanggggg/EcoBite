import type { ToneName } from '../theme';

type BalanceStatus = 'Thriving' | 'Balanced' | 'Stressed';

/**
 * Tone for the world's balance status. The status word is always shown or
 * read out beside it, so colour is never the only cue.
 */
export function balanceTone(status: BalanceStatus): ToneName {
  if (status === 'Thriving') return 'good';
  if (status === 'Balanced') return 'warn';
  return 'bad';
}
