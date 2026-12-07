import { describe, expect, it } from 'vitest';

import { CATCH_UP_MEDIAN_CPU_MS, CATCH_UP_SUBSTEP_CAP, catchUpPaceViolation, median } from './catchUpPace';
import { MAX_CATCHUP_SUBSTEPS } from './realTimeClock';

describe('offline catch-up pace check', () => {
  it('keeps the published substep cap and ignores a single slow sample', () => {
    expect(MAX_CATCHUP_SUBSTEPS).toBe(CATCH_UP_SUBSTEP_CAP);
    expect(median([51.49, 18, 16, 14, 15])).toBe(16);
    expect(
      catchUpPaceViolation([
        { cpuDurationMs: 51.49, integratedSubsteps: 2 },
        { cpuDurationMs: 18, integratedSubsteps: 3 },
        { cpuDurationMs: 16, integratedSubsteps: 2 },
        { cpuDurationMs: 14, integratedSubsteps: 4 },
        { cpuDurationMs: 15, integratedSubsteps: 3 },
      ]),
    ).toBeNull();
  });

  it('fails when the median leaves the headroom or a repeat integrates past the cap', () => {
    const slow = catchUpPaceViolation([
      { cpuDurationMs: 240, integratedSubsteps: 12 },
      { cpuDurationMs: 260, integratedSubsteps: 12 },
      { cpuDurationMs: 250, integratedSubsteps: 12 },
    ]);
    expect(slow).toContain(`not under ${CATCH_UP_MEDIAN_CPU_MS}`);
    const uncapped = catchUpPaceViolation([
      { cpuDurationMs: 12, integratedSubsteps: 12 },
      { cpuDurationMs: 12, integratedSubsteps: 80 },
    ]);
    expect(uncapped).toContain('80 substeps');
  });
});
