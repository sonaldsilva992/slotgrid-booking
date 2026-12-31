import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool } from '../../src/config/database';
import { ensureTestDbReady, isDatabaseAvailable, loginAs } from './helpers';

const DB_READY = await isDatabaseAvailable();

describe.skipIf(!DB_READY)('Integration: SQL Reports (CTEs, JOINs, CASE WHEN) & Pagination', () => {
  beforeAll(async () => {
    await ensureTestDbReady();
  });

  afterAll(async () => {
    await closePool();
  });

  it('returns daily utilization, service performance, staff summary, and overview KPIs', async () => {
    const admin = await loginAs('apex-wellness', 'admin@apexwellness.com');

    const [overview, daily, services, staff] = await Promise.all([
      admin.agent.get('/api/reports/overview'),
      admin.agent.get('/api/reports/daily-utilization'),
      admin.agent.get('/api/reports/service-performance'),
      admin.agent.get('/api/reports/staff-summary'),
    ]);

    expect(overview.status).toBe(200);
    expect(overview.body.totalBookings).toBeGreaterThan(0);
    expect(overview.body.realizedRevenueCents).toBeGreaterThan(0);

    expect(daily.status).toBe(200);
    expect(Array.isArray(daily.body.items)).toBe(true);
    expect(daily.body.items.length).toBeGreaterThan(0);
    expect(daily.body.items[0]).toHaveProperty('utilizationPct');

    expect(services.status).toBe(200);
    expect(services.body.items.length).toBeGreaterThanOrEqual(3);

    expect(staff.status).toBe(200);
    expect(staff.body.items.length).toBeGreaterThanOrEqual(2);
  });

  it('paginates and filters bookings with LIMIT/OFFSET accurately', async () => {
    const admin = await loginAs('apex-wellness', 'admin@apexwellness.com');

    const page1 = await admin.agent.get('/api/bookings?page=1&limit=5&sortDir=asc');
    expect(page1.status).toBe(200);
    expect(page1.body.items).toHaveLength(5);
    expect(page1.body.pagination.limit).toBe(5);
    expect(page1.body.pagination.total).toBeGreaterThan(5);

    const page2 = await admin.agent.get('/api/bookings?page=2&limit=5&sortDir=asc');
    expect(page2.status).toBe(200);
    expect(page2.body.items.length).toBeGreaterThan(0);
    expect(page2.body.items[0].id).not.toBe(page1.body.items[0].id);

    const cancelledOnly = await admin.agent.get('/api/bookings?status=CANCELLED');
    expect(cancelledOnly.status).toBe(200);
    expect(cancelledOnly.body.items.every((b: { status: string }) => b.status === 'CANCELLED')).toBe(true);
  });
});
