import { describe, expect, it } from 'vitest';
import { draftFrom, toRequests } from './profileDraft';

describe('profile drafts', () => {
  it('defaults sensitive fields to conservative visibility', () => {
    const d = draftFrom(null);
    expect(d.ethnicityVisibility).toBe('private');
    expect(d.orientationsVisibility).toBe('matches');
    expect(d.ageMin).toBe('18');
  });

  it('round-trips a saved profile', () => {
    const d = draftFrom(
      {
        nickname: 'Robin',
        intents: ['friends'],
        fields: {
          interests: { value: ['hiking', 'gaming'], visibility: 'public' },
          genders: {
            value: { options: ['non_binary'], selfDescribed: ['enby'] },
            visibility: 'matches',
          },
        },
        discoverable: true,
        updatedAt: '2026-09-24T00:00:00Z',
      },
      { interestedInGenders: [], preferredAgeMin: 25, preferredAgeMax: 40 },
    );
    const { profile, preferences } = toRequests(d);
    expect(profile.interests).toEqual({ value: ['hiking', 'gaming'], visibility: 'public' });
    expect(profile.genders.value.selfDescribed).toEqual(['enby']);
    expect(preferences).toEqual({
      interestedInGenders: [],
      preferredAgeMin: 25,
      preferredAgeMax: 40,
    });
  });

  it('splits and limits comma-separated lists, and sends an empty ethnicity as null', () => {
    const d = {
      ...draftFrom(null),
      nickname: 'X',
      intents: ['chat' as const],
      interests: ' a, ,b ,c',
      gendersSelf: '1,2,3,4',
    };
    const { profile } = toRequests(d);
    expect(profile.interests.value).toEqual(['a', 'b', 'c']);
    expect(profile.genders.value.selfDescribed).toEqual(['1', '2', '3']);
    expect(profile.ethnicity.value).toBeNull();
  });
});
