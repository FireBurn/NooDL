import type { ClientPlatform } from './enums.js';

/**
 * Country availability and feature matrix (decision D8).
 *
 * `status` values:
 * - `unavailable`: sign-up refused. The default for every country not listed.
 * - `development`: only fictitious development accounts. No real users.
 * - `live`: assessed and launched. None is live yet; launch countries are Mike's decision.
 *
 * `minimumAge` is never below 18. A stronger local rule raises it; nothing lowers it.
 */
export type CountryStatus = 'unavailable' | 'development' | 'live';

export const FEATURES = [
  'intimate_media',
  'explicit_text',
  'nearby_discovery',
  'health_reminders',
  'exposure_notifications',
  // Needs a separate risk review before release (AGENTS.md); enabled nowhere.
  'encounter_diary',
  // Confirmed by Mike on 26 September 2026 (DECISIONS.md Q1).
  'vouches',
  /** Opting in to intimate images or sexual messages on this platform (Apple 1.2: only on the website for iOS). */
  'sexual_content_opt_in',
] as const;
export type Feature = (typeof FEATURES)[number];

export interface CountryRules {
  code: string;
  name: string;
  status: CountryStatus;
  minimumAge: number;
  /** Emergency number shown alongside safety tools. */
  emergencyNumber?: string;
  /** Features enabled per client platform. Anything absent is disabled. */
  features: Partial<Record<ClientPlatform, readonly Feature[]>>;
  notes?: string;
}

export const GLOBAL_MINIMUM_AGE = 18;

/**
 * Platform rules for sexual content (Mike, 26 September 2026; policies checked
 * the same day and to be rechecked before submission):
 * - Google Play allows incidental sexual user content hidden behind at least
 *   two user actions, so Android may opt in, send and view.
 * - Apple 1.2 allows such content hidden by default and switched on only on
 *   the website, so iOS may send and view where the recipient opted in on the
 *   web, but may not opt in itself.
 * Either way content stays in private chats with per-conversation consent and
 * arrives blurred until tapped; never in profiles, requests or notifications.
 */
const IOS_FEATURES: readonly Feature[] = [
  'nearby_discovery',
  'health_reminders',
  'intimate_media',
  'explicit_text',
  'vouches',
];
const ANDROID_FEATURES: readonly Feature[] = [...IOS_FEATURES, 'sexual_content_opt_in'];
const WEB_FEATURES: readonly Feature[] = [...ANDROID_FEATURES];

const COUNTRY_LIST: readonly CountryRules[] = [
  {
    code: 'GB',
    name: 'United Kingdom',
    status: 'development',
    minimumAge: 18,
    emergencyNumber: '999',
    features: { ios: IOS_FEATURES, android: ANDROID_FEATURES, web: WEB_FEATURES },
    notes: 'Online Safety Act age assurance and UK GDPR assessment required before live status.',
  },
  {
    code: 'IE',
    name: 'Ireland',
    status: 'development',
    minimumAge: 18,
    emergencyNumber: '112',
    features: { ios: IOS_FEATURES, android: ANDROID_FEATURES, web: WEB_FEATURES },
    notes: 'GDPR and Online Safety and Media Regulation Act assessment required.',
  },
];

const COUNTRIES = new Map(COUNTRY_LIST.map((c) => [c.code, c]));

export function listCountries(): readonly CountryRules[] {
  return COUNTRY_LIST;
}

/** Returns rules for a country, or an `unavailable` record for anything unlisted. */
export function countryRules(code: string): CountryRules {
  const normalised = code.trim().toUpperCase();
  return (
    COUNTRIES.get(normalised) ?? {
      code: normalised,
      name: normalised,
      status: 'unavailable',
      minimumAge: GLOBAL_MINIMUM_AGE,
      features: {},
    }
  );
}

export function isCountryOpen(code: string, allowDevelopment: boolean): boolean {
  const { status } = countryRules(code);
  return status === 'live' || (allowDevelopment && status === 'development');
}

export function isFeatureEnabled(
  code: string,
  platform: ClientPlatform,
  feature: Feature,
): boolean {
  const rules = countryRules(code);
  if (rules.status === 'unavailable') return false;
  return rules.features[platform]?.includes(feature) ?? false;
}

export function minimumAgeFor(code: string): number {
  return Math.max(GLOBAL_MINIMUM_AGE, countryRules(code).minimumAge);
}

/** The emergency number for a country, falling back to 112, which works across Europe and on most mobile networks. */
export function emergencyNumberFor(code: string): string {
  return countryRules(code).emergencyNumber ?? '112';
}
