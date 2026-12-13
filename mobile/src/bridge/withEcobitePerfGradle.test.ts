import { describe, expect, it } from 'vitest';

import { applyPerfBundleInput, ECOBITE_PERF_BUNDLE_INPUT } from '../../plugins/withEcobitePerfGradle.js';

const GROOVY = `apply plugin: "com.android.application"\nandroid {\n    namespace "com.ecobite.app"\n}\n`;

describe('perf bundle gradle input', () => {
  it('appends the env var as an input of the release bundle tasks', () => {
    const next = applyPerfBundleInput(GROOVY, 'groovy');
    expect(next).toContain(ECOBITE_PERF_BUNDLE_INPUT);
    expect(next).toContain('System.getenv("EXPO_PUBLIC_ECOBITE_PERF")');
    expect(next).toContain('createBundle');
    expect(next).toContain('JsAndAssets');
    expect(next).toContain('inputs.property("EXPO_PUBLIC_ECOBITE_PERF"');
  });

  it('does not append a second copy when prebuild runs again', () => {
    const once = applyPerfBundleInput(GROOVY, 'groovy');
    expect(applyPerfBundleInput(once, 'groovy')).toBe(once);
  });

  it('uses kotlin syntax when the generated build file is kts', () => {
    const next = applyPerfBundleInput('plugins { id("com.android.application") }\n', 'kt');
    expect(next).toContain('tasks.configureEach {');
    expect(next).not.toContain('tasks.configureEach { task ->');
  });
});
