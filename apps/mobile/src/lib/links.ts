import { useEffect, useState } from 'react';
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

/** The token from the link, updating if the URL fragment changes while the screen is open (web). */
export function useLinkToken(params: { token?: string | string[] }): string {
  const paramToken = Array.isArray(params.token) ? params.token[0] : params.token;
  const [token, setToken] = useState(() => tokenFromLink({ token: paramToken }));
  useEffect(() => {
    setToken(tokenFromLink({ token: paramToken }));
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onHash = () => setToken(tokenFromLink({ token: paramToken }));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [paramToken]);
  return token;
}

/** Removes a used token from the address bar so it cannot be resubmitted or bookmarked. */
export function clearLinkToken(): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}
