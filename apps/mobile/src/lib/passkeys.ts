import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { Platform } from 'react-native';
import { api, tokenStore } from './api';

/** Passkeys work in the web app today. The native apps need associated domains, which depend on the production domain. */
export const passkeysAvailable =
  Platform.OS === 'web' && typeof window !== 'undefined' && 'PublicKeyCredential' in window;

export async function addPasskey(label: string): Promise<void> {
  const { challengeId, options } = await api.passkeyRegistrationOptions();
  const response = await startRegistration({ optionsJSON: options as never });
  await api.verifyPasskeyRegistration(challengeId, response, label);
}

export async function signInWithPasskey(): Promise<void> {
  const { challengeId, options } = await api.passkeyLoginOptions();
  const response = await startAuthentication({ optionsJSON: options as never });
  const result = await api.verifyPasskeyLogin(challengeId, response);
  if (result.token) await tokenStore.set(result.token);
}
