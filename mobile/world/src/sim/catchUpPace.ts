/**
 * Hard cap on coarse catch-up substeps. This matches `MAX_CATCHUP_SUBSTEPS`
 * in realTimeClock.ts. The pace helper does not import the simulation, so
 * loading it from a test cannot change module init order.
 */
export const CATCH_UP_SUBSTEP_CAP = 12;

/**
 * How many times a test runs one offline catch-up before judging its pace.
 * A single sample on a shared runner is noise: unchanged code measured 51.49ms
 * against a 50ms ceiling.
 */
export const CATCH_UP_PACE_REPEATS = 5;

/**
 * Median `cpuDurationMs` ceiling. Local medians of this catch-up are about
 * 8–17ms. The 51.49ms GitHub sample was one slow slice of that same work, so
 * the ceiling sits above it (120ms) and still fails a catch-up that stops
 * being a handful of coarse steps.
 */
export const CATCH_UP_MEDIAN_CPU_MS = 120;

export type CatchUpPaceSample = {
  cpuDurationMs: number;
  integratedSubsteps: number;
};

export function median(values: number[]): number {
  if (values.length === 0) return Number.POSITIVE_INFINITY;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Pass/fail for offline catch-up pace. Substep count is strict on every
 * repeat. Timing uses the median, so one slow sample cannot fail the test.
 * Returns null when the samples are inside the limit.
 */
export function catchUpPaceViolation(
  samples: CatchUpPaceSample[],
  limits: { medianCpuMs?: number; maxSubsteps?: number } = {},
): string | null {
  const medianCpuMs = limits.medianCpuMs ?? CATCH_UP_MEDIAN_CPU_MS;
  const maxSubsteps = limits.maxSubsteps ?? CATCH_UP_SUBSTEP_CAP;
  if (samples.length === 0) return 'catch-up pace has no samples';
  for (const [index, sample] of samples.entries()) {
    if (sample.integratedSubsteps > maxSubsteps) {
      return `catch-up repeat ${index + 1} integrated ${sample.integratedSubsteps} substeps, above ${maxSubsteps}`;
    }
  }
  const cpuMedian = median(samples.map((sample) => sample.cpuDurationMs));
  if (!(cpuMedian < medianCpuMs)) {
    const listed = samples.map((sample) => sample.cpuDurationMs.toFixed(1)).join(', ');
    return `catch-up median cpu ${cpuMedian.toFixed(1)} ms is not under ${medianCpuMs} ms (samples ${listed})`;
  }
  return null;
}
