import type { VerificationCheck } from '@noodl/shared';

/**
 * Advice from an automated verification tool. It is shown to the human
 * reviewer and never decides a check on its own (decision D5). A tool may be
 * connected only after its accuracy, including across skin tones, ages,
 * genders and disabilities, has been measured and approved.
 */
export type AssessorAdvice =
  | { outcome: 'none'; tool: string }
  | { outcome: 'looks_consistent' | 'possible_problem'; tool: string; reason: string };

export interface VerificationAssessor {
  assess(check: VerificationCheck, images: Buffer[]): Promise<AssessorAdvice>;
}

/** The current configuration: no automated tool, so every check relies entirely on the reviewer. */
export class NoAssessor implements VerificationAssessor {
  async assess(): Promise<AssessorAdvice> {
    return { outcome: 'none', tool: 'none' };
  }
}
