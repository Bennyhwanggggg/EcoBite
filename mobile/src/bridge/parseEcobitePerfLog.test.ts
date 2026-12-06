import { describe, expect, it } from 'vitest';

import { parseEcobitePerfLog } from '../../scripts/parse-ecobite-perf-log.mjs';

const line = (
  frameMs: number,
  pan: 0 | 1,
  calls = 310,
  triangles = 800000,
  creatures = 234,
) =>
  `12-06 18:00:00.000  1234  5678 I ReactNativeJS: EcoBitePerf frame frameMs=${frameMs.toFixed(2)} jsMs=4.00 renderMs=8.00 pan=${pan} calls=${calls} triangles=${triangles} creatures=${creatures} flora=2050`;

describe('parseEcobitePerfLog', () => {
  it('splits idle and pan frames and ignores the rolling summary', () => {
    const text = [
      line(30, 0),
      line(40, 0),
      line(10, 1),
      line(20, 1),
      'EcoBitePerf {"n":180,"frame":{"p50":99}}',
      line(50, 0, 320, 900000, 240),
    ].join('\n');

    const report = parseEcobitePerfLog(text);
    expect(report.idle.n).toBe(3);
    expect(report.idle.frameMs).toEqual({ p50: 40, p95: 50 });
    expect(report.pan.n).toBe(2);
    expect(report.pan.frameMs).toEqual({ p50: 10, p95: 20 });
    expect(report.idle.creatures).toBe(234);
    expect(report.idle.triangles).toBe(800000);
    expect(report.pan.calls).toBe(310);
  });
});
