/**
 * Enumerations used across the API and clients. Labels are British English and
 * written for display; keys are stable identifiers stored in the database.
 */

export const INTENTS = ['friends', 'chat', 'dates', 'relationship', 'hookups'] as const;
export type Intent = (typeof INTENTS)[number];

export const INTENT_LABELS: Record<Intent, string> = {
  friends: 'Friends',
  chat: 'Chat',
  dates: 'Dates',
  relationship: 'Relationship',
  hookups: 'Hookups',
};

/** Intents for which sexual approaches are never acceptable unless both people also chose a romantic or sexual intent. */
export const NON_SEXUAL_INTENTS: readonly Intent[] = ['friends', 'chat'];
export const SEXUAL_INTENTS: readonly Intent[] = ['hookups'];

/**
 * Gender identities offered as suggestions. People may choose several and may
 * also self-describe. None is assumed, and none is mandatory.
 */
export const GENDER_OPTIONS = [
  'woman',
  'man',
  'non_binary',
  'trans_woman',
  'trans_man',
  'genderqueer',
  'genderfluid',
  'agender',
  'two_spirit',
  'intersex',
  'questioning',
] as const;
export type GenderOption = (typeof GENDER_OPTIONS)[number];

export const GENDER_LABELS: Record<GenderOption, string> = {
  woman: 'Woman',
  man: 'Man',
  non_binary: 'Non-binary',
  trans_woman: 'Trans woman',
  trans_man: 'Trans man',
  genderqueer: 'Genderqueer',
  genderfluid: 'Genderfluid',
  agender: 'Agender',
  two_spirit: 'Two-Spirit',
  intersex: 'Intersex',
  questioning: 'Questioning',
};

export const ORIENTATION_OPTIONS = [
  'straight',
  'gay',
  'lesbian',
  'bisexual',
  'pansexual',
  'queer',
  'asexual',
  'demisexual',
  'questioning',
] as const;
export type OrientationOption = (typeof ORIENTATION_OPTIONS)[number];

export const ORIENTATION_LABELS: Record<OrientationOption, string> = {
  straight: 'Straight',
  gay: 'Gay',
  lesbian: 'Lesbian',
  bisexual: 'Bisexual',
  pansexual: 'Pansexual',
  queer: 'Queer',
  asexual: 'Asexual',
  demisexual: 'Demisexual',
  questioning: 'Questioning',
};

export const RELATIONSHIP_STYLES = [
  'monogamous',
  'non_monogamous',
  'open',
  'polyamorous',
  'unsure',
] as const;
export type RelationshipStyle = (typeof RELATIONSHIP_STYLES)[number];

/** Who may see a profile field. Ordered from most to least visible. */
export const VISIBILITY_LEVELS = ['public', 'matches', 'chosen', 'private'] as const;
export type Visibility = (typeof VISIBILITY_LEVELS)[number];

export const VISIBILITY_LABELS: Record<Visibility, string> = {
  public: 'Everyone who can see my profile',
  matches: 'Only my matches',
  chosen: 'Only people I choose',
  private: 'Only me',
};

