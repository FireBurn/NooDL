import { Platform } from 'react-native';

/** Email links carry the token in the URL fragment so it never reaches server logs. */
export function tokenFromLink(params: { token?: string | string[] }): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const match = /token=([A-Za-z0-9_-]+)/.exec(window.location.hash);
    if (match?.[1]) return match[1];
  }
  const raw = params.token;
  return (Array.isArray(raw) ? raw[0] : raw) ?? '';
}
