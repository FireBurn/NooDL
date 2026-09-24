import type { OwnProfile } from '@noodl/api-client';
import type { GENDER_OPTIONS, Intent, ORIENTATION_OPTIONS, Visibility } from '@noodl/shared';

export interface ProfileDraft {
  nickname: string;
  intents: Intent[];
  bio: string;
  bioVisibility: Visibility;
  pronouns: string;
  pronounsVisibility: Visibility;
  genders: string[];
  gendersSelf: string;
  gendersVisibility: Visibility;
  orientations: string[];
  orientationsSelf: string;
  orientationsVisibility: Visibility;
  interests: string;
  interestsVisibility: Visibility;
  lookingFor: string;
  lookingForVisibility: Visibility;
  ethnicity: string;
  ethnicityVisibility: Visibility;
  interestedInGenders: string[];
  ageMin: string;
  ageMax: string;
}

export function draftFrom(
  profile: OwnProfile | null,
  prefs?: { interestedInGenders: string[]; preferredAgeMin: number; preferredAgeMax: number },
): ProfileDraft {
  const f = profile?.fields ?? {};
  return {
    nickname: profile?.nickname ?? '',
    intents: profile?.intents ?? [],
    bio: f.bio?.value ?? '',
    bioVisibility: f.bio?.visibility ?? 'public',
    pronouns: f.pronouns?.value ?? '',
    pronounsVisibility: f.pronouns?.visibility ?? 'public',
    genders: f.genders?.value.options ?? [],
    gendersSelf: f.genders?.value.selfDescribed.join(', ') ?? '',
    gendersVisibility: f.genders?.visibility ?? 'public',
    orientations: f.orientations?.value.options ?? [],
    orientationsSelf: f.orientations?.value.selfDescribed.join(', ') ?? '',
    orientationsVisibility: f.orientations?.visibility ?? 'matches',
    interests: f.interests?.value.join(', ') ?? '',
    interestsVisibility: f.interests?.visibility ?? 'public',
    lookingFor: f.lookingFor?.value ?? '',
    lookingForVisibility: f.lookingFor?.visibility ?? 'public',
    ethnicity: f.ethnicity?.value ?? '',
    ethnicityVisibility: f.ethnicity?.visibility ?? 'private',
    interestedInGenders: prefs?.interestedInGenders ?? [],
    ageMin: String(prefs?.preferredAgeMin ?? 18),
    ageMax: String(prefs?.preferredAgeMax ?? 99),
  };
}

const list = (text: string) =>
  text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function toRequests(d: ProfileDraft) {
  return {
    profile: {
      nickname: d.nickname,
      intents: d.intents,
      bio: { value: d.bio, visibility: d.bioVisibility },
      pronouns: { value: d.pronouns, visibility: d.pronounsVisibility },
      genders: {
        value: {
          options: d.genders as (typeof GENDER_OPTIONS)[number][],
          selfDescribed: list(d.gendersSelf).slice(0, 3),
        },
        visibility: d.gendersVisibility,
      },
      orientations: {
        value: {
          options: d.orientations as (typeof ORIENTATION_OPTIONS)[number][],
          selfDescribed: list(d.orientationsSelf).slice(0, 3),
        },
        visibility: d.orientationsVisibility,
      },
      interests: { value: list(d.interests).slice(0, 20), visibility: d.interestsVisibility },
      lookingFor: { value: d.lookingFor, visibility: d.lookingForVisibility },
      ethnicity: { value: d.ethnicity || null, visibility: d.ethnicityVisibility },
    },
    preferences: {
      interestedInGenders: d.interestedInGenders as (typeof GENDER_OPTIONS)[number][],
      preferredAgeMin: Number(d.ageMin) || 18,
      preferredAgeMax: Number(d.ageMax) || 99,
    },
  };
}
