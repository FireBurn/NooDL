import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, member, type Harness } from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

const reminder = { enabled: true, intervalDays: 90, nextDueOn: '2026-12-01' };

describe('health reminders', () => {
  it('saves a reminder with a discreet default label', async () => {
    const a = await member(h);
    const res = await a.request('PUT', '/v1/health/reminder', reminder);
    expect(res.statusCode).toBe(200);
    expect((await a.request('GET', '/v1/health/reminder')).json().reminder.label).toBe(
      'Personal reminder',
    );
  });

  it('lets people choose their own interval within broad limits', async () => {
    const a = await member(h);
    expect(
      (await a.request('PUT', '/v1/health/reminder', { ...reminder, intervalDays: 2 })).statusCode,
    ).toBe(400);
    expect(
      (await a.request('PUT', '/v1/health/reminder', { ...reminder, intervalDays: 30 })).statusCode,
    ).toBe(200);
  });

  it('refuses dates in the past', async () => {
    const a = await member(h);
    expect(
      (await a.request('PUT', '/v1/health/reminder', { ...reminder, nextDueOn: '2026-01-01' }))
        .statusCode,
    ).toBe(400);
  });

  it('is private to its owner and deletable', async () => {
    const a = await member(h);
    const b = await member(h);
    await a.request('PUT', '/v1/health/reminder', { ...reminder, label: 'Clinic check' });
    expect((await b.request('GET', '/v1/health/reminder')).json().reminder).toBeNull();
    expect((await a.request('DELETE', '/v1/health/reminder')).statusCode).toBe(204);
    expect((await a.request('GET', '/v1/health/reminder')).json().reminder).toBeNull();
  });

  it('never appears in any profile or discovery response', async () => {
    const a = await member(h, { intents: ['friends'] });
    const b = await member(h, { intents: ['friends'] });
    await a.request('PUT', '/v1/health/reminder', { ...reminder, label: 'UNIQUE-HEALTH-LABEL' });
    const bodies = [
      (await b.request('GET', `/v1/profiles/${a.userId}`)).body,
      (await b.request('GET', '/v1/discovery?limit=50')).body,
      (await a.request('GET', '/v1/profile')).body,
      (await a.request('GET', '/v1/me')).body,
    ];
    for (const body of bodies) {
      expect(body).not.toContain('UNIQUE-HEALTH-LABEL');
      expect(body).not.toContain('intervalDays');
    }
  });

  it('lists vetted services for the person’s country', async () => {
    const a = await member(h);
    const services = (await a.request('GET', '/v1/health/services')).json().services;
    expect(services.length).toBeGreaterThan(0);
    for (const s of services) expect(s.url).toMatch(/^https:\/\//);
  });
});
