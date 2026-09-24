import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { messages, verificationChecks } from '../../db/schema.js';
import { createHarness, member, upload, type Client, type Harness } from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});
beforeEach(() => {
  h.classifier.verdict = 'safe';
});

async function testImage(withSecretMetadata = false): Promise<Buffer> {
  let img = sharp({
    create: { width: 64, height: 48, channels: 3, background: { r: 255, g: 201, b: 77 } },
  }).jpeg();
  if (withSecretMetadata)
    img = img.withExifMerge({ IFD0: { Copyright: 'secret-marker-123', Artist: 'Real Name' } });
  return img.toBuffer();
}

async function matched(
  options: {
    intents?: string[];
    aPlatform?: 'android' | 'web';
    bPlatform?: 'android' | 'web';
  } = {},
) {
  const intents = options.intents ?? ['dates', 'hookups'];
  const a = await member(h, {
    intents,
    ...(options.aPlatform ? { platform: options.aPlatform } : {}),
  });
  const b = await member(h, {
    intents,
    ...(options.bPlatform ? { platform: options.bPlatform } : {}),
  });
  await a.request('POST', '/v1/likes', { userId: b.userId });
  const res = await b.request('POST', '/v1/likes', { userId: a.userId });
  return { a, b, conversationId: res.json().conversationId as string };
}

async function listMessages(client: Client, conversationId: string) {
  return (await client.request('GET', `/v1/conversations/${conversationId}/messages`)).json()
    .messages as {
    kind: string;
    mediaId?: string;
    body?: string;
    availableOnWeb?: boolean;
    notDelivered?: boolean;
  }[];
}

async function mediaUrl(client: Client, mediaId: string) {
  return client.request('GET', `/v1/media/${mediaId}/url`);
}

