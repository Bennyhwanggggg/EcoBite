/**
 * Say whether a release APK was bundled with the frame log on.
 *
 *   node scripts/inspect-android-perf-apk.mjs path/to/app-release.apk
 *
 * The release bundle contains exactly one of these strings after minification
 * folds the flag. An installed build prints the same line once at launch:
 * `EcoBitePerf build enabled=0` or `enabled=1`.
 */
import { execFileSync } from 'node:child_process';

export const PERF_ON_MARKER = 'EcoBitePerf build enabled=1';
export const PERF_OFF_MARKER = 'EcoBitePerf build enabled=0';

function latin1(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 1) text += String.fromCharCode(bytes[i]);
  return text;
}

export function perfVariantFromBytes(bytes) {
  const text = typeof bytes === 'string' ? bytes : latin1(bytes);
  const on = text.includes(PERF_ON_MARKER);
  const off = text.includes(PERF_OFF_MARKER);
  if (on && off) return 'both';
  if (on) return 'on';
  if (off) return 'off';
  return 'missing';
}

function bundleFromApk(apkPath) {
  const listing = execFileSync('unzip', ['-Z1', apkPath], { encoding: 'utf8' });
  const names = listing
    .split('\n')
    .map((line) => line.trim())
    .filter((name) => name.endsWith('index.android.bundle'));
  if (names.length === 0) {
    throw new Error(`No index.android.bundle in ${apkPath}`);
  }
  const chunks = names.map((name) => execFileSync('unzip', ['-p', apkPath, name]));
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function inspectApk(apkPath) {
  return perfVariantFromBytes(bundleFromApk(apkPath));
}

function report(variant, apkPath) {
  if (variant === 'on') {
    console.log(`${apkPath}: perf log ON (${PERF_ON_MARKER})`);
    return 0;
  }
  if (variant === 'off') {
    console.log(`${apkPath}: perf log OFF (${PERF_OFF_MARKER})`);
    return 0;
  }
  if (variant === 'both') {
    console.error(
      `${apkPath}: both perf markers are in the bundle, so this file does not say which build it is. Launch it and read logcat for "${PERF_OFF_MARKER.slice(0, 24)}".`,
    );
    return 2;
  }
  console.error(
    `${apkPath}: no EcoBitePerf build marker in index.android.bundle. This is not a release bundle of this app, or the bundle task did not run.`,
  );
  return 1;
}

const isDirectRun = process.argv[1] && process.argv[1].endsWith('inspect-android-perf-apk.mjs');
if (isDirectRun) {
  const apkPath = process.argv[2];
  if (!apkPath) {
    console.error('Usage: node scripts/inspect-android-perf-apk.mjs <app.apk>');
    process.exit(1);
  }
  process.exit(report(inspectApk(apkPath), apkPath));
}
