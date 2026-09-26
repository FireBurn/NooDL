import { describe, expect, it } from 'vitest';
import {
  countryRules,
  isCountryOpen,
  isFeatureEnabled,
  listCountries,
  minimumAgeFor,
} from './countries.js';

describe('country matrix', () => {
  it('treats unlisted countries as unavailable', () => {
    expect(countryRules('ZZ').status).toBe('unavailable');
    expect(isCountryOpen('ZZ', true)).toBe(false);
  });

  it('never sets a minimum age below 18', () => {
    for (const country of listCountries()) {
      expect(country.minimumAge).toBeGreaterThanOrEqual(18);
      expect(minimumAgeFor(country.code)).toBeGreaterThanOrEqual(18);
    }
  });

  it('opens development countries only when development is allowed', () => {
    expect(isCountryOpen('gb', true)).toBe(true);
    expect(isCountryOpen('GB', false)).toBe(false);
  });

  it('never lets iOS opt in to sexual content (Apple 1.2), while Android and the web may', () => {
    for (const country of listCountries()) {
      expect(isFeatureEnabled(country.code, 'ios', 'sexual_content_opt_in')).toBe(false);
      expect(isFeatureEnabled(country.code, 'android', 'sexual_content_opt_in')).toBe(true);
      expect(isFeatureEnabled(country.code, 'web', 'sexual_content_opt_in')).toBe(true);
    }
  });

  it('lets every platform show intimate images that were consented to', () => {
    for (const country of listCountries()) {
      for (const platform of ['ios', 'android', 'web'] as const) {
        expect(isFeatureEnabled(country.code, platform, 'intimate_media')).toBe(true);
      }
    }
  });

  it('keeps exposure notifications disabled everywhere pending specialist review', () => {
    for (const country of listCountries()) {
      for (const platform of ['ios', 'android', 'web'] as const) {
        expect(isFeatureEnabled(country.code, platform, 'exposure_notifications')).toBe(false);
        expect(isFeatureEnabled(country.code, platform, 'encounter_diary')).toBe(false);
      }
    }
  });
});
