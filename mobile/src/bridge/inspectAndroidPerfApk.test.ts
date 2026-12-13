import { describe, expect, it } from 'vitest';

import {
  PERF_OFF_MARKER,
  PERF_ON_MARKER,
  perfVariantFromBytes,
} from '../../scripts/inspect-android-perf-apk.mjs';

describe('inspect android perf apk', () => {
  it('reads a single inlined marker', () => {
    expect(perfVariantFromBytes(`prefix ${PERF_OFF_MARKER} suffix`)).toBe('off');
    expect(perfVariantFromBytes(Buffer.from(PERF_ON_MARKER))).toBe('on');
  });

  it('refuses a bundle that still contains both markers', () => {
    expect(perfVariantFromBytes(`${PERF_ON_MARKER}\n${PERF_OFF_MARKER}`)).toBe('both');
    expect(perfVariantFromBytes('no marker here')).toBe('missing');
  });
});
