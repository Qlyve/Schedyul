import { describe, expect, it } from 'vitest';
import { loadSampleCatalog } from '../../src/adapters/index.ts';
import { createLocalSolverEngine } from '../../src/solver/index.ts';
import { DEFAULT_RULE_SET } from '../../src/types/index.ts';
import {
  buildEnrollmentCodeList,
  buildScheduleIcs,
} from '../../src/utils/index.ts';

describe('Schedule export utilities', () => {
  it('generates valid RFC 5545 .ics calendar content with recurring weekly events', async () => {
    const { catalog } = loadSampleCatalog();
    const solver = createLocalSolverEngine();
    const courses = ['CS 101', 'PHYS 10', 'LANG 10', 'PE 12'].map(
      (code) => catalog.courses[code],
    );

    const output = await solver.solve({
      courses,
      rules: {
        ...DEFAULT_RULE_SET,
        lockedBundles: { 'LANG 10': '100302' },
      },
      maxResults: 1,
    });

    expect(output.schedules.length).toBe(1);
    const ics = buildScheduleIcs(output.schedules[0], catalog.courses, {
      calendarName: 'Schedyul - Plan A',
      termStartDate: '2026-08-17',
      weeks: 16,
    });

    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('X-WR-CALNAME:Schedyul - Plan A\r\n');
    expect(ics).toContain('BEGIN:VEVENT\r\n');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=');
    expect(ics).toContain('DTSTART:202608');
    expect(ics).toContain('Consent of Instructor');
    expect(ics).toContain('END:VCALENDAR\r\n');
  });

  it('builds a clean enrollment section-code list separating academic & non-academic units', async () => {
    const { catalog } = loadSampleCatalog();
    const solver = createLocalSolverEngine();
    const courses = ['CS 101', 'LANG 10', 'PE 12'].map((code) => catalog.courses[code]);
    const output = await solver.solve({
      courses,
      rules: DEFAULT_RULE_SET,
      maxResults: 1,
    });

    const sheet = buildEnrollmentCodeList(output.schedules[0], catalog.courses, 'Plan A');
    expect(sheet).toContain('Schedyul Enrollment Sheet — Plan A');
    expect(sheet).toContain('6 Academic + 2 Non-Academic');
    expect(sheet).toContain('CS 101');
    expect(sheet).toContain('PE 12');
  });
});
