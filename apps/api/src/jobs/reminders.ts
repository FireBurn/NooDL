import { and, eq, lte } from 'drizzle-orm';
import { healthReminders } from '../db/schema.js';
import type { Deps } from '../deps.js';
import { isoDate } from '../lib/time.js';

/** Sends due reminders with the person's own discreet label and schedules the next one. */
export async function sendDueReminders(deps: Deps): Promise<number> {
  const now = deps.clock();
  const today = isoDate(now);
  const due = await deps.db
    .select()
    .from(healthReminders)
    .where(and(eq(healthReminders.enabled, true), lte(healthReminders.nextDueOn, today)));
  for (const r of due) {
    await deps.notifier.notify(r.userId, 'reminder', r.label);
    const next = new Date(`${today}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + r.intervalDays);
    await deps.db
      .update(healthReminders)
      .set({ nextDueOn: isoDate(next) })
      .where(eq(healthReminders.userId, r.userId));
  }
  return due.length;
}
