import type { Deps } from '../deps.js';
import { eraseClosedAccounts } from '../modules/account/lifecycle.js';
import { deleteExpiredEvidence } from '../modules/verification/service.js';
import { deleteExpiredRateLimits } from '../plugins/rateLimitStore.js';
import { deliverDueNudges } from '../modules/health/nudges.js';
import { sendDueReminders } from './reminders.js';
import {
  deleteClosedConversationContent,
  deleteExpiredReportEvidence,
  deleteExpiredSessions,
  deleteUnusedMedia,
} from './retention.js';

export interface JobResult {
  name: string;
  processed: number;
}

/** Periodic housekeeping. Each job is idempotent, so a crashed run can simply be repeated. */
export const PERIODIC_JOBS: { name: string; run: (deps: Deps) => Promise<number> }[] = [
  { name: 'delete_expired_verification_evidence', run: deleteExpiredEvidence },
  { name: 'erase_closed_accounts', run: eraseClosedAccounts },
  { name: 'delete_expired_report_evidence', run: deleteExpiredReportEvidence },
  { name: 'delete_expired_sessions', run: deleteExpiredSessions },
  { name: 'send_due_reminders', run: sendDueReminders },
  { name: 'deliver_due_health_nudges', run: deliverDueNudges },
  { name: 'delete_expired_rate_limits', run: (deps) => deleteExpiredRateLimits(deps.db) },
  { name: 'delete_closed_conversation_content', run: deleteClosedConversationContent },
  { name: 'delete_unused_media', run: deleteUnusedMedia },
];

export async function runPeriodicJobs(deps: Deps): Promise<JobResult[]> {
  const results: JobResult[] = [];
  for (const job of PERIODIC_JOBS) {
    results.push({ name: job.name, processed: await job.run(deps) });
  }
  return results;
}
