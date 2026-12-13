import { describe, expect, it } from 'vitest';

import { ECOBITE_PERF_ENABLE_JS, isEcobitePerfEnabled } from './perfFlag';

describe('EcoBite perf flag', () => {
  it('stays off unless the build explicitly asks for it', () => {
    expect(isEcobitePerfEnabled(undefined, true)).toBe(false);
    expect(isEcobitePerfEnabled(undefined, false)).toBe(false);
    expect(isEcobitePerfEnabled('0', true)).toBe(false);
    expect(isEcobitePerfEnabled('0', false)).toBe(false);
    expect(isEcobitePerfEnabled('1', false)).toBe(true);
    expect(isEcobitePerfEnabled('1', true)).toBe(true);
  });

  it('enables the world readout by calling setEnabled', () => {
    expect(ECOBITE_PERF_ENABLE_JS).toContain('__ecobitePerf');
    expect(ECOBITE_PERF_ENABLE_JS).toContain('setEnabled(true)');
  });
});
