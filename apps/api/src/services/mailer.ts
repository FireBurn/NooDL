import { createTransport, type Transporter } from 'nodemailer';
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

/**
 * Sends through any SMTP provider. The provider is Mike's decision; this
 * adapter keeps the choice open. `from` must be an address the provider
 * is authorised to send for.
 */
export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;

  constructor(
    smtpUrl: string | Transporter,
    private readonly from: string,
  ) {
    this.transport = typeof smtpUrl === 'string' ? createTransport(smtpUrl) : smtpUrl;
  }

  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
  }
}
