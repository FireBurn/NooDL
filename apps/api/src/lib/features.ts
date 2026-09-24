import { FEATURES, isFeatureEnabled, type ClientPlatform, type Feature } from '@noodl/shared';
import type { Config } from '../config.js';
import { errors } from './errors.js';

/**
 * Operational switches that can be turned off instantly, for example during
 * an incident, without a release. They apply everywhere, on top of the
 * country and platform matrix.
 */
export const KILL_SWITCHES = [
  ...FEATURES,
  'registration',
  'chat_requests',
  'image_messages',
  'photo_uploads',
] as const;
export type KillSwitch = (typeof KILL_SWITCHES)[number];

export function switchedOff(config: Config, name: KillSwitch): boolean {
  return config.disabledFeatures.includes(name);
}

/** Country and platform matrix plus kill switches. The only feature check the API should use. */
export function featureEnabled(
  config: Config,
  country: string,
  platform: ClientPlatform,
  feature: Feature,
): boolean {
  if (switchedOff(config, feature)) return false;
  // Unreleased features can be previewed outside production only; loadConfig refuses them in production.
  if (config.env !== 'production' && config.previewFeatures.includes(feature)) return true;
  return isFeatureEnabled(country, platform, feature);
}

export function assertSwitchedOn(config: Config, name: KillSwitch): void {
  if (switchedOff(config, name)) {
    throw errors.unavailable(
      'temporarily_unavailable',
      'This is switched off for the moment. Please try again later.',
    );
  }
}
