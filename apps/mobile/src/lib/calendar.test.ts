import { describe, expect, it } from 'vitest';
import { reminderIcs } from './calendar';

describe('reminder calendar file', () => {
  it('uses only the discreet label, a date and the interval', () => {
    const ics = reminderIcs(
      'Personal reminder',
      '2026-10-01',
      90,
      new Date('2026-09-24T10:00:00Z'),
    );
    expect(ics).toContain('SUMMARY:Personal reminder');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261001');
    expect(ics).toContain('RRULE:FREQ=DAILY;INTERVAL=90');
    expect(ics).not.toMatch(/sti|clinic|health|test/i);
  });

  it('escapes calendar control characters in the label', () => {
    expect(reminderIcs('a,b;c', '2026-10-01', 30)).toContain('SUMMARY:a\\,b\\;c');
  });
});