describe('chat requests', () => {
  it('are refused when the recipient only chats with matches (the default)', async () => {
    const a = await member(h);
    const b = await member(h);
    const res = await a.request('POST', '/v1/chat-requests', {
      recipientId: b.userId,
      message: 'Hello',
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('requests_closed');
  });

  it('can be sent, accepted and become a conversation starting with the request text', async () => {
    const a = await member(h);
    const b = await member(h);
    await b.request('PUT', '/v1/preferences/contact', { firstContact: 'anyone_eligible' });
    const sent = await a.request('POST', '/v1/chat-requests', {
      recipientId: b.userId,
      message: 'Hello there',
    });
    expect(sent.statusCode).toBe(201);
    const incoming = (await b.request('GET', '/v1/chat-requests/incoming')).json().requests;
    expect(incoming).toHaveLength(1);
    const accepted = await b.request('POST', `/v1/chat-requests/${incoming[0].id}/accept`);
    expect(accepted.json().status).toBe('accepted');
    const msgs = await listMessages(b, accepted.json().conversationId);
    expect(msgs[0]?.body).toBe('Hello there');
  });

  it('never tells the sender about a decline', async () => {
    const a = await member(h);
    const b = await member(h);
    await b.request('PUT', '/v1/preferences/contact', { firstContact: 'anyone_eligible' });
    const sent = await a.request('POST', '/v1/chat-requests', {
      recipientId: b.userId,
      message: 'Hi',
    });
    await b.request('POST', `/v1/chat-requests/${sent.json().id}/decline`);
    const outgoing = (await a.request('GET', '/v1/chat-requests/outgoing')).json().requests;
    expect(outgoing[0].status).toBe('pending');
  });

  it('cannot be accepted by anyone but the recipient', async () => {
    const a = await member(h);
    const b = await member(h);
    const c = await member(h);
    await b.request('PUT', '/v1/preferences/contact', { firstContact: 'anyone_eligible' });
    const sent = await a.request('POST', '/v1/chat-requests', {
      recipientId: b.userId,
      message: 'Hi',
    });
    expect((await c.request('POST', `/v1/chat-requests/${sent.json().id}/accept`)).statusCode).toBe(
      404,
    );
    expect((await a.request('POST', `/v1/chat-requests/${sent.json().id}/accept`)).statusCode).toBe(
      404,
    );
  });

  it('require a face photo when the recipient asks for one, visible only to that recipient', async () => {
    const a = await member(h);
    const b = await member(h);
    const c = await member(h);
    await b.request('PUT', '/v1/preferences/contact', {
      firstContact: 'anyone_eligible',
      requireFacePhotoForRequests: true,
    });
    const without = await a.request('POST', '/v1/chat-requests', {
      recipientId: b.userId,
      message: 'Hi',
    });
    expect(without.statusCode).toBe(400);
    const photo = await upload(h, a, '/v1/request-photos', await testImage());
    expect(photo.statusCode).toBe(201);
    const facePhotoId = photo.json().id as string;
    const sent = await a.request('POST', '/v1/chat-requests', {
      recipientId: b.userId,
      message: 'Hi',
      facePhotoId,
    });
    expect(sent.statusCode).toBe(201);
    expect((await mediaUrl(b, facePhotoId)).statusCode).toBe(200);
    expect((await mediaUrl(c, facePhotoId)).statusCode).toBe(404);
  });

  it('refuses someone else’s face photo', async () => {
    const a = await member(h);
    const b = await member(h);
    const other = await member(h);
    await b.request('PUT', '/v1/preferences/contact', { firstContact: 'anyone_eligible' });
    const photo = await upload(h, other, '/v1/request-photos', await testImage());
    const res = await a.request('POST', '/v1/chat-requests', {
      recipientId: b.userId,
      message: 'Hi',
      facePhotoId: photo.json().id,
    });
    expect(res.statusCode).toBe(400);
  });

  it('enforce the verified-only setting', async () => {
    const a = await member(h);
    const b = await member(h);
    await b.request('PUT', '/v1/preferences/contact', { firstContact: 'verified_only' });
    const refused = await a.request('POST', '/v1/chat-requests', {
      recipientId: b.userId,
      message: 'Hi',
    });
    expect(refused.json().error.code).toBe('photo_check_required');
    await h.deps.db
      .insert(verificationChecks)
      .values({ userId: a.userId, check: 'photo', state: 'passed', decidedAt: h.now.value });
    expect(
      (await a.request('POST', '/v1/chat-requests', { recipientId: b.userId, message: 'Hi' }))
        .statusCode,
    ).toBe(201);
  });

  it('are withdrawn by a block and cannot be sent to or by a blocked person', async () => {
    const a = await member(h);
    const b = await member(h);
    await a.request('PUT', '/v1/preferences/contact', { firstContact: 'anyone_eligible' });
    await b.request('PUT', '/v1/preferences/contact', { firstContact: 'anyone_eligible' });
    await a.request('POST', '/v1/chat-requests', { recipientId: b.userId, message: 'Hi' });
    await b.request('POST', '/v1/blocks', { userId: a.userId });
    expect((await b.request('GET', '/v1/chat-requests/incoming')).json().requests).toHaveLength(0);
    expect(
      (await a.request('POST', '/v1/chat-requests', { recipientId: b.userId, message: 'Again' }))
        .statusCode,
    ).toBe(404);
    expect(
      (await b.request('POST', '/v1/chat-requests', { recipientId: a.userId, message: 'Hi' }))
        .statusCode,
    ).toBe(404);
  });
});

describe('conversations', () => {
  it('cannot be read or written by non-members', async () => {
    const { conversationId } = await matched();
    const outsider = await member(h);
    expect(
      (await outsider.request('GET', `/v1/conversations/${conversationId}/messages`)).statusCode,
    ).toBe(404);
    expect(
      (
        await outsider.request('POST', `/v1/conversations/${conversationId}/messages`, {
          body: 'hi',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await upload(h, outsider, `/v1/conversations/${conversationId}/images`, await testImage()))
        .statusCode,
    ).toBe(404);
  });

  it('deliver text between members and de-duplicate retries', async () => {
    const { a, b, conversationId } = await matched();
    const first = await a.request('POST', `/v1/conversations/${conversationId}/messages`, {
      body: 'Hi!',
      clientId: 'c1',
    });
    const retry = await a.request('POST', `/v1/conversations/${conversationId}/messages`, {
      body: 'Hi!',
      clientId: 'c1',
    });
    expect(first.statusCode).toBe(201);
    expect(retry.json().id).toBe(first.json().id);
    expect((await listMessages(b, conversationId)).map((m) => m.body)).toEqual(['Hi!']);
  });

  it('stop accepting messages after either person leaves or blocks', async () => {
    const one = await matched();
    await one.b.request('POST', `/v1/conversations/${one.conversationId}/leave`);
    expect(
      (
        await one.a.request('POST', `/v1/conversations/${one.conversationId}/messages`, {
          body: 'hello?',
        })
      ).statusCode,
    ).toBe(410);

    const two = await matched();
    await two.b.request('POST', '/v1/blocks', { userId: two.a.userId });
    expect(
      (
        await two.a.request('POST', `/v1/conversations/${two.conversationId}/messages`, {
          body: 'hello?',
        })
      ).statusCode,
    ).toBe(410);
  });

  it('show coarse activity only when both people share it', async () => {
    const { a, b } = await matched();
    const activity = async () =>
      (await a.request('GET', '/v1/conversations')).json().conversations[0].activity;
    expect(await activity()).toBeNull();
    await a.request('PUT', '/v1/preferences/contact', { showOnlineStatus: true });
    expect(await activity()).toBeNull();
    await b.request('PUT', '/v1/preferences/contact', { showOnlineStatus: true });
    expect(await activity()).toBe('now');
  });

  it('show read receipts only when both people have them on', async () => {
    const { a, b, conversationId } = await matched();
    await b.request('POST', `/v1/conversations/${conversationId}/read`);
    await a.request('PUT', '/v1/preferences/contact', { readReceipts: true });
    let res = (await a.request('GET', `/v1/conversations/${conversationId}/messages`)).json();
    expect(res.otherReadUpTo).toBeNull();
    await b.request('PUT', '/v1/preferences/contact', { readReceipts: true });
    res = (await a.request('GET', `/v1/conversations/${conversationId}/messages`)).json();
    expect(res.otherReadUpTo).not.toBeNull();
  });
});

describe('image consent enforcement', () => {
  it('delivers checked non-explicit images under the default setting', async () => {
    const { a, b, conversationId } = await matched();
    const res = await upload(h, a, `/v1/conversations/${conversationId}/images`, await testImage());
    expect(res.statusCode).toBe(201);
    const [msg] = await listMessages(b, conversationId);
    expect(msg?.kind).toBe('image');
    const url = await mediaUrl(b, msg?.mediaId as string);
    expect(url.statusCode).toBe(200);
  });

  it('holds unchecked images: the recipient gets a notice with no media reference at all', async () => {
    h.classifier.verdict = 'unknown';
    const { a, b, conversationId } = await matched();
    const res = await upload(h, a, `/v1/conversations/${conversationId}/images`, await testImage());
    expect(res.statusCode).toBe(201);
    expect(res.json().notDelivered).toBe(true);
    const mediaId = res.json().mediaId as string;
    const seen = await b.request('GET', `/v1/conversations/${conversationId}/messages`);
    expect(seen.body).not.toContain(mediaId);
    expect(seen.json().messages[0].kind).toBe('withheld');
    expect((await mediaUrl(b, mediaId)).statusCode).toBe(404);
    const list = await b.request('GET', '/v1/conversations');
    expect(list.body).not.toContain(mediaId);
  });

  it('holds images the classifier finds explicit, even when the sender says they are not', async () => {
    h.classifier.verdict = 'explicit';
    const { a, b, conversationId } = await matched();
    const res = await upload(
      h,
      a,
      `/v1/conversations/${conversationId}/images`,
      await testImage(),
      { explicit: 'false' },
    );
    expect(res.json().notDelivered).toBe(true);
    expect((await mediaUrl(b, res.json().mediaId)).statusCode).toBe(404);
  });

  it('rejects images outright when the recipient accepts none', async () => {
    const { a, b, conversationId } = await matched();
    await b.request('PUT', '/v1/preferences/contact', { images: 'none' });
    const res = await upload(h, a, `/v1/conversations/${conversationId}/images`, await testImage());
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('recipient_accepts_no_images');
    expect(
      await h.deps.db.select().from(messages).where(eq(messages.conversationId, conversationId)),
    ).toHaveLength(0);
  });

  it('does not let store-app users send or opt in to intimate images', async () => {
    const { a, b, conversationId } = await matched();
    const send = await upload(
      h,
      a,
      `/v1/conversations/${conversationId}/images`,
      await testImage(),
      { explicit: 'true' },
    );
    expect(send.statusCode).toBe(451);
    await b.request('PUT', '/v1/preferences/contact', { images: 'including_intimate' });
    const consent = await b.request('PUT', `/v1/conversations/${conversationId}/intimate-consent`, {
      granted: true,
    });
    expect(consent.statusCode).toBe(451);
  });

  it('delivers intimate images only after the recipient opts in for this conversation, and stops after withdrawal', async () => {
    const { a, b, conversationId } = await matched({ aPlatform: 'web', bPlatform: 'web' });
    const url = `/v1/conversations/${conversationId}/images`;
    const before = await upload(h, a, url, await testImage(), { explicit: 'true' });
    expect(before.statusCode).toBe(403);
    expect(before.json().error.code).toBe('recipient_has_not_consented');

    // Global setting alone is not enough.
    await b.request('PUT', '/v1/preferences/contact', { images: 'including_intimate' });
    expect((await upload(h, a, url, await testImage(), { explicit: 'true' })).statusCode).toBe(403);

    expect(
      (
        await b.request('PUT', `/v1/conversations/${conversationId}/intimate-consent`, {
          granted: true,
        })
      ).statusCode,
    ).toBe(200);
    const sent = await upload(h, a, url, await testImage(), { explicit: 'true' });
    expect(sent.statusCode).toBe(201);
    expect((await mediaUrl(b, sent.json().mediaId)).statusCode).toBe(200);

    await b.request('PUT', `/v1/conversations/${conversationId}/intimate-consent`, {
      granted: false,
    });
    const after = await upload(h, a, url, await testImage(), { explicit: 'true' });
    expect(after.statusCode).toBe(403);
    // Content delivered while consent was in place remains available to the recipient.
    expect((await mediaUrl(b, sent.json().mediaId)).statusCode).toBe(200);
  });

  it('does not show intimate images in store apps, even to someone who consented on the web', async () => {
    const { a, b, conversationId } = await matched({ aPlatform: 'web', bPlatform: 'web' });
    await b.request('PUT', '/v1/preferences/contact', { images: 'including_intimate' });
    await b.request('PUT', `/v1/conversations/${conversationId}/intimate-consent`, {
      granted: true,
    });
    const sent = await upload(
      h,
      a,
      `/v1/conversations/${conversationId}/images`,
      await testImage(),
      { explicit: 'true' },
    );
    const mediaId = sent.json().mediaId as string;
    const login = await h.app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'x-noodl-platform': 'android' },
      payload: {
        email: (
          await h.deps.db.query.users.findFirst({ where: (u, { eq: e }) => e(u.id, b.userId) })
        )?.email,
        password: 'correct horse battery staple',
      },
    });
    const androidB = {
      ...b,
      platform: 'android' as const,
      request: (m: string, u: string) =>
        h.app.inject({
          method: m as 'GET',
          url: u,
          headers: { authorization: `Bearer ${login.json().token}`, 'x-noodl-platform': 'android' },
        }),
    };
    const seen = await androidB.request('GET', `/v1/conversations/${conversationId}/messages`);
    expect(seen.body).not.toContain(mediaId);
    expect(seen.json().messages.at(-1).availableOnWeb).toBe(true);
    expect((await androidB.request('GET', `/v1/media/${mediaId}/url`)).statusCode).toBe(404);
  });

  it('never allows intimate consent in a friendship or chat only connection', async () => {
    const { b, conversationId } = await matched({
      intents: ['friends'],
      aPlatform: 'web',
      bPlatform: 'web',
    });
    await b.request('PUT', '/v1/preferences/contact', { images: 'including_intimate' });
    const res = await b.request('PUT', `/v1/conversations/${conversationId}/intimate-consent`, {
      granted: true,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('non_sexual_context');
  });

  it('revokes media access immediately after a block, including URLs already issued', async () => {
    const { a, b, conversationId } = await matched();
    const sent = await upload(
      h,
      a,
      `/v1/conversations/${conversationId}/images`,
      await testImage(),
    );
    const issued = (await mediaUrl(b, sent.json().mediaId)).json().url as string;
    const path = issued.replace(h.deps.config.publicApiUrl, '');
    expect((await h.app.inject({ method: 'GET', url: path })).statusCode).toBe(200);
    await a.request('POST', '/v1/blocks', { userId: b.userId });
    expect((await h.app.inject({ method: 'GET', url: path })).statusCode).toBe(404);
    expect((await mediaUrl(b, sent.json().mediaId)).statusCode).toBe(404);
  });

  it('rejects tampered and expired media URLs', async () => {
    const { a, b, conversationId } = await matched();
    const sent = await upload(
      h,
      a,
      `/v1/conversations/${conversationId}/images`,
      await testImage(),
    );
    const path = ((await mediaUrl(b, sent.json().mediaId)).json().url as string).replace(
      h.deps.config.publicApiUrl,
      '',
    );
    const outsider = await member(h);
    expect(
      (await h.app.inject({ method: 'GET', url: path.replace(b.userId, outsider.userId) }))
        .statusCode,
    ).toBe(404);
    expect(
      (await h.app.inject({ method: 'GET', url: path.replace('p=android', 'p=web') })).statusCode,
    ).toBe(404);
    const saved = h.now.value;
    h.now.value = new Date(saved.getTime() + 6 * 60_000);
    try {
      expect((await h.app.inject({ method: 'GET', url: path })).statusCode).toBe(404);
    } finally {
      h.now.value = saved;
    }
  });

  it('strips metadata from stored images', async () => {
    const original = await testImage(true);
    expect(original.includes(Buffer.from('secret-marker-123'))).toBe(true);
    const { a, conversationId } = await matched();
    await upload(h, a, `/v1/conversations/${conversationId}/images`, original);
    for (const stored of h.storage.objects.values()) {
      expect(stored.includes(Buffer.from('secret-marker-123'))).toBe(false);
      expect((await sharp(stored).metadata()).exif).toBeUndefined();
    }
  });

  it('rejects files that are not images', async () => {
    const { a, conversationId } = await matched();
    const res = await upload(
      h,
      a,
      `/v1/conversations/${conversationId}/images`,
      Buffer.from('<svg onload=alert(1)>'),
    );
    expect(res.statusCode).toBe(415);
  });
});

describe('profile photos', () => {
  it('refuses explicit profile photos and holds unchecked ones for review', async () => {
    const a = await member(h);
    h.classifier.verdict = 'explicit';
    expect((await upload(h, a, '/v1/photos', await testImage())).statusCode).toBe(400);
    h.classifier.verdict = 'unknown';
    const pending = await upload(h, a, '/v1/photos', await testImage(), { visibility: 'public' });
    expect(pending.json().status).toBe('pending_review');
    const viewer = await member(h);
    expect((await mediaUrl(viewer, pending.json().id)).statusCode).toBe(404);
    expect((await mediaUrl(a, pending.json().id)).statusCode).toBe(200);
  });

  it('respects per-photo visibility', async () => {
    const a = await member(h);
    const viewer = await member(h);
    const pub = await upload(h, a, '/v1/photos', await testImage(), { visibility: 'public' });
    const priv = await upload(h, a, '/v1/photos', await testImage(), { visibility: 'matches' });
    const profile = (await viewer.request('GET', `/v1/profiles/${a.userId}`)).json();
    expect(profile.photos.map((p: { id: string }) => p.id)).toEqual([pub.json().id]);
    expect((await mediaUrl(viewer, priv.json().id)).statusCode).toBe(404);
  });

  it('cannot be changed or deleted by anyone but the owner', async () => {
    const a = await member(h);
    const other = await member(h);
    const photo = await upload(h, a, '/v1/photos', await testImage());
    expect(
      (await other.request('PATCH', `/v1/photos/${photo.json().id}`, { visibility: 'public' }))
        .statusCode,
    ).toBe(404);
    expect((await other.request('DELETE', `/v1/photos/${photo.json().id}`)).statusCode).toBe(404);
  });
});
