/**
 * Builds a calendar file for a reminder. The title is the person's own
 * (discreet by default) label; nothing about health is written into it.
 * The file is shared or downloaded only when the person asks; NooDL never
 * reads or writes the device calendar itself.
 */
export function reminderIcs(
  label: string,
  date: string,
  intervalDays: number,
  now: Date = new Date(),
): string {
  const day = date.replaceAll('-', '');
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const escape = (text: string) => text.replace(/([,;\\])/g, '\\$1');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NooDL//Reminder//EN',
    'BEGIN:VEVENT',
    `UID:${day}-${Math.random().toString(36).slice(2)}@noodl`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${day}`,
    `RRULE:FREQ=DAILY;INTERVAL=${intervalDays}`,
    `SUMMARY:${escape(label)}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
