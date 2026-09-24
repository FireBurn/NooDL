import { ApiError, NoodlClient } from '@noodl/api-client';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const TOKEN_KEY = 'noodl.session';

function defaultBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/$/, '');
  // The Android emulator reaches the development machine at 10.0.2.2.
  return Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000';
}

/**
 * Native apps keep the session token in the platform keystore. The web app
 * never sees a token: the API sets an HttpOnly cookie instead.
 */
export const tokenStore = {
  async get(): Promise<string | null> {
    if (Platform.OS === 'web') return null;
    return SecureStore.getItemAsync(TOKEN_KEY);
  },
  async set(token: string): Promise<void> {
    if (Platform.OS === 'web') return;
    await SecureStore.setItemAsync(TOKEN_KEY, token, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  },
  async clear(): Promise<void> {
    if (Platform.OS === 'web') return;
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  },
};

export const platform = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web';

export const api = new NoodlClient({
  baseUrl: defaultBaseUrl(),
  platform,
  getToken: () => tokenStore.get(),
});

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Please try again.';
}

export function fieldErrors(error: unknown): Record<string, string> {
  return error instanceof ApiError ? error.fields : {};
}

export { ApiError };

export function isOffline(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'network';
}
