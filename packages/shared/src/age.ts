/**
 * Date of birth handling. Dates of birth are ISO calendar dates (YYYY-MM-DD)
 * without a time zone. Age is computed against the calendar date in UTC so
 * that client and server agree; a person born on 29 February becomes a year
 * older on 1 March in non-leap years.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

export function parseCalendarDate(value: string): CalendarDate | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function ageOn(dateOfBirth: CalendarDate, on: Date): number {
  const year = on.getUTCFullYear();
  const month = on.getUTCMonth() + 1;
  const day = on.getUTCDate();
  let age = year - dateOfBirth.year;
  const birthdayPassed =
    month > dateOfBirth.month || (month === dateOfBirth.month && day >= dateOfBirth.day);
  if (!birthdayPassed) age -= 1;
  return age;
}

/** Age from an ISO date string, or null when the string is not a real date. */
export function ageFromIso(dateOfBirth: string, on: Date = new Date()): number | null {
  const parsed = parseCalendarDate(dateOfBirth);
  return parsed ? ageOn(parsed, on) : null;
}

/** Upper bound for plausible ages; anything above is treated as a data-entry error. */
export const MAXIMUM_PLAUSIBLE_AGE = 120;
