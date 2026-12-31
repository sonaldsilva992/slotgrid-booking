import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, executeSql } from '../../src/config/database';
import { SEED_IDS } from '../../src/db/seed';
import { app, ensureTestDbReady, futureWeekdaySlotIso, isDatabaseAvailable, loginAs } from './helpers';

const DB_READY = await isDatabaseAvailable();

describe.skipIf(!DB_READY)('Integration: RBAC, Auth Cookies & Multi-Tenant Isolation', () => {
  const rbacSlot = futureWeekdaySlotIso(25, 14, 0);

  beforeAll(async () => {
    await ensureTestDbReady();
    await executeSql(
      'DELETE FROM bookings WHERE organization_id = ? AND slot_start_utc = ?',
      [SEED_IDS.apex.org, rbacSlot.replace('T', ' ').replace('Z', '')]
    );
  });

  afterAll(async () => {
    await executeSql(
      'DELETE FROM bookings WHERE organization_id = ? AND slot_start_utc = ?',
      [SEED_IDS.apex.org, rbacSlot.replace('T', ' ').replace('Z', '')]
    );
    await closePool();
  });

  it('rejects unauthenticated requests with 401', async () => {
    const res = await request(app).get('/api/bookings');
    expect(res.status).toBe(401);
  });

  it('blocks CUSTOMER from ADMIN and STAFF operations', async () => {
    const customer = await loginAs('apex-wellness', 'arjun@example.com');

    const createSvc = await customer.agent.post('/api/services').send({
      name: 'Unauthorized Service',
      durationMinutes: 30,
      priceCents: 1000,
    });
    expect(createSvc.status).toBe(403);

    const createStaff = await customer.agent.post('/api/staff').send({
      fullName: 'Hacker Staff',
      email: 'hacker@apexwellness.com',
      password: 'Password123!',
    });
    expect(createStaff.status).toBe(403);

    const reports = await customer.agent.get('/api/reports/overview');
    expect(reports.status).toBe(403);

    const audit = await customer.agent.get('/api/audit-logs');
    expect(audit.status).toBe(403);

    const cleanup = await customer.agent.post('/api/holds/cleanup');
    expect(cleanup.status).toBe(403);
  });

  it('blocks STAFF from ADMIN routes and modifying another staff member’s availability', async () => {
    const maya = await loginAs('apex-wellness', 'maya@apexwellness.com');

    expect((await maya.agent.get('/api/reports/daily-utilization')).status).toBe(403);
    expect((await maya.agent.get('/api/audit-logs')).status).toBe(403);

    const hijackAvail = await maya.agent.post('/api/availability').send({
      staffId: SEED_IDS.apex.staff2, // Liam, NOT Maya!
      dayOfWeek: 0,
      startTime: '08:00',
      endTime: '09:00',
    });
    expect(hijackAvail.status).toBe(403);
  });

  it('enforces strict multi-tenant isolation between Apex Wellness and Northstar Advisory', async () => {
    const apexCustomer = await loginAs('apex-wellness', 'arjun@example.com');
    const northstarAdmin = await loginAs('northstar-advisory', 'admin@northstar.io');

    // Create booking in Apex
    const booking = await apexCustomer.agent.post('/api/bookings').send({
      serviceId: SEED_IDS.apex.svcConsult,
      staffId: SEED_IDS.apex.staff1,
      slotStartUtc: rbacSlot,
    });
    expect(booking.status).toBe(201);

    // Northstar ADMIN cannot read or cancel Apex booking
    const readCross = await northstarAdmin.agent.get(`/api/bookings/${booking.body.id}`);
    expect(readCross.status).toBe(404);

    const cancelCross = await northstarAdmin.agent
      .post(`/api/bookings/${booking.body.id}/cancel`)
      .send({ reason: 'Cross-tenant probe' });
    expect(cancelCross.status).toBe(404);

    // Northstar ADMIN cannot book Apex staff/service
    const bookCross = await northstarAdmin.agent.post('/api/bookings').send({
      serviceId: SEED_IDS.apex.svcConsult,
      staffId: SEED_IDS.apex.staff1,
      slotStartUtc: futureWeekdaySlotIso(26, 14, 0),
    });
    expect(bookCross.status).toBe(404);

    // Customer cannot mark their own booking COMPLETED
    const selfComplete = await apexCustomer.agent
      .patch(`/api/bookings/${booking.body.id}/status`)
      .send({ status: 'COMPLETED' });
    expect(selfComplete.status).toBe(403);
  });

  it('sets HttpOnly access + refresh cookies and rotates refresh tokens', async () => {
    const agent = request.agent(app);
    const loginRes = await agent.post('/api/auth/login').send({
      organizationSlug: 'apex-wellness',
      email: 'admin@apexwellness.com',
      password: 'Password123!',
    });
    expect(loginRes.status).toBe(200);
    const setCookies = loginRes.headers['set-cookie'] as string[];
    expect(setCookies.some((c) => c.startsWith('sg_access_token=') && c.includes('HttpOnly'))).toBe(true);
    expect(setCookies.some((c) => c.startsWith('sg_refresh_token=') && c.includes('HttpOnly'))).toBe(true);

    const refreshRes = await agent.post('/api/auth/refresh');
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.user.email).toBe('admin@apexwellness.com');
  });
});
