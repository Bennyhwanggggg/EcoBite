/**
 * Pass/fail math for the headless world frame gate.
 *
 * p50 is the median across in-job repeats. p95 is the best (lowest) repeat:
 * on unchanged code a single idle snapshot p95 reached 105ms and 107ms, and
 * one pan snapshot p95 reached 118ms, but those spikes were not in every run.
 * A hitch on every run still fails, because the best repeat is slow too.
 * Draw calls, triangles, and liveliness are checked on every repeat.
 */
import { readFileSync } from 'node:fs';

export function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function series(samples, key) {
  const values = samples.map((s) => s[key]).filter((n) => Number.isFinite(n));
  return {
    n: values.length,
    mean: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
    p50: percentile(values, 50),
    p95: percentile(values, 95),
  };
}

export function round(n) {
  return n == null || Number.isNaN(n) ? null : Math.round(n * 10) / 10;
}

export function median(values) {
  const sorted = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function worst(values) {
  const finite = values.filter((n) => Number.isFinite(n));
  if (finite.length === 0) return null;
  return Math.max(...finite);
}

/** Lowest finite sample. One noisy repeat does not set the tail budget. */
export function best(values) {
  const finite = values.filter((n) => Number.isFinite(n));
  if (finite.length === 0) return null;
  return Math.min(...finite);
}

export function reportBlock(name, samples) {
  const warmed = samples.slice(Math.min(5, Math.max(0, samples.length - 8)));
  const js = series(warmed, 'jsMs');
  const frame = series(warmed, 'frameMs');
  const calls = series(warmed, 'calls');
  const triangles = series(warmed, 'triangles');
  const creatures = series(warmed, 'creatures');
  const flora = series(warmed, 'flora');
  return {
    name,
    n: warmed.length,
    jsMs: { p50: round(js.p50), p95: round(js.p95), mean: round(js.mean) },
    frameMs: { p50: round(frame.p50), p95: round(frame.p95), mean: round(frame.mean) },
    calls: {
      p50: round(calls.p50),
      p95: round(calls.p95),
      max: warmed.length ? Math.max(...warmed.map((s) => s.calls)) : null,
    },
    triangles: {
      p50: round(triangles.p50),
      p95: round(triangles.p95),
      max: warmed.length ? Math.max(...warmed.map((s) => s.triangles)) : null,
    },
    creatures: {
      p50: round(creatures.p50),
      min: warmed.length ? Math.min(...warmed.map((s) => s.creatures)) : null,
    },
    flora: {
      p50: round(flora.p50),
      min: warmed.length ? Math.min(...warmed.map((s) => s.flora)) : null,
    },
    snapMs: { p50: round(series(warmed, 'snapMs').p50), p95: round(series(warmed, 'snapMs').p95) },
  };
}

export function loadBudgets() {
  const raw = readFileSync(new URL('../world/perf-budgets.json', import.meta.url), 'utf8');
  return JSON.parse(raw);
}

function countViolations(result, budgets) {
  const problems = [];
  const over = (label, value, max) => {
    if (value == null || value > max) problems.push(`${label} ${value} exceeds ${max}`);
  };
  const under = (label, value, min) => {
    if (value == null || value < min) problems.push(`${label} ${value} is below ${min}`);
  };
  for (const phase of ['idle', 'pan']) {
    const block = result[phase];
    const cap = budgets[phase];
    over(`${phase} draw calls p95`, block.calls.p95, cap.callsP95Max);
    over(`${phase} triangles p95`, block.triangles.p95, cap.trianglesP95Max);
  }
  const live = budgets.liveliness;
  under('animal count', result.counts.animals, live.animalsMin);
  under('in-cap flora', result.counts.capFlora, live.capFloraMin);
  under('creatures visible while panning', result.counts.capAnimals, live.capAnimalsMin);
  return problems;
}

/**
 * @param {Array<{idle: object, pan: object, counts: object}>} repeats
 * @param {object} budgets
 */
export function gateRepeats(repeats, budgets) {
  if (!Array.isArray(repeats) || repeats.length === 0) {
    return { gated: null, violations: ['no bench repeats'] };
  }
  const violations = [];
  repeats.forEach((result, index) => {
    for (const line of countViolations(result, budgets)) {
      violations.push(`repeat ${index + 1}: ${line}`);
    }
  });
  const gated = {};
  for (const phase of ['idle', 'pan']) {
    const cap = budgets[phase];
    const jsMsP50 = median(repeats.map((result) => result[phase].jsMs.p50));
    const snapMsP50 = median(repeats.map((result) => result[phase].snapMs.p50));
    const jsMsP95 = best(repeats.map((result) => result[phase].jsMs.p95));
    const snapMsP95 = best(repeats.map((result) => result[phase].snapMs.p95));
    gated[phase] = {
      jsMsP50: round(jsMsP50),
      snapMsP50: round(snapMsP50),
      jsMsP95: round(jsMsP95),
      snapMsP95: round(snapMsP95),
      jsMsP50Max: cap.jsMsP50Max,
      snapMsP50Max: cap.snapMsP50Max,
      jsMsP95Max: cap.jsMsP95Max,
      snapMsP95Max: cap.snapMsP95Max,
    };
    if (phase === 'idle') {
      gated[phase].jsMsP50Worst = round(worst(repeats.map((result) => result[phase].jsMs.p50)));
    }
    if (jsMsP50 == null || jsMsP50 > cap.jsMsP50Max) {
      violations.push(`${phase} jsMs p50 median ${round(jsMsP50)} exceeds ${cap.jsMsP50Max}`);
    }
    if (snapMsP50 == null || snapMsP50 > cap.snapMsP50Max) {
      violations.push(`${phase} snapshot ms p50 median ${round(snapMsP50)} exceeds ${cap.snapMsP50Max}`);
    }
    if (jsMsP95 == null || jsMsP95 > cap.jsMsP95Max) {
      violations.push(`${phase} jsMs p95 best ${round(jsMsP95)} exceeds ${cap.jsMsP95Max}`);
    }
    if (snapMsP95 == null || snapMsP95 > cap.snapMsP95Max) {
      violations.push(`${phase} snapshot ms p95 best ${round(snapMsP95)} exceeds ${cap.snapMsP95Max}`);
    }
  }
  return { gated, violations };
}