export const ACCOUNT_STATUSES = [
  'pending_email',
  'pending_verification',
  'active',
  'suspended',
  'banned',
  'deleted',
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const VERIFICATION_CHECKS = ['age', 'liveness', 'identity', 'photo'] as const;
export type VerificationCheck = (typeof VERIFICATION_CHECKS)[number];

/** Checks required before an account may be activated. */
export const ACTIVATION_CHECKS: readonly VerificationCheck[] = ['age', 'liveness'];

export const VERIFICATION_STATES = [
  'not_started',
  'submitted',
  'in_review',
  'passed',
  'failed',
  'expired',
  'withdrawn',
] as const;
export type VerificationState = (typeof VERIFICATION_STATES)[number];

/** Badge wording must say exactly what was checked, never that a person is safe. */
export const BADGE_LABELS: Record<VerificationCheck, string> = {
  age: 'Age checked',
  liveness: 'Live person checked',
  identity: 'Identity document checked',
  photo: 'Profile photos confirmed',
};

export const BADGE_DESCRIPTIONS: Record<VerificationCheck, string> = {
  age: 'NooDL reviewed evidence that this person is 18 or over.',
  liveness:
    'NooDL confirmed a live person completed a face check. This does not confirm their name.',
  identity: 'NooDL examined an identity document. The name on it is not shown.',
  photo: 'NooDL compared the profile photos with the live face check.',
};

export const REPORT_CATEGORIES = [
  'harassment',
  'hate',
  'unwanted_sexual_content',
  'sexual_approach_in_friendship',
  'non_consensual_intimate_image',
  'threat_or_violence',
  'coercion_or_exploitation',
  'underage',
  'impersonation',
  'fake_profile',
  'scam_or_spam',
  'selling_sex_or_trafficking',
  'other',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  harassment: 'Harassment or bullying',
  hate: 'Racism, transphobia, homophobia, ableism or other hate',
  unwanted_sexual_content: 'Unwanted sexual messages or images',
  sexual_approach_in_friendship: 'Sexual approach when I only wanted friendship or chat',
  non_consensual_intimate_image: 'Intimate image shared without consent',
  threat_or_violence: 'Threats or violence',
  coercion_or_exploitation: 'Pressure, coercion or exploitation',
  underage: 'May be under 18',
  impersonation: 'Pretending to be someone else',
  fake_profile: 'Fake profile or misleading photos',
  scam_or_spam: 'Scam or spam',
  selling_sex_or_trafficking: 'Selling sex or trafficking',
  other: 'Something else',
};

/** Categories that go to the front of the moderation queue. */
export const URGENT_REPORT_CATEGORIES: readonly ReportCategory[] = [
  'non_consensual_intimate_image',
  'threat_or_violence',
  'coercion_or_exploitation',
  'underage',
  'selling_sex_or_trafficking',
];

export const SANCTIONS = [
  'warning',
  'content_removal',
  'feature_restriction',
  'temporary_suspension',
  'permanent_ban',
] as const;
export type Sanction = (typeof SANCTIONS)[number];

export const STAFF_ROLES = [
  'moderator',
  'senior_moderator',
  'verification_reviewer',
  'administrator',
  'auditor',
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ENCOUNTER_STAGES = ['chatted', 'met', 'hooked_up'] as const;
export type EncounterStage = (typeof ENCOUNTER_STAGES)[number];

/** Who may start a new conversation with someone. */
export const FIRST_CONTACT_POLICIES = ['matches_only', 'verified_only', 'anyone_eligible'] as const;
export type FirstContactPolicy = (typeof FIRST_CONTACT_POLICIES)[number];

/** Which images a person is willing to receive. See decision D7. */
export const IMAGE_POLICIES = ['none', 'non_explicit_only', 'including_intimate'] as const;
export type ImagePolicy = (typeof IMAGE_POLICIES)[number];

export const CLIENT_PLATFORMS = ['ios', 'android', 'web'] as const;
export type ClientPlatform = (typeof CLIENT_PLATFORMS)[number];

/** Appearance options. Every list allows "prefer not to say" by leaving the field unset. */
export const HAIR_OPTIONS = [
  'black',
  'brown',
  'blonde',
  'red',
  'grey',
  'white',
  'dyed',
  'bald_or_shaved',
  'other',
] as const;
export type HairOption = (typeof HAIR_OPTIONS)[number];
export const HAIR_LABELS: Record<HairOption, string> = {
  black: 'Black',
  brown: 'Brown',
  blonde: 'Blonde',
  red: 'Red',
  grey: 'Grey',
  white: 'White',
  dyed: 'Dyed',
  bald_or_shaved: 'Bald or shaved',
  other: 'Other',
};

export const EYE_OPTIONS = ['brown', 'blue', 'green', 'hazel', 'grey', 'other'] as const;
export type EyeOption = (typeof EYE_OPTIONS)[number];
export const EYE_LABELS: Record<EyeOption, string> = {
  brown: 'Brown',
  blue: 'Blue',
  green: 'Green',
  hazel: 'Hazel',
  grey: 'Grey',
  other: 'Other',
};

export const BUILD_OPTIONS = [
  'slim',
  'average',
  'athletic',
  'muscular',
  'curvy',
  'stocky',
  'large',
  'other',
] as const;
export type BuildOption = (typeof BUILD_OPTIONS)[number];
export const BUILD_LABELS: Record<BuildOption, string> = {
  slim: 'Slim',
  average: 'Average',
  athletic: 'Athletic',
  muscular: 'Muscular',
  curvy: 'Curvy',
  stocky: 'Stocky',
  large: 'Large',
  other: 'Other',
};

/**
 * Vouches: positive, fixed-wording statements from someone met through a
 * friendship or chat connection. Never about dates, hookups, looks or sex.
 */
export const VOUCH_KINDS = ['good_company', 'reliable', 'kind', 'shared_interest'] as const;
export type VouchKind = (typeof VOUCH_KINDS)[number];
export const VOUCH_LABELS: Record<VouchKind, string> = {
  good_company: 'Good company',
  reliable: 'Reliable',
  kind: 'Kind and respectful',
  shared_interest: 'Great to share an interest with',
};
/** A vouch is shown publicly only as a count, and only once this many different people have given it. */
export const VOUCH_DISPLAY_THRESHOLD = 3;
