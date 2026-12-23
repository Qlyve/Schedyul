import { describe, it, expect } from 'vitest';
import {
  ALL_DAYS_MASK,
  DAY_BIT,
  DAYS_OF_WEEK,
  DEFAULT_RULE_SET,
} from '../src/types/index.ts';
import { MOCK_PAGE_1, MOCK_PAGE_2 } from './fixtures/mockPaginatedPages.ts';

describe('Phase 0 contracts & fixtures', () => {
  it('defines distinct Mon-Sat bitmask flags', () => {
    let combined = 0;
    for (const day of DAYS_OF_WEEK) {
      expect(DAY_BIT[day]).toBeGreaterThan(0);
      expect(combined & DAY_BIT[day]).toBe(0);
      combined |= DAY_BIT[day];
    }
    expect(combined).toBe(ALL_DAYS_MASK);
  });

  it('defaults lab cap mode to academicLabsOnly and non-blocking consent', () => {
    expect(DEFAULT_RULE_SET.academicLabsOnly).toBe(true);
    expect(DEFAULT_RULE_SET.excludeConsentRequired).toBe(false);
    expect(DEFAULT_RULE_SET.maxLabsPerDay).toBeNull();
  });

  it('provides anonymized multi-page mock fixtures covering linked, standalone, PE activity, consent, and TBA cases', () => {
    const allRecords = [...MOCK_PAGE_1.classes.data, ...MOCK_PAGE_2.classes.data];
    expect(allRecords.length).toBeGreaterThanOrEqual(12);
    expect(allRecords.some((r) => r.parent !== null && r.type === 'LAB')).toBe(true);
    expect(allRecords.some((r) => r.parent === null && r.type === 'LEC')).toBe(true);
    expect(
      allRecords.some(
        (r) =>
          r.parent === null &&
          r.type === 'LAB' &&
          r.course.is_academic === false &&
          Boolean(r.activity),
      ),
    ).toBe(true);
    expect(allRecords.some((r) => r.consent === 'Y')).toBe(true);
    expect(allRecords.some((r) => (r.class_dates?.length ?? 0) === 0)).toBe(true);
  });
});
