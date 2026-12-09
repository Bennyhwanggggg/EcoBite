import { describe, expect, it } from 'vitest';

import { AWAY_NOTICE_MIN_SEC, isReportableAbsence } from './awayNotice';

describe('the "while you were away" notice', () => {
  it('reports an absence of ten minutes or more and stays silent for a shorter one', () => {
    expect(AWAY_NOTICE_MIN_SEC).toBe(600);

    // Benny's 177 seconds on the title screen, and the old one-minute line.
    expect(isReportableAbsence(177)).toBe(false);
    expect(isReportableAbsence(60)).toBe(false);
    expect(isReportableAbsence(599.9)).toBe(false);

    expect(isReportableAbsence(600)).toBe(true);
    expect(isReportableAbsence(8 * 3600)).toBe(true);
    expect(isReportableAbsence(2.26 * 86_400)).toBe(true);
  });

  it('stays silent when there is no usable gap', () => {
    for (const gap of [0, -30, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]) {
      expect(isReportableAbsence(gap), String(gap)).toBe(false);
    }
  });
});
