import crypto from 'crypto';
import { RowDataPacket } from 'mysql2/promise';
import { executeSql, queryRows, withTransaction } from '../config/database';
import { env } from '../config/env';
import { AuthUser } from '../middleware/auth';
import { recordAuditLog } from '../utils/audit';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import {
  addMinutes,
  addSeconds,
  getUtcMinuteOfDay,
  parseSqlUtc,
  toIsoUtc,
  toSqlUtc,
} from '../utils/time';

interface HoldRow extends RowDataPacket {
  id: string;
  organization_id: string;
  staff_id: string;
  service_id: string;
  customer_id: string;
  slot_start_utc: string;
  slot_end_utc: string;
  expires_at: string;
  created_at: string;
  service_name?: string;
  staff_name?: string;
}

function mapHold(r: HoldRow) {
  return {
    id: r.id,
    organizationId: r.organization_id,
    staffId: r.staff_id,
    serviceId: r.service_id,
    customerId: r.customer_id,
    serviceName: r.service_name,
    staffName: r.staff_name,
    slotStartUtc: toIsoUtc(r.slot_start_utc),
    slotEndUtc: toIsoUtc(r.slot_end_utc),
    expiresAt: toIsoUtc(r.expires_at),
    createdAt: toIsoUtc(r.created_at),
  };
}

