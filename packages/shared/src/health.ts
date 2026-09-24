/**
 * Vetted sexual-health service links per country. Every entry records when it
 * was last checked; recheck all entries before each release. NooDL does not
 * prescribe a testing interval; people choose their own reminder schedule.
 */
export interface HealthService {
  name: string;
  url: string;
  description: string;
  checkedOn: string;
}

export const HEALTH_SERVICES: Record<string, readonly HealthService[]> = {
  GB: [
    {
      name: 'NHS sexual health services',
      url: 'https://www.nhs.uk/service-search/sexual-health',
      description:
        'Find free STI testing, HIV testing, contraception and sexual health clinics near you (England).',
      checkedOn: '2026-09-24',
    },
    {
      name: 'NHS: sexually transmitted infections',
      url: 'https://www.nhs.uk/conditions/sexually-transmitted-infections-stis/',
      description: 'Symptoms, when to get tested and what happens at a clinic.',
      checkedOn: '2026-09-24',
    },
  ],
  IE: [
    {
      name: 'HSE sexual health services and clinics',
      url: 'https://www2.hse.ie/services/sexual-health/sexual-health-services-and-clinics/',
      description: 'Free and confidential sexual health services and clinics in Ireland.',
      checkedOn: '2026-09-24',
    },
    {
      name: 'HSE sexual health',
      url: 'https://www2.hse.ie/services/sexual-health/',
      description: 'Information on STIs, testing, including free home testing, and contraception.',
      checkedOn: '2026-09-24',
    },
  ],
};

export function healthServicesFor(country: string): readonly HealthService[] {
  return HEALTH_SERVICES[country.toUpperCase()] ?? [];
}

/** Reminder text shown in notifications and calendar entries unless the person chooses otherwise. */
export const DISCREET_REMINDER_LABEL = 'Personal reminder';
export const REMINDER_INTERVAL_MIN_DAYS = 7;
export const REMINDER_INTERVAL_MAX_DAYS = 365;
