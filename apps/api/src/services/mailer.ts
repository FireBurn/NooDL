import type { Database } from '../db/client.js';
import { devOutbox } from '../db/schema.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/** Production requires a provider adapter (decision pending: provider choice is Mike's). */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/** Writes mail to a local table so developers can follow links. Refused in production by `buildDeps`. */
export class DevOutboxMailer implements Mailer {
  constructor(private readonly db: Database) {}

  async send(message: MailMessage): Promise<void> {
    await this.db
      .insert(devOutbox)
      .values({ recipient: message.to, subject: message.subject, body: message.text });
  }
}
