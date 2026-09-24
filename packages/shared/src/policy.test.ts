import { describe, expect, it } from 'vitest';
import type { ImageDeliveryInput, MatchPreferences } from './policy.js';
import { decideImageDelivery, isNonSexualContext, mutuallyEligible } from './policy.js';

const base: MatchPreferences = {
  intents: ['dates'],
  genders: ['woman'],
  interestedInGenders: [],
  age: 30,
  preferredAgeMin: 18,
  preferredAgeMax: 99,
};

describe('mutuallyEligible', () => {
  it('requires a shared intent', () => {
    expect(
      mutuallyEligible({ ...base, intents: ['friends'] }, { ...base, intents: ['hookups'] }),
    ).toBe(false);
    expect(mutuallyEligible({ ...base, intents: ['friends', 'dates'] }, base)).toBe(true);
  });

  it('applies gender preferences in both directions', () => {
    const a = { ...base, genders: ['man'], interestedInGenders: ['woman'] };
    const b = { ...base, genders: ['woman'], interestedInGenders: ['woman'] };
    expect(mutuallyEligible(a, b)).toBe(false);
    expect(mutuallyEligible(b, a)).toBe(false);
  });

  it('applies age preferences in both directions', () => {
    const older = { ...base, age: 50 };
    const young = { ...base, age: 22, preferredAgeMax: 35 };
    expect(mutuallyEligible(older, young)).toBe(false);
    expect(mutuallyEligible(young, older)).toBe(false);
  });

  it('accepts anyone when no gender preference is set', () => {
    expect(mutuallyEligible(base, { ...base, genders: ['non_binary'] })).toBe(true);
  });
});

describe('isNonSexualContext', () => {
  it('is true when the only shared intents are friends or chat', () => {
    expect(isNonSexualContext(['friends', 'hookups'], ['friends'])).toBe(true);
    expect(isNonSexualContext(['friends', 'hookups'], ['friends', 'hookups'])).toBe(false);
  });
});

describe('decideImageDelivery', () => {
  const consenting: ImageDeliveryInput = {
    recipientPolicy: 'including_intimate',
    conversationIntimateConsent: true,
    senderDeclaredExplicit: false,
    classifierVerdict: 'safe',
    intimateFeatureEnabled: true,
    nonSexualContext: false,
  };

  it('delivers checked non-explicit images under the default policy', () => {
    expect(
      decideImageDelivery({
        ...consenting,
        recipientPolicy: 'non_explicit_only',
        conversationIntimateConsent: false,
      }),
    ).toEqual({
      outcome: 'deliver',
      intimate: false,
    });
  });

  it('rejects every image when the recipient accepts none', () => {
    expect(decideImageDelivery({ ...consenting, recipientPolicy: 'none' }).outcome).toBe('reject');
  });

  it('rejects declared intimate images without consent', () => {
    const d = decideImageDelivery({
      ...consenting,
      recipientPolicy: 'non_explicit_only',
      senderDeclaredExplicit: true,
    });
    expect(d).toEqual({ outcome: 'reject', reason: 'recipient_has_not_consented' });
  });

  it('holds images the sender mislabelled when the classifier finds them explicit', () => {
    const d = decideImageDelivery({
      ...consenting,
      recipientPolicy: 'non_explicit_only',
      classifierVerdict: 'explicit',
    });
    expect(d).toEqual({ outcome: 'hold', reason: 'classified_explicit' });
  });

  it('holds unchecked images unless intimate consent exists', () => {
    expect(
      decideImageDelivery({
        ...consenting,
        recipientPolicy: 'non_explicit_only',
        classifierVerdict: 'unknown',
      }),
    ).toEqual({
      outcome: 'hold',
      reason: 'not_checked',
    });
    expect(
      decideImageDelivery({
        ...consenting,
        conversationIntimateConsent: false,
        classifierVerdict: 'unknown',
      }).outcome,
    ).toBe('hold');
    expect(decideImageDelivery({ ...consenting, classifierVerdict: 'unknown' })).toEqual({
      outcome: 'deliver',
      intimate: true,
    });
  });

  it('requires per-conversation consent as well as the global setting', () => {
    const d = decideImageDelivery({
      ...consenting,
      conversationIntimateConsent: false,
      senderDeclaredExplicit: true,
    });
    expect(d.outcome).toBe('reject');
  });

  it('never delivers intimate images in a friendship or chat only context', () => {
    const d = decideImageDelivery({
      ...consenting,
      nonSexualContext: true,
      classifierVerdict: 'explicit',
    });
    expect(d.outcome).toBe('hold');
  });

  it('never delivers intimate images where the feature is disabled', () => {
    expect(
      decideImageDelivery({
        ...consenting,
        intimateFeatureEnabled: false,
        senderDeclaredExplicit: true,
      }),
    ).toEqual({
      outcome: 'reject',
      reason: 'not_available_here',
    });
    expect(
      decideImageDelivery({
        ...consenting,
        intimateFeatureEnabled: false,
        classifierVerdict: 'unknown',
      }).outcome,
    ).toBe('hold');
  });

  it('delivers intimate images only with full consent', () => {
    expect(decideImageDelivery({ ...consenting, senderDeclaredExplicit: true })).toEqual({
      outcome: 'deliver',
      intimate: true,
    });
  });
});
