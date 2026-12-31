import crypto from 'crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, executeSql } from '../../src/config/database';
import { SEED_IDS } from '../../src/db/seed';
import { addMinutes, toSqlUtc } from '../../src/utils/time';
import { ensureTestDbReady, futureWeekdaySlotIso, isDatabaseAvailable, loginAs } from './helpers';

const DB_READY = await isDatabaseAvailable();

describe.skipIf(!DB_READY)('Integration: Temporary Slot Holds & Cleanup', () => {
  const holdSlot = futureWeekdaySlotIso(28, 11, 0);

  beforeAll(async () => {
    await ensureTestDbReady();
    await executeSql('DELETE FROM slot_holds WHERE organization_id = ?', [SEED_IDS.apex.org]);
    await executeSql(
      'DELETE FROM bookings WHERE organization_id = ? AND slot_start_utc = ?',
      [SEED_IDS.apex.org, holdSlot.replace('T', ' ').replace('Z', '')]
    );
  });

  afterAll(async () => {
    await executeSql('DELETE FROM slot_holds WHERE organization_id = ?', [SEED_IDS.apex.org]);
    await executeSql(
      'DELETE FROM bookings WHERE organization_id = ? AND slot_start_utc = ?',
      [SEED_IDS.apex.org, holdSlot.replace('T', ' ').replace('Z', '')]
    );
    await closePool();
  });

  it('prevents another customer from booking a held slot and consumes hold on confirmation', async () => {
    const c1 = await loginAs('apex-wellness', 'arjun@example.com');
    const c2 = await loginAs('apex-wellness', 'sophia@example.com');

    // Customer 1 holds the slot
    const holdRes = await c1.agent.post('/api/holds').send({
      serviceId: SEED_IDS.apex.svcConsult,
      staffId: SEED_IDS.apex.staff1,
      slotStartUtc: holdSlot,
    });
    expect(holdRes.status).toBe(201);

    // Customer 2 tries to book the held slot -> 409 Conflict
    const blocked = await c2.agent.post('/api/bookings').send({
      serviceId: SEED_IDS.apex.svcConsult,
      staffId: SEED_IDS.apex.staff1,
      slotStartUtc: holdSlot,
    });
    expect(blocked.status).toBe(409);

    // Customer 1 confirms using holdId -> 201 Created
    const confirmed = await c1.agent.post('/api/bookings').send({
      serviceId: SEED_IDS.apex.svcConsult,
      staffId: SEED_IDS.apex.staff1,
      slotStartUtc: holdSlot,
      holdId: holdRes.body.id,
    });
    expect(confirmed.status).toBe(201);
  });

  it('purges expired holds via ADMIN cleanup endpoint', async () => {
    const admin = await loginAs('apex-wellness', 'admin@apexwellness.com');
    const now = new Date();
    const expiredSlotStart = new Date(futureWeekdaySlotIso(29, 15, 0));

    await executeSql(
      `INSERT INTO slot_holds (
        id, organization_id, staff_id, service_id, customer_id,
        slot_start_utc, slot_end_utc, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        SEED_IDS.apex.org,
        SEED_IDS.apex.staff1,
        SEED_IDS.apex.svcConsult,
        SEED_IDS.apex.customer2,
        toSqlUtc(expiredSlotStart),
        toSqlUtc(addMinutes(expiredSlotStart, 30)),
        toSqlUtc(addMinutes(now, -2)),
        toSqlUtc(addMinutes(now, -7)),
      ]
    );

    const res = await admin.agent.post('/api/holds/cleanup');
    expect(res.status).toBe(200);
    expect(res.body.deletedCount).toBeGreaterThanOrEqual(1);
  });
});
