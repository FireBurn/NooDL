import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, member, type Harness } from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

function nextMessage(ws: {
  once(event: 'message', cb: (data: Buffer) => void): void;
}): Promise<unknown> {
  return new Promise((resolve) =>
    ws.once('message', (data) => resolve(JSON.parse(data.toString()))),
  );
}

describe('live updates', () => {
  it('tells a member that their conversation changed, without any content', async () => {
    const a = await member(h, { intents: ['dates'] });
    const b = await member(h, { intents: ['dates'] });
    await a.request('POST', '/v1/likes', { userId: b.userId });
    const { conversationId } = (await b.request('POST', '/v1/likes', { userId: a.userId })).json();
    const ws = await h.app.injectWS('/v1/live', {
      headers: { authorization: `Bearer ${b.token}` },
    });
    const received = nextMessage(ws);
    await a.request('POST', `/v1/conversations/${conversationId}/messages`, {
      body: 'secret text',
    });
    const event = await received;
    expect(event).toEqual({ type: 'message', conversationId });
    expect(JSON.stringify(event)).not.toContain('secret text');
    ws.terminate();
  });

  it('refuses connections without a session', async () => {
    await expect(h.app.injectWS('/v1/live')).rejects.toThrow();
  });

  it('refuses cookie sessions from origins that are not allowed', async () => {
    const web = await member(h, { platform: 'web' });
    await expect(
      h.app.injectWS('/v1/live', {
        headers: { cookie: `noodl_session=${web.token}`, origin: 'https://evil.example' },
      }),
    ).rejects.toThrow();
  });
});
