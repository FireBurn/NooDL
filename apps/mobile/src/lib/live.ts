import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { api, tokenStore } from './api';

type LiveEvent =
  { type: 'message' | 'conversation'; conversationId: string } | { type: 'match' | 'request' };

const MAX_BACKOFF_MS = 60_000;

/**
 * Keeps a WebSocket open while the app is in the foreground and refetches
 * affected data when the server signals a change. Events carry no content.
 * Returns whether the socket is connected, so screens can poll less often.
 */
export function useLiveUpdates(enabled: boolean): boolean {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const attempt = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    const connect = async () => {
      const url = `${api.baseUrl.replace(/^http/, 'ws')}/v1/live`;
      const token = await tokenStore.get();
      if (stopped) return;
      // React Native accepts headers on WebSocket; browsers send the session cookie instead.
      socket =
        Platform.OS === 'web'
          ? new WebSocket(url)
          : new (
              WebSocket as unknown as new (
                u: string,
                p: undefined,
                o: { headers: Record<string, string> },
              ) => WebSocket
            )(url, undefined, {
              headers: { authorization: `Bearer ${token ?? ''}`, 'x-noodl-platform': Platform.OS },
            });
      socket.onopen = () => {
        attempt.current = 0;
        setConnected(true);
      };
      socket.onmessage = (message) => {
        let event: LiveEvent;
        try {
          event = JSON.parse(String(message.data)) as LiveEvent;
        } catch {
          return;
        }
        if (event.type === 'message' || event.type === 'conversation') {
          void queryClient.invalidateQueries({ queryKey: ['messages', event.conversationId] });
        }
        if (event.type === 'request')
          void queryClient.invalidateQueries({ queryKey: ['requests'] });
        void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      };
      socket.onclose = () => {
        setConnected(false);
        if (stopped) return;
        attempt.current += 1;
        const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt.current);
        timer = setTimeout(() => void connect(), delay);
      };
    };

    const stop = () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      socket?.close();
      setConnected(false);
    };

    void connect();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && stopped) {
        stopped = false;
        void connect();
      } else if (state !== 'active') {
        stop();
      }
    });
    return () => {
      sub.remove();
      stop();
    };
  }, [enabled, queryClient]);

  return connected;
}
