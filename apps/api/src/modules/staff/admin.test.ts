import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, staffMember, type Harness } from '../../test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

describe('staff administration', () => {
  it('is only for administrators', async () => {
    const mod = await staffMember(h, ['moderator', 'senior_moderator']);
    expect((await mod.request('GET', '/staff/v1/staff')).statusCode).toBe(403);
    expect(
      (
        await mod.request('POST', '/staff/v1/staff', {
          email: 'x@noodl.test',
          displayName: 'X',
          roles: ['administrator'],
          password: 'a very long password 1',
        })
      ).statusCode,
    ).toBe(403);
  });

  it('creates staff with a one-time TOTP enrolment link and never returns secrets again', async () => {
    const admin = await staffMember(h, ['administrator']);
    const created = await admin.request('POST', '/staff/v1/staff', {
      email: 'new.moderator@noodl.test',
      displayName: 'New Moderator',
      roles: ['moderator'],
      password: 'a very long password 1',
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().totpEnrolment).toMatch(/^otpauth:\/\/totp\//);
    const list = await admin.request('GET', '/staff/v1/staff');
    expect(list.body).toContain('new.moderator@noodl.test');
    expect(list.body).not.toMatch(/totp|password|secret/i);
  });

  it('disables staff, which ends their sessions', async () => {
    const admin = await staffMember(h, ['administrator']);
    const mod = await staffMember(h, ['moderator']);
    expect((await mod.request('GET', '/staff/v1/reports')).statusCode).toBe(200);
    expect((await admin.request('POST', `/staff/v1/staff/${mod.staffId}/disable`)).statusCode).toBe(
      200,
    );
    expect((await mod.request('GET', '/staff/v1/reports')).statusCode).toBe(401);
  });

  it('changes roles, taking effect immediately', async () => {
    const admin = await staffMember(h, ['administrator']);
    const mod = await staffMember(h, ['moderator']);
    await admin.request('PUT', `/staff/v1/staff/${mod.staffId}/roles`, { roles: ['auditor'] });
    expect((await mod.request('GET', '/staff/v1/reports')).statusCode).toBe(401);
  });

  it('stops administrators locking themselves out', async () => {
    const admin = await staffMember(h, ['administrator']);
    expect(
      (
        await admin.request('PUT', `/staff/v1/staff/${admin.staffId}/roles`, {
          roles: ['moderator'],
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await admin.request('POST', `/staff/v1/staff/${admin.staffId}/disable`)).statusCode,
    ).toBe(409);
  });

  it('gives administrators no access to evidence', async () => {
    const admin = await staffMember(h, ['administrator']);
    expect((await admin.request('GET', '/staff/v1/reports')).statusCode).toBe(403);
    expect((await admin.request('GET', '/staff/v1/verification')).statusCode).toBe(403);
    expect((await admin.request('GET', '/staff/v1/media/pending')).statusCode).toBe(403);
  });
});