export async function createSlotHold(
  actor: AuthUser,
  input: { serviceId: string; staffId: string; slotStartUtc: string },
  ipAddress?: string | null
) {
  const slotStart = new Date(input.slotStartUtc);
  const now = new Date();

  if (Number.isNaN(slotStart.getTime())) {
    throw new BadRequestError('Invalid slotStartUtc timestamp');
  }
  if (slotStart.getTime() <= now.getTime()) {
    throw new BadRequestError('Cannot place a hold on a past time slot');
  }

  return withTransaction(async (conn) => {
    // 1. Lock the staff member row to serialize concurrent hold/booking requests cleanly
    const staffRows = await queryRows<RowDataPacket & { id: string }>(
      `SELECT id FROM users
       WHERE id = ? AND organization_id = ? AND role = 'STAFF' AND is_active = 1
       FOR UPDATE`,
      [input.staffId, actor.organizationId],
      conn
    );
    if (!staffRows[0]) {
      throw new NotFoundError('Active staff member not found');
    }

    // 2. Verify active service within tenant
    const serviceRows = await queryRows<RowDataPacket & { id: string; duration_minutes: number }>(
      `SELECT id, duration_minutes FROM services
       WHERE id = ? AND organization_id = ? AND is_active = 1
       LIMIT 1`,
      [input.serviceId, actor.organizationId],
      conn
    );
    const service = serviceRows[0];
    if (!service) {
      throw new NotFoundError('Active service not found');
    }

    const slotEnd = addMinutes(slotStart, service.duration_minutes);
    const startSql = toSqlUtc(slotStart);
    const endSql = toSqlUtc(slotEnd);
    const nowSql = toSqlUtc(now);

    // 3. Ensure slot falls inside an active staff availability window (same UTC day)
    const dayOfWeek = slotStart.getUTCDay();
    const startMinute = getUtcMinuteOfDay(slotStart);
    const endMinute = startMinute + service.duration_minutes;

    if (endMinute > 1440) {
      throw new BadRequestError('Requested slot crosses midnight UTC boundary');
    }

    const availRows = await queryRows<RowDataPacket & { id: string }>(
      `SELECT id FROM staff_availability
       WHERE organization_id = ? AND staff_id = ? AND day_of_week = ? AND is_active = 1
         AND start_minute <= ? AND end_minute >= ?
       LIMIT 1`,
      [actor.organizationId, input.staffId, dayOfWeek, startMinute, endMinute],
      conn
    );
    if (!availRows[0]) {
      throw new BadRequestError('Selected time slot is outside the staff member’s availability');
    }

    // 4. Clean expired holds for this exact staff & window right away
    await executeSql(
      `DELETE FROM slot_holds
       WHERE organization_id = ? AND staff_id = ? AND expires_at <= ?`,
      [actor.organizationId, input.staffId, nowSql],
      conn
    );

    // 5. Check for conflicting active booking
    const conflictBookings = await queryRows<RowDataPacket & { id: string }>(
      `SELECT id FROM bookings
       WHERE organization_id = ? AND staff_id = ?
         AND status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW')
         AND slot_start_utc < ? AND slot_end_utc > ?
       LIMIT 1
       FOR UPDATE`,
      [actor.organizationId, input.staffId, endSql, startSql],
      conn
    );
    if (conflictBookings[0]) {
      throw new ConflictError('This time slot is already booked');
    }

    // 6. Check for overlapping active hold by ANOTHER user
    const otherHolds = await queryRows<HoldRow>(
      `SELECT id, customer_id, expires_at
       FROM slot_holds
       WHERE organization_id = ? AND staff_id = ?
         AND expires_at > ?
         AND slot_start_utc < ? AND slot_end_utc > ?
         AND customer_id <> ?
       LIMIT 1
       FOR UPDATE`,
      [actor.organizationId, input.staffId, nowSql, endSql, startSql, actor.id],
      conn
    );
    if (otherHolds[0]) {
      const secsLeft = Math.max(
        1,
        Math.ceil((parseSqlUtc(otherHolds[0].expires_at).getTime() - now.getTime()) / 1000)
      );
      throw new ConflictError(
        `This slot is temporarily held by another customer (${secsLeft}s remaining)`
      );
    }

    // 7. Release any previous hold by this customer so one customer doesn't hoard slots
    await executeSql(
      `DELETE FROM slot_holds
       WHERE organization_id = ? AND customer_id = ?`,
      [actor.organizationId, actor.id],
      conn
    );

    const holdId = crypto.randomUUID();
    const expiresAt = addSeconds(now, env.SLOT_HOLD_TTL_SECONDS);

    await executeSql(
      `INSERT INTO slot_holds (
        id, organization_id, staff_id, service_id, customer_id,
        slot_start_utc, slot_end_utc, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        holdId,
        actor.organizationId,
        input.staffId,
        input.serviceId,
        actor.id,
        startSql,
        endSql,
        toSqlUtc(expiresAt),
        nowSql,
      ],
      conn
    );

    await recordAuditLog(
      {
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'SLOT_HOLD_CREATED',
        entityType: 'slot_hold',
        entityId: holdId,
        metadata: { staffId: input.staffId, serviceId: input.serviceId, slotStartUtc: startSql, expiresAt: toSqlUtc(expiresAt) },
        ipAddress: ipAddress ?? null,
      },
      conn
    );

    return {
      id: holdId,
      organizationId: actor.organizationId,
      staffId: input.staffId,
      serviceId: input.serviceId,
      customerId: actor.id,
      slotStartUtc: slotStart.toISOString(),
      slotEndUtc: slotEnd.toISOString(),
      expiresAt: expiresAt.toISOString(),
      createdAt: now.toISOString(),
    };
  });
}

export async function listMyActiveHolds(actor: AuthUser) {
  const rows = await queryRows<HoldRow>(
    `SELECT h.*, s.name AS service_name, u.full_name AS staff_name
     FROM slot_holds h
     INNER JOIN services s ON s.id = h.service_id AND s.organization_id = h.organization_id
     INNER JOIN users u ON u.id = h.staff_id AND u.organization_id = h.organization_id
     WHERE h.organization_id = ? AND h.customer_id = ? AND h.expires_at > ?
     ORDER BY h.expires_at ASC`,
    [actor.organizationId, actor.id, toSqlUtc(new Date())]
  );
  return rows.map(mapHold);
}

export async function releaseSlotHold(
  actor: AuthUser,
  holdId: string,
  ipAddress?: string | null
) {
  const rows = await queryRows<HoldRow>(
    'SELECT * FROM slot_holds WHERE id = ? AND organization_id = ?',
    [holdId, actor.organizationId]
  );
  const hold = rows[0];
  if (!hold) {
    throw new NotFoundError('Slot hold not found or already expired');
  }
  if (actor.role !== 'ADMIN' && hold.customer_id !== actor.id) {
    throw new ForbiddenError('You can only release your own slot holds');
  }

  await executeSql('DELETE FROM slot_holds WHERE id = ? AND organization_id = ?', [
    holdId,
    actor.organizationId,
  ]);

  await recordAuditLog({
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    actorRole: actor.role,
    action: 'SLOT_HOLD_RELEASED',
    entityType: 'slot_hold',
    entityId: holdId,
    ipAddress: ipAddress ?? null,
  });

  return { released: true };
}

/**
 * Standard SQL cleanup query executed periodically by the background worker
 * or on-demand by an ADMIN. Returns the number of expired holds deleted.
 */
export async function cleanupExpiredHolds(organizationId?: string): Promise<number> {
  const nowSql = toSqlUtc(new Date());
  if (organizationId) {
    const res = await executeSql(
      'DELETE FROM slot_holds WHERE organization_id = ? AND expires_at <= ?',
      [organizationId, nowSql]
    );
    return res.affectedRows;
  }
  const res = await executeSql(
    'DELETE FROM slot_holds WHERE expires_at <= ?',
    [nowSql]
  );
  return res.affectedRows;
}
