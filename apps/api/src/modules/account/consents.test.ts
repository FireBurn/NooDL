import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, member, type Harness } from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

describe('consent records', () => {
  it('records terms at sign-up and each later grant or withdrawal, once per change', async () => {
    const a = await member(h);
    await a.request('PUT', '/v1/location', { mode: 'nearby', geohash: 'gcpuv' });
    await a.request('PUT', '/v1/location', { mode: 'nearby', geohash: 'gcpuv' });
    await a.request('PUT', '/v1/location', { mode: 'hidden' });
    await a.request('PUT', '/v1/preferences/contact', { images: 'including_intimate' });
    await a.request('PUT', '/v1/preferences/contact', { images: 'non_explicit_only' });
    const res = (await a.request('GET', '/v1/account/consents')).json();
    expect(res.current).toMatchObject({ terms: true, location: false, intimate_images: false });
    const location = res.history.filter((r: { purpose: string }) => r.purpose === 'location');
    expect(location.map((r: { granted: boolean }) => r.granted)).toEqual([false, true]);
    expect(res.history.find((r: { purpose: string }) => r.purpose === 'terms').version).toMatch(
      /draft/,
    );
  });

  it('are included in the data export', async () => {
    const a = await member(h);
    const doc = (await a.request('GET', '/v1/account/export')).json();
    expect(doc.consents.some((c: { purpose: string }) => c.purpose === 'terms')).toBe(true);
  });
});
