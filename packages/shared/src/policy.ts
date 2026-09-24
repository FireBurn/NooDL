import type { ImagePolicy, Intent } from './enums.js';
import { NON_SEXUAL_INTENTS } from './enums.js';

/**
 * Pure policy rules. The server calls these as the authority; clients may call
 * them only to explain why something is unavailable.
 */

export interface MatchPreferences {
  intents: readonly Intent[];
  /** Gender identities the person describes themselves with. */
  genders: readonly string[];
  /** Genders the person wants to meet. Empty means no restriction. */
  interestedInGenders: readonly string[];
  age: number;
  preferredAgeMin: number;
  preferredAgeMax: number;
}

export function sharedIntents(a: readonly Intent[], b: readonly Intent[]): Intent[] {
  return a.filter((intent) => b.includes(intent));
}

function acceptsGender(seeker: MatchPreferences, other: MatchPreferences): boolean {
  if (seeker.interestedInGenders.length === 0) return true;
  return other.genders.some((g) => seeker.interestedInGenders.includes(g));
}

function acceptsAge(seeker: MatchPreferences, other: MatchPreferences): boolean {
  return other.age >= seeker.preferredAgeMin && other.age <= seeker.preferredAgeMax;
}

/**
 * Hard eligibility gate: at least one shared intent, and each person's gender
 * and age preferences accept the other. Friendship and chat intents ignore
 * gender preferences only if the person has chosen to apply them to romantic
 * intents alone; that option is not yet offered, so preferences always apply.
 */
export function mutuallyEligible(a: MatchPreferences, b: MatchPreferences): boolean {
  if (sharedIntents(a.intents, b.intents).length === 0) return false;
  return acceptsGender(a, b) && acceptsGender(b, a) && acceptsAge(a, b) && acceptsAge(b, a);
}

/**
 * True when the relationship between two people is friendship or chat only,
 * so sexual approaches are unwelcome and reportable.
 */
export function isNonSexualContext(a: readonly Intent[], b: readonly Intent[]): boolean {
  const shared = sharedIntents(a, b);
  return shared.length > 0 && shared.every((intent) => NON_SEXUAL_INTENTS.includes(intent));
}

export type ClassifierVerdict = 'safe' | 'explicit' | 'unknown';

export interface ImageDeliveryInput {
  recipientPolicy: ImagePolicy;
  /** Recipient opted in to intimate images in this conversation specifically. */
  conversationIntimateConsent: boolean;
  senderDeclaredExplicit: boolean;
  classifierVerdict: ClassifierVerdict;
  /** Intimate media is enabled for the recipient's country (decision D8). */
  intimateFeatureEnabled: boolean;
  /** The two people are in a friendship or chat only context. */
  nonSexualContext: boolean;
}

/**
 * - `deliver`: recipient may fetch the image.
 * - `reject`: refused at send time; the sender is told it was not sent.
 * - `hold`: accepted from the sender but never delivered; the recipient sees
 *   only a notice that an image was withheld (decision D7).
 */
export type ImageDeliveryDecision =
  | { outcome: 'deliver'; intimate: boolean }
  | {
      outcome: 'reject';
      reason: 'recipient_accepts_no_images' | 'recipient_has_not_consented' | 'not_available_here';
    }
  | { outcome: 'hold'; reason: 'classified_explicit' | 'not_checked' };

export function decideImageDelivery(input: ImageDeliveryInput): ImageDeliveryDecision {
  if (input.recipientPolicy === 'none') {
    return { outcome: 'reject', reason: 'recipient_accepts_no_images' };
  }
  const intimate = input.senderDeclaredExplicit || input.classifierVerdict === 'explicit';
  const consented =
    input.recipientPolicy === 'including_intimate' &&
    input.conversationIntimateConsent &&
    !input.nonSexualContext &&
    input.intimateFeatureEnabled;
  if (intimate) {
    if (!input.intimateFeatureEnabled) {
      return input.senderDeclaredExplicit
        ? { outcome: 'reject', reason: 'not_available_here' }
        : { outcome: 'hold', reason: 'classified_explicit' };
    }
    if (!consented) {
      return input.senderDeclaredExplicit
        ? { outcome: 'reject', reason: 'recipient_has_not_consented' }
        : { outcome: 'hold', reason: 'classified_explicit' };
    }
    return { outcome: 'deliver', intimate: true };
  }
  // An unchecked image might be intimate, so it reaches only someone who has
  // consented to intimate images in this conversation.
  if (input.classifierVerdict === 'unknown') {
    return consented
      ? { outcome: 'deliver', intimate: true }
      : { outcome: 'hold', reason: 'not_checked' };
  }
  return { outcome: 'deliver', intimate: false };
}
