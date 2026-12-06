/**
 * Turn an `adb logcat` capture into idle and pan frame stats.
 *
 *   adb logcat -d -v brief ReactNativeJS:I *:S | grep EcoBitePerf > perf.log
 *   node scripts/parse-ecobite-perf-log.mjs perf.log
 *
 * Reads stdin when no file is given. Lines look like:
 *   EcoBitePerf frame frameMs=16.40 jsMs=4.10 renderMs=8.20 pan=0 calls=310 triangles=800000 creatures=234 flora=2050
 */

import { readFileSync } from 'node:fs';

const FRAME_RE =
  /EcoBitePerf frame frameMs=([\d.]+) jsMs=([\d.]+) renderMs=([\d.]+) pan=([01]) calls=(\d+) triangles=(\d+) creatures=(\d+) flora=(\d+)/g;

export function parseEcobitePerfLog(text) {
  const idle = [];
  const pan = [];
  for (const match of text.matchAll(FRAME_RE)) {
    const sample = {
      frameMs: Number(match[1]),
      jsMs: Number(match[2]),
      renderMs: Number(match[3]),
      panning: match[4] === '1',
      calls: Number(match[5]),
      triangles: Number(match[6]),
      creatures: Number(match[7]),
      flora: Number(match[8]),
    };
    (sample.panning ? pan : idle).push(sample);
  }
  return { idle: summarize(idle), pan: summarize(pan) };
}

function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return round(sorted[idx]);
}

function round(n) {
  return Math.round(n * 10) / 10;
}

function median(values) {
  return percentile(values, 50);
}

function summarize(samples) {
  const frame = samples.map((s) => s.frameMs);
  const js = samples.map((s) => s.jsMs);
  const render = samples.map((s) => s.renderMs);
  const last = samples[samples.length - 1];
  return {
    n: samples.length,
    frameMs: { p50: percentile(frame, 50), p95: percentile(frame, 95) },
    jsMs: { p50: percentile(js, 50), p95: percentile(js, 95) },
    renderMs: { p50: percentile(render, 50), p95: percentile(render, 95) },
    calls: last ? median(samples.map((s) => s.calls)) : null,
    triangles: last ? median(samples.map((s) => s.triangles)) : null,
    creatures: last ? median(samples.map((s) => s.creatures)) : null,
    flora: last ? median(samples.map((s) => s.flora)) : null,
  };
}

function readInput() {
  const file = process.argv[2];
  if (file && file !== '-') return readFileSync(file, 'utf8');
  return readFileSync(0, 'utf8');
}

const isDirectRun = process.argv[1] && process.argv[1].endsWith('parse-ecobite-perf-log.mjs');
if (isDirectRun) {
  const report = parseEcobitePerfLog(readInput());
  console.log(JSON.stringify(report, null, 2));
  if (report.idle.n + report.pan.n === 0) process.exitCode = 1;
}
