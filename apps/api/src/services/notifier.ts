import { Expo } from 'expo-server-sdk';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { contactPreferences, devNotifications, pushTokens, sessions } from '../db/schema.js';

/**
 * Notification kinds. Wording is fixed and generic so that nothing personal
 * (names, message text, health, what kind of connection) can appear on a
 * lock screen or pass through a push provider.
 */
export const NOTIFICATION_TEXT = {
  message: { title: 'NooDL', body: 'You have a new message' },
  match: { title: 'NooDL', body: 'You have something new' },
  request: { title: 'NooDL', body: 'You have something new' },
  reminder: { title: 'NooDL', body: 'You have a reminder' },
  private_message: { title: 'NooDL', body: 'You have a private message' },
} as const;
export type NotificationKind = keyof typeof NOTIFICATION_TEXT;

export interface PushProvider {
  send(userId: string, tokens: string[], message: { title: string; body: string }): Promise<void>;
}

/** Records instead of sending. Used in development and tests; a real provider needs Mike's approval. */
export class DevPushProvider implements PushProvider {
  constructor(private readonly db: Database) {}
  async send(
    userId: string,
    _tokens: string[],
    message: { title: string; body: string },
  ): Promise<void> {
    await this.db.insert(devNotifications).values({ userId, ...message });
  }
}

export interface Notifier {
  notify(userId: string, kind: NotificationKind, reminderLabel?: string): Promise<void>;
}

export class PushNotifier implements Notifier {
  constructor(
    private readonly db: Database,
    private readonly provider: PushProvider,
    private readonly reportFailure: (error: unknown) => void,
  ) {}

  async notify(userId: string, kind: NotificationKind, reminderLabel?: string): Promise<void> {
    const [prefs] = await this.db
      .select({ notifications: contactPreferences.notifications })
      .from(contactPreferences)
      .where(eq(contactPreferences.userId, userId));
    if (prefs?.notifications === 'off') return;
    const rows = await this.db
      .select({ token: pushTokens.token })
      .from(pushTokens)
      .innerJoin(sessions, eq(sessions.id, pushTokens.sessionId))
      .where(and(eq(pushTokens.userId, userId), isNull(sessions.revokedAt)));
    if (rows.length === 0) return;
    const text = NOTIFICATION_TEXT[kind];
    // A reminder may use the person's own chosen label, which defaults to a discreet one.
    const message =
      kind === 'reminder' && reminderLabel ? { title: text.title, body: reminderLabel } : text;
    try {
      await this.provider.send(
        userId,
        rows.map((r) => r.token),
        message,
      );
    } catch (error) {
      // Delivery is best effort: a failed push is reported but never fails the action that caused it.
      this.reportFailure(error);
    }
  }
}

/**
 * Sends through Expo's push service, which forwards to FCM and APNs. Using it
 * requires an Expo project with FCM and APNs credentials (Mike's accounts).
 * Only the generic title and body are sent; no data payload.
 */
export class ExpoPushProvider implements PushProvider {
  constructor(
    private readonly expo: Pick<Expo, 'chunkPushNotifications' | 'sendPushNotificationsAsync'>,
  ) {}

  async send(
    _userId: string,
    tokens: string[],
    message: { title: string; body: string },
  ): Promise<void> {
    const valid = tokens.filter((t) => Expo.isExpoPushToken(t));
    const chunks = this.expo.chunkPushNotifications(
      valid.map((to) => ({
        to,
        title: message.title,
        body: message.body,
        sound: 'default' as const,
      })),
    );
    for (const chunk of chunks) await this.expo.sendPushNotificationsAsync(chunk);
  }
}
