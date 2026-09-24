import { z } from 'zod';
import { MAXIMUM_PLAUSIBLE_AGE, parseCalendarDate } from './age.js';
import {
  BUILD_OPTIONS,
  CLIENT_PLATFORMS,
  EYE_OPTIONS,
  HAIR_OPTIONS,
  FIRST_CONTACT_POLICIES,
  GENDER_OPTIONS,
  IMAGE_POLICIES,
  INTENTS,
  ORIENTATION_OPTIONS,
  RELATIONSHIP_STYLES,
  REPORT_CATEGORIES,
  VISIBILITY_LEVELS,
} from './enums.js';
import { GLOBAL_MINIMUM_AGE } from './countries.js';

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

/** NIST SP 800-63B: length matters more than composition rules. */
export const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters')
  .max(128, 'Use no more than 128 characters');

export const isoDateSchema = z
  .string()
  .refine((v) => parseCalendarDate(v) !== null, 'Enter a real date');

export const countryCodeSchema = z
  .string()
  .trim()
  .length(2)
  .transform((v) => v.toUpperCase());

export const platformSchema = z.enum(CLIENT_PLATFORMS);

export const registerRequestSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  dateOfBirth: isoDateSchema,
  country: countryCodeSchema,
  acceptedTerms: z.literal(true, { error: 'You need to accept the terms and community standards' }),
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
  deviceLabel: z.string().trim().max(60).optional(),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/);

export const confirmEmailRequestSchema = z.object({ token: tokenSchema });

export const requestPasswordResetSchema = z.object({ email: emailSchema });

export const resetPasswordRequestSchema = z.object({
  token: tokenSchema,
  password: passwordSchema,
});

export const changePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const nicknameSchema = z
  .string()
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(30, 'Use no more than 30 characters')
  .regex(/^[\p{L}\p{N} ._'-]+$/u, "Use letters, numbers, spaces and . _ ' - only");

const visibility = z.enum(VISIBILITY_LEVELS);

/** A profile value paired with who may see it. */
function field<T extends z.ZodType>(value: T) {
  return z.object({ value, visibility });
}

const shortText = z.string().trim().max(40);
const selfDescribed = z.array(shortText.min(1)).max(3);

export const profileUpdateSchema = z
  .object({
    nickname: nicknameSchema,
    bio: field(z.string().trim().max(1000)),
    pronouns: field(z.string().trim().max(40)),
    genders: field(z.object({ options: z.array(z.enum(GENDER_OPTIONS)).max(5), selfDescribed })),
    orientations: field(
      z.object({ options: z.array(z.enum(ORIENTATION_OPTIONS)).max(5), selfDescribed }),
    ),
    intents: z
      .array(z.enum(INTENTS))
      .min(1, 'Choose at least one thing you are here for')
      .max(INTENTS.length),
    relationshipStyle: field(z.enum(RELATIONSHIP_STYLES).nullable()),
    interests: field(z.array(shortText.min(1)).max(20)),
    heightCm: field(z.number().int().min(50).max(260).nullable()),
    ethnicity: field(z.string().trim().max(80).nullable()),
    lookingFor: field(z.string().trim().max(500)),
    hair: field(z.enum(HAIR_OPTIONS).nullable()),
    eyes: field(z.enum(EYE_OPTIONS).nullable()),
    build: field(z.enum(BUILD_OPTIONS).nullable()),
    weightKg: field(z.number().int().min(30).max(350).nullable()),
  })
  .partial();
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

export const matchPreferencesSchema = z
  .object({
    interestedInGenders: z.array(z.enum(GENDER_OPTIONS)).max(GENDER_OPTIONS.length),
    preferredAgeMin: z.number().int().min(GLOBAL_MINIMUM_AGE).max(MAXIMUM_PLAUSIBLE_AGE),
    preferredAgeMax: z.number().int().min(GLOBAL_MINIMUM_AGE).max(MAXIMUM_PLAUSIBLE_AGE),
  })
  .refine((v) => v.preferredAgeMin <= v.preferredAgeMax, {
    message: 'The lower age must not be above the upper age',
    path: ['preferredAgeMax'],
  });
export type MatchPreferencesUpdate = z.infer<typeof matchPreferencesSchema>;

export const contactPreferencesSchema = z
  .object({
    firstContact: z.enum(FIRST_CONTACT_POLICIES),
    requireFacePhotoForRequests: z.boolean(),
    images: z.enum(IMAGE_POLICIES),
    explicitText: z.boolean(),
    readReceipts: z.boolean(),
    showOnlineStatus: z.boolean(),
    notifications: z.enum(['generic', 'off']),
  })
  .partial();
export type ContactPreferencesUpdate = z.infer<typeof contactPreferencesSchema>;

export const locationUpdateSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('hidden') }),
  z.object({ mode: z.literal('nearby'), geohash: z.string().min(5).max(12) }),
  z.object({ mode: z.literal('travel'), geohash: z.string().min(5).max(12) }),
]);
export type LocationUpdate = z.infer<typeof locationUpdateSchema>;

export const uuidSchema = z.uuid();

export const chatRequestSchema = z.object({
  recipientId: uuidSchema,
  message: z.string().trim().min(1).max(500),
  facePhotoId: uuidSchema.optional(),
});

export const sendMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  clientId: z.string().max(64).optional(),
});

export const reportRequestSchema = z.object({
  subjectId: uuidSchema,
  category: z.enum(REPORT_CATEGORIES),
  details: z.string().trim().max(2000).optional(),
  messageIds: z.array(uuidSchema).max(50).optional(),
});
export type ReportRequest = z.infer<typeof reportRequestSchema>;

export const blockRequestSchema = z.object({ userId: uuidSchema });

/** Error body returned by every failing API call. Messages are safe to show. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

/**
 * What appeals to someone. These raise a person's place in suggestions and
 * never hide anyone. Ethnicity is deliberately not offered.
 */
export const appealPreferencesSchema = z.object({
  interests: z.array(z.string().trim().min(1).max(40)).max(20),
  hair: z.array(z.enum(HAIR_OPTIONS)).max(HAIR_OPTIONS.length),
  eyes: z.array(z.enum(EYE_OPTIONS)).max(EYE_OPTIONS.length),
  builds: z.array(z.enum(BUILD_OPTIONS)).max(BUILD_OPTIONS.length),
});
export type AppealPreferences = z.infer<typeof appealPreferencesSchema>;
export const EMPTY_APPEAL: AppealPreferences = { interests: [], hair: [], eyes: [], builds: [] };
