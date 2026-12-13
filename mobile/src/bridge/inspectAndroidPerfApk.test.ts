import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  PERF_OFF_MARKER,
  PERF_ON_MARKER,
  inspectApk,
  perfVariantFromBytes,
} from '../../scripts/inspect-android-perf-apk.mjs';

describe('inspect android perf apk', () => {
  it('reads a single inlined marker', () => {
    expect(perfVariantFromBytes(`prefix ${PERF_OFF_MARKER} suffix`)).toBe('off');
    const onBytes = Uint8Array.from(PERF_ON_MARKER, (ch) => ch.charCodeAt(0));
    expect(perfVariantFromBytes(onBytes)).toBe('on');
  });

  it('refuses a bundle that still contains both markers', () => {
    expect(perfVariantFromBytes(`${PERF_ON_MARKER}\n${PERF_OFF_MARKER}`)).toBe('both');
    expect(perfVariantFromBytes('no marker here')).toBe('missing');
  });

  it('reads a marker inside a bundle larger than the unzip default buffer', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ecobite-apk-'));
    try {
      const bundle = Buffer.alloc(5 * 1024 * 1024, 0x61);
      Buffer.from(PERF_OFF_MARKER).copy(bundle, 2 * 1024 * 1024);
      writeFileSync(join(dir, 'index.android.bundle'), bundle);
      execFileSync('zip', ['-q', 'app.apk', 'index.android.bundle'], { cwd: dir });
      await expect(inspectApk(join(dir, 'app.apk'))).resolves.toBe('off');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
