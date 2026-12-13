import { describe, expect, it } from 'vitest';

import { PERF_OFF_MARKER, PERF_ON_MARKER } from '../../scripts/inspect-android-perf-apk.mjs';
import { ECOBITE_PERF_BUILD_MARKER, ECOBITE_PERF_ENABLE_JS, isEcobitePerfEnabled } from './perfFlag';

describe('EcoBite perf flag', () => {
  it('stays off unless the build explicitly asks for it', () => {
    expect(isEcobitePerfEnabled(undefined, true)).toBe(false);
    expect(isEcobitePerfEnabled(undefined, false)).toBe(false);
    expect(isEcobitePerfEnabled('0', true)).toBe(false);
    expect(isEcobitePerfEnabled('0', false)).toBe(false);
    expect(isEcobitePerfEnabled('1', false)).toBe(true);
    expect(isEcobitePerfEnabled('1', true)).toBe(true);
  });

  it('inlines one build marker that matches the flag', () => {
    expect([PERF_ON_MARKER, PERF_OFF_MARKER]).toContain(ECOBITE_PERF_BUILD_MARKER);
    expect(ECOBITE_PERF_BUILD_MARKER.endsWith(isEcobitePerfEnabled() ? '1' : '0')).toBe(true);
  });

  it('enables the world readout by calling setEnabled', () => {
    expect(ECOBITE_PERF_ENABLE_JS).toContain('__ecobitePerf');
    expect(ECOBITE_PERF_ENABLE_JS).toContain('setEnabled(true)');
  });
});
