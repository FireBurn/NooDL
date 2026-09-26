import { createTransport } from 'nodemailer';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { SmtpMailer } from './mailer.js';
import { ExpoPushProvider } from './notifier.js';
import { S3Storage } from './storage.js';

describe('SMTP mailer', () => {
  it('sends plain text from the configured address', async () => {
    const transport = createTransport({ jsonTransport: true });
    const sent: string[] = [];
    const original = transport.sendMail.bind(transport);
    transport.sendMail = (async (mail: Parameters<typeof original>[0]) => {
      const info = await original(mail);
      sent.push(String((info as { message: string }).message));
      return info;
    }) as typeof transport.sendMail;
    await new SmtpMailer(transport, 'NooDL <no-reply@example.test>').send({
      to: 'a@example.test',
      subject: 'Hi',
      text: 'Body',
    });
    const message = JSON.parse(sent[0] as string);
    expect(message.from).toEqual({ address: 'no-reply@example.test', name: 'NooDL' });
    expect(message.text).toBe('Body');
  });
});

describe('S3 storage', () => {
  it('maps logical buckets to real buckets and asks for server-side encryption', async () => {
    const calls: { name: string; input: Record<string, unknown> }[] = [];
    const client = {
      send: async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
        calls.push({ name: command.constructor.name, input: command.input });
        if (command.constructor.name === 'GetObjectCommand') {
          return { Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) } };
        }
        return {};
      },
    };
    const storage = new S3Storage(client as never, {
      'profile-media': 'p',
      'message-media': 'm',
      'verification-evidence': 'e',
    });
    await storage.put('verification-evidence', 'k', Buffer.from('x'));
    expect(calls[0]).toMatchObject({
      name: 'PutObjectCommand',
      input: { Bucket: 'e', Key: 'k', ServerSideEncryption: 'AES256' },
    });
    expect(await storage.get('profile-media', 'k')).toEqual(Buffer.from([1, 2, 3]));
    await storage.delete('message-media', 'k');
    expect(calls.at(-1)).toMatchObject({ name: 'DeleteObjectCommand', input: { Bucket: 'm' } });
  });

  it('returns null for missing objects', async () => {
    const client = {
      send: async () => Promise.reject(Object.assign(new Error('missing'), { name: 'NoSuchKey' })),
    };
    const storage = new S3Storage(client as never, {
      'profile-media': 'p',
      'message-media': 'm',
      'verification-evidence': 'e',
    });
    expect(await storage.get('profile-media', 'nope')).toBeNull();
  });
});

describe('Expo push provider', () => {
  it('sends only generic text to valid tokens, with no data payload', async () => {
    const sent: unknown[] = [];
    const expo = {
      chunkPushNotifications: (messages: unknown[]) => [messages],
      sendPushNotificationsAsync: async (chunk: unknown[]) => {
        sent.push(...chunk);
        return [];
      },
    };
    await new ExpoPushProvider(expo as never).send('u', ['ExponentPushToken[abc]', 'not-a-token'], {
      title: 'NooDL',
      body: 'You have a new message',
    });
    expect(sent).toEqual([
      {
        to: 'ExponentPushToken[abc]',
        title: 'NooDL',
        body: 'You have a new message',
        sound: 'default',
      },
    ]);
  });
});

describe('production configuration', () => {
  const base = {
    APP_ENV: 'production',
    DATABASE_URL: 'postgres://x',
    KEY_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    MEDIA_URL_SECRET: Buffer.alloc(32, 2).toString('base64'),
    SMTP_URL: 'smtps://u:p@smtp.example.test',
    S3_BUCKET_PROFILE: 'p',
    S3_BUCKET_MESSAGES: 'm',
    S3_BUCKET_EVIDENCE: 'e',
    PUSH_PROVIDER: 'none',
    WEB_APP_URL: 'https://app.noodl.fireburn.co.uk',
    WEB_ORIGINS: 'https://app.noodl.fireburn.co.uk,https://staff.noodl.fireburn.co.uk',
    WEBAUTHN_RP_ID: 'noodl.fireburn.co.uk',
  };
  it('starts only with real mail, storage and push settings', () => {
    expect(() => loadConfig(base)).not.toThrow();
    expect(() => loadConfig({ ...base, SMTP_URL: undefined })).toThrow(/SMTP_URL/);
    expect(() => loadConfig({ ...base, S3_BUCKET_EVIDENCE: undefined })).toThrow(/S3_BUCKET/);
    expect(() => loadConfig({ ...base, PUSH_PROVIDER: 'dev' })).toThrow(/PUSH_PROVIDER/);
    expect(() => loadConfig({ ...base, ALLOW_DEVELOPMENT_COUNTRIES: 'true' })).toThrow();
    expect(() => loadConfig({ ...base, PREVIEW_FEATURES: 'encounter_diary' })).toThrow(
      /PREVIEW_FEATURES/,
    );
  });
  it('refuses development web origins and a mismatched passkey domain', () => {
    expect(() => loadConfig({ ...base, WEBAUTHN_RP_ID: undefined })).toThrow(/WEBAUTHN_RP_ID/);
    expect(() => loadConfig({ ...base, WEBAUTHN_RP_ID: 'example.com' })).toThrow(/WEBAUTHN_RP_ID/);
    expect(() => loadConfig({ ...base, WEB_ORIGINS: 'http://localhost:8081' })).toThrow(/HTTPS/);
    expect(() => loadConfig({ ...base, WEB_APP_URL: undefined })).toThrow(/HTTPS/);
  });
});

describe('KMS key service', () => {
  it('wraps and unwraps data keys through KMS with an encryption context, and envelope encryption works on top', async () => {
    const { KmsKeyService, encryptObject, decryptObject } = await import('./keys.js');
    const seen: { name: string; context: unknown }[] = [];
    const client = {
      // A reversible stand-in for KMS: XOR with a fixed byte.
      send: async (command: {
        constructor: { name: string };
        input: { Plaintext?: Uint8Array; CiphertextBlob?: Uint8Array; EncryptionContext?: unknown };
      }) => {
        seen.push({ name: command.constructor.name, context: command.input.EncryptionContext });
        const data = command.input.Plaintext ?? command.input.CiphertextBlob ?? new Uint8Array();
        const out = Uint8Array.from(data, (b) => b ^ 0x5a);
        return command.constructor.name === 'EncryptCommand'
          ? { CiphertextBlob: out }
          : { Plaintext: out };
      },
    };
    const keys = new KmsKeyService(client as never, 'arn:aws:kms:eu-west-2:000000000000:key/test');
    const { ciphertext, wrappedKey } = await encryptObject(
      keys,
      Buffer.from('evidence bytes'),
      'evidence:1',
    );
    expect(wrappedKey.startsWith('kms1.')).toBe(true);
    expect((await decryptObject(keys, ciphertext, wrappedKey, 'evidence:1')).toString()).toBe(
      'evidence bytes',
    );
    expect(seen.map((s) => s.name)).toEqual(['EncryptCommand', 'DecryptCommand']);
    expect(
      seen.every(
        (s) => JSON.stringify(s.context) === JSON.stringify({ purpose: 'noodl-data-key' }),
      ),
    ).toBe(true);
    await expect(decryptObject(keys, ciphertext, wrappedKey, 'evidence:2')).rejects.toThrow();
  });
});
