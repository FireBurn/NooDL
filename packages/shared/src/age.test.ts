import { describe, expect, it } from 'vitest';
import { ageFromIso, parseCalendarDate } from './age.js';

describe('parseCalendarDate', () => {
  it('rejects impossible dates', () => {
    expect(parseCalendarDate('2001-02-29')).toBeNull();
    expect(parseCalendarDate('2000-13-01')).toBeNull();
    expect(parseCalendarDate('2000-1-01')).toBeNull();
    expect(parseCalendarDate('not a date')).toBeNull();
  });

  it('accepts leap days in leap years', () => {
    expect(parseCalendarDate('2004-02-29')).toEqual({ year: 2004, month: 2, day: 29 });
  });
});

describe('ageFromIso', () => {
  it('is 17 the day before the eighteenth birthday and 18 on it', () => {
    expect(ageFromIso('2008-09-25', new Date('2026-09-24T23:59:59Z'))).toBe(17);
    expect(ageFromIso('2008-09-24', new Date('2026-09-24T00:00:00Z'))).toBe(18);
  });

  it('treats 1 March as the birthday for leap-day births in common years', () => {
    expect(ageFromIso('2008-02-29', new Date('2026-02-28T12:00:00Z'))).toBe(17);
    expect(ageFromIso('2008-02-29', new Date('2026-03-01T00:00:00Z'))).toBe(18);
  });

  it('returns null for invalid input', () => {
    expect(ageFromIso('2008-02-30')).toBeNull();
  });
});
