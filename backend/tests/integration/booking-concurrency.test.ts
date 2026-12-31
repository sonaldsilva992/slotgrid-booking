import { RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, executeSql, queryRows } from '../../src/config/database';
import { SEED_IDS } from '../../src/db/seed';
import { ensureTestDbReady, futureWeekdaySlotIso, isDatabaseAvailable, loginAs } from './helpers';

const DB_READY = await isDatabaseAvailable();

describe.skipIf(!DB_READY)('Integration: Concurrent Booking Race Protection & Unique Constraint', () => {
  const raceSlot = futureWeekdaySlotIso(21, 12, 0);
  const overlapSlot = futureWeekdaySlotIso(22, 12, 0);
  const overlapHalfHourLater = futureWeekdaySlotIso(22, 12, 30);
  const cancelRebookSlot = futureWeekdaySlotIso(23, 13, 0);

  beforeAll(async () => {
    await ensureTestDbReady();
    // Clean any leftovers from previous runs for our dedicated test slots
    await executeSql(
      'DELETE FROM slot_holds WHERE organization_id = ? AND slot_start_utc >= ?',
      [SEED_IDS.apex.org, raceSlot.replace('T', ' ').replace('Z', '')]
    );
    await executeSql(
      'DELETE FROM bookings WHERE organization_id = ? AND slot_start_utc IN (?, ?, ?, ?)',
      [
        SEED_IDS.apex.org,
        raceSlot.replace('T', ' ').replace('Z', ''),
        overlapSlot.replace('T', ' ').replace('Z', ''),
        overlapHalfHourLater.replace('T', ' ').replace('Z', ''),
        cancelRebookSlot.replace('T', ' ').replace('Z', ''),
      ]
    );
  });

  afterAll(async () => {
    await executeSql(
      'DELETE FROM bookings WHERE organization_id = ? AND slot_start_utc IN (?, ?, ?, ?)',
      [
        SEED_IDS.apex.org,
        raceSlot.replace('T', ' ').replace('Z', ''),
        overlapSlot.replace('T', ' ').replace('Z', ''),
        overlapHalfHourLater.replace('T', ' ').replace('Z', ''),
        cancelRebookSlot.replace('T', ' ').replace('Z', ''),
      ]
    );
    await closePool();
  });

  it('allows EXACTLY ONE winner when 10 concurrent booking requests target the same slot', async () => {
    const [c1, c2, c3] = await Promise.all([
      loginAs('apex-wellness', 'arjun@example.com'),
      loginAs('apex-wellness', 'sophia@example.com'),
      loginAs('apex-wellness', 'marcus@example.com'),
    ]);

    const clients = [c1.agent, c2.agent, c3.agent];
    const requests = Array.from({ length: 10 }, (_, idx) =>
      clients[idx % clients.length]
        .post('/api/bookings')
        .send({
          serviceId: SEED_IDS.apex.svcConsult,
          staffId: SEED_IDS.apex.staff1,
          slotStartUtc: raceSlot,
          notes: `Concurrent attempt #${idx + 1}`,
        })
    );

    const responses = await Promise.all(requests);
    const winners = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(winners).toHaveLength(1);
    expect(conflicts).toHaveLength(9);

    const dbRows = await queryRows<RowDataPacket & { cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM bookings
       WHERE organization_id = ? AND staff_id = ? AND slot_start_utc = ? AND active_slot_key = 1`,
      [SEED_IDS.apex.org, SEED_IDS.apex.staff1, raceSlot.replace('T', ' ').replace('Z', '')]
    );
    expect(Number(dbRows[0].cnt)).toBe(1);
  });

  it('blocks overlapping variable-duration bookings via SELECT ... FOR UPDATE check', async () => {
    const c1 = await loginAs('apex-wellness', 'arjun@example.com');
    const c2 = await loginAs('apex-wellness', 'sophia@example.com');

    // Book a 60-minute Physiotherapy slot at 12:00
    const res1 = await c1.agent.post('/api/bookings').send({
      serviceId: SEED_IDS.apex.svcPhysio,
      staffId: SEED_IDS.apex.staff1,
      slotStartUtc: overlapSlot,
    });
    expect(res1.status).toBe(201);

    // Try to book a 30-minute Consultation at 12:30 (overlaps 12:00–13:00!)
    const res2 = await c2.agent.post('/api/bookings').send({
      serviceId: SEED_IDS.apex.svcConsult,
      staffId: SEED_IDS.apex.staff1,
      slotStartUtc: overlapHalfHourLater,
    });
    expect(res2.status).toBe(409);
  });

  it('releases the composite UNIQUE slot when cancelled (active_slot_key = NULL) so it can be re-booked', async () => {
    const c1 = await loginAs('apex-wellness', 'arjun@example.com');
    const c2 = await loginAs('apex-wellness', 'sophia@example.com');

    const first = await c1.agent.post('/api/bookings').send({
      serviceId: SEED_IDS.apex.svcConsult,
      staffId: SEED_IDS.apex.staff1,
      slotStartUtc: cancelRebookSlot,
    });
    expect(first.status).toBe(201);

    // Cancel first booking
    const cancelled = await c1.agent
      .post(`/api/bookings/${first.body.id}/cancel`)
      .send({ reason: 'Testing slot release' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('CANCELLED');

    // Second customer books the exact same slot
    const second = await c2.agent.post('/api/bookings').send({
      serviceId: SEED_IDS.apex.svcConsult,
      staffId: SEED_IDS.apex.staff1,
      slotStartUtc: cancelRebookSlot,
    });
    expect(second.status).toBe(201);

    // Verify DB keeps both rows: one with active_slot_key = NULL, one with 1
    const rows = await queryRows<RowDataPacket & { status: string; active_slot_key: number | null }>(
      `SELECT status, active_slot_key FROM bookings
       WHERE organization_id = ? AND staff_id = ? AND slot_start_utc = ?
       ORDER BY created_at ASC`,
      [SEED_IDS.apex.org, SEED_IDS.apex.staff1, cancelRebookSlot.replace('T', ' ').replace('Z', '')]
    );
    expect(rows).toHaveLength(2);
    expect(rows.some((r) => r.status === 'CANCELLED' && r.active_slot_key === null)).toBe(true);
    expect(rows.some((r) => r.status === 'CONFIRMED' && r.active_slot_key === 1)).toBe(true);
  });
});
