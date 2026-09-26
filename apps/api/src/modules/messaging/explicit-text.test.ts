import { afterAll, beforeAll, afterEach, describe, expect, it } from 'vitest';
import { NoTextClassifier } from '../../services/classifier.js';
import { createHarness, member, type Harness } from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});
afterEach(() => {
  h.deps.textClassifier = new NoTextClassifier();
});

const flagAll = () => {
  h.deps.textClassifier = { name: 'test', classify: async () => 'explicit' as const };
};

async function pair(intents: string[], platform: 'android' | 'ios' | 'web' = 'android') {
  const a = await member(h, { intents, platform });
  const b = await member(h, { intents, platform });
  await a.request('POST', '/v1/likes', { userId: b.userId });
  const id = (await b.request('POST', '/v1/likes', { userId: a.userId })).json()
    .conversationId as string;
  return { a, b, id };
}

describe('explicit text', () => {
  it('is delivered normally when no classifier flags it', async () => {
    const { a, b, id } = await pair(['dates']);
    await a.request('POST', `/v1/conversations/${id}/messages`, { body: 'hello' });
    expect(
      (await b.request('GET', `/v1/conversations/${id}/messages`)).json().messages[0].body,
    ).toBe('hello');
  });

  it('is held when flagged and the recipient has not allowed it; the recipient can choose to reveal it', async () => {
    const { a, b, id } = await pair(['hookups']);
    flagAll();
    const sent = (
      await a.request('POST', `/v1/conversations/${id}/messages`, { body: 'FLAGGED-TEXT' })
    ).json();
    expect(sent.notDelivered).toBe(true);
    const seen = await b.request('GET', `/v1/conversations/${id}/messages`);
    expect(seen.body).not.toContain('FLAGGED-TEXT');
    expect(seen.json().messages[0].kind).toBe('withheld');
    const revealed = await b.request('POST', `/v1/conversations/${id}/messages/${sent.id}/reveal`);
    expect(revealed.json().body).toBe('FLAGGED-TEXT');
  });

  it('is delivered when the recipient allows explicit text in a sexual connection', async () => {
    const { a, b, id } = await pair(['hookups'], 'web');
    await b.request('PUT', '/v1/preferences/contact', { explicitText: true });
    flagAll();
    await a.request('POST', `/v1/conversations/${id}/messages`, { body: 'allowed' });
    expect(
      (await b.request('GET', `/v1/conversations/${id}/messages`)).json().messages[0].body,
    ).toBe('allowed');
  });

  it('is always held in friendship-only connections, even if explicit text is allowed', async () => {
    const { a, b, id } = await pair(['friends'], 'web');
    expect(
      (await b.request('PUT', '/v1/preferences/contact', { explicitText: true })).statusCode,
    ).toBe(200);
    flagAll();
    await a.request('POST', `/v1/conversations/${id}/messages`, { body: 'not for friends' });
    expect(
      (await b.request('GET', `/v1/conversations/${id}/messages`)).json().messages[0].kind,
    ).toBe('withheld');
  });

  it('cannot be allowed from iOS, only from Android or the web', async () => {
    const { b } = await pair(['hookups'], 'ios');
    expect(
      (await b.request('PUT', '/v1/preferences/contact', { explicitText: true })).statusCode,
    ).toBe(451);
    expect(
      (await b.request('PUT', '/v1/preferences/contact', { images: 'including_intimate' }))
        .statusCode,
    ).toBe(451);
    const { b: android } = await pair(['hookups']);
    expect(
      (await android.request('PUT', '/v1/preferences/contact', { explicitText: true })).statusCode,
    ).toBe(200);
  });

  it('cannot be revealed by the sender or by outsiders', async () => {
    const { a, id } = await pair(['hookups']);
    flagAll();
    const sent = (
      await a.request('POST', `/v1/conversations/${id}/messages`, { body: 'x' })
    ).json();
    const outsider = await member(h);
    expect(
      (await a.request('POST', `/v1/conversations/${id}/messages/${sent.id}/reveal`)).statusCode,
    ).toBe(404);
    expect(
      (await outsider.request('POST', `/v1/conversations/${id}/messages/${sent.id}/reveal`))
        .statusCode,
    ).toBe(404);
  });
});
