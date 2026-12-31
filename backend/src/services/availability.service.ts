import crypto from 'crypto';
import { RowDataPacket } from 'mysql2/promise';
import { executeSql, isDuplicateEntryError, queryRows, withTransaction } from '../config/database';
import { AuthUser } from '../middleware/auth';
import { recordAuditLog } from '../utils/audit';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { hhmmToMinutes, minutesToHHMM, toSqlUtc } from '../utils/time';

interface AvailabilityRow extends RowDataPacket {
  id: string;
  organization_id: string;
  staff_id: string;
  staff_name?: string;
  day_of_week: number;
  start_minute: number;
  end_minute: number;
  is_active: number;
}

function mapAvailability(r: AvailabilityRow) {
  return {
    id: r.id,
    organizationId: r.organization_id,
    staffId: r.staff_id,
    staffName: r.staff_name,
    dayOfWeek: r.day_of_week,
    startMinute: r.start_minute,
    endMinute: r.end_minute,
    startTime: minutesToHHMM(r.start_minute),
    endTime: minutesToHHMM(r.end_minute),
    isActive: Boolean(r.is_active),
  };
}

export async function listAvailability(organizationId: string, staffId?: string) {
  const params: unknown[] = [organizationId];
  let staffFilter = '';
  if (staffId) {
    staffFilter = 'AND sa.staff_id = ?';
    params.push(staffId);
  }

  const rows = await queryRows<AvailabilityRow>(
    `SELECT sa.id, sa.organization_id, sa.staff_id, u.full_name AS staff_name,
            sa.day_of_week, sa.start_minute, sa.end_minute, sa.is_active
     FROM staff_availability sa
     INNER JOIN users u ON u.id = sa.staff_id AND u.organization_id = sa.organization_id
     WHERE sa.organization_id = ? ${staffFilter}
     ORDER BY u.full_name ASC, sa.day_of_week ASC, sa.start_minute ASC`,
    params
  );

  return rows.map(mapAvailability);
}

export async function createAvailability(
  actor: AuthUser,
  input: {
    staffId?: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    isActive: boolean;
  },
  ipAddress?: string | null
) {
  const targetStaffId = actor.role === 'STAFF' ? actor.id : input.staffId;
  if (!targetStaffId) {
    throw new BadRequestError('staffId is required when creating availability as an ADMIN');
  }
  if (actor.role === 'STAFF' && input.staffId && input.staffId !== actor.id) {
    throw new ForbiddenError('Staff members may only manage their own availability');
  }

  const startMinute = hhmmToMinutes(input.startTime);
  const endMinute = hhmmToMinutes(input.endTime);
  if (endMinute <= startMinute) {
    throw new BadRequestError('End time must be after start time');
  }

  return withTransaction(async (conn) => {
    const staffRows = await queryRows<RowDataPacket & { id: string }>(
      `SELECT id FROM users
       WHERE id = ? AND organization_id = ? AND role = 'STAFF'
       FOR UPDATE`,
      [targetStaffId, actor.organizationId],
      conn
    );
    if (!staffRows[0]) {
      throw new NotFoundError('Staff member not found in your organization');
    }

    // Check overlapping availability windows on the same day
    const overlapRows = await queryRows<AvailabilityRow>(
      `SELECT id, start_minute, end_minute
       FROM staff_availability
       WHERE organization_id = ? AND staff_id = ? AND day_of_week = ? AND is_active = 1
         AND start_minute < ? AND end_minute > ?`,
      [actor.organizationId, targetStaffId, input.dayOfWeek, endMinute, startMinute],
      conn
    );
    if (overlapRows.length > 0 && input.isActive) {
      throw new ConflictError(
        `Availability window overlaps with existing ${minutesToHHMM(overlapRows[0].start_minute)}–${minutesToHHMM(overlapRows[0].end_minute)} UTC window`
      );
    }

    const id = crypto.randomUUID();
    const nowSql = toSqlUtc(new Date());

    try {
      await executeSql(
        `INSERT INTO staff_availability (
          id, organization_id, staff_id, day_of_week, start_minute, end_minute,
          is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          actor.organizationId,
          targetStaffId,
          input.dayOfWeek,
          startMinute,
          endMinute,
          input.isActive ? 1 : 0,
          nowSql,
          nowSql,
        ],
        conn
      );
    } catch (err) {
      if (isDuplicateEntryError(err)) {
        throw new ConflictError('An identical availability window already exists');
      }
      throw err;
    }

    await recordAuditLog(
      {
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'AVAILABILITY_CREATED',
        entityType: 'staff_availability',
        entityId: id,
        metadata: { staffId: targetStaffId, dayOfWeek: input.dayOfWeek, startTime: input.startTime, endTime: input.endTime },
        ipAddress: ipAddress ?? null,
      },
      conn
    );

    const rows = await queryRows<AvailabilityRow>(
      `SELECT sa.id, sa.organization_id, sa.staff_id, u.full_name AS staff_name,
              sa.day_of_week, sa.start_minute, sa.end_minute, sa.is_active
       FROM staff_availability sa
       INNER JOIN users u ON u.id = sa.staff_id AND u.organization_id = sa.organization_id
       WHERE sa.id = ? AND sa.organization_id = ?`,
      [id, actor.organizationId],
      conn
    );
    return mapAvailability(rows[0]);
  });
}

export async function updateAvailability(
  actor: AuthUser,
  id: string,
  input: {
    dayOfWeek?: number;
    startTime?: string;
    endTime?: string;
    isActive?: boolean;
  },
  ipAddress?: string | null
) {
  return withTransaction(async (conn) => {
    const existingRows = await queryRows<AvailabilityRow>(
      `SELECT * FROM staff_availability
       WHERE id = ? AND organization_id = ?
       FOR UPDATE`,
      [id, actor.organizationId],
      conn
    );
    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundError('Availability window not found');
    }

    if (actor.role === 'STAFF' && existing.staff_id !== actor.id) {
      throw new ForbiddenError('Staff members may only modify their own availability');
    }

    const dayOfWeek = input.dayOfWeek ?? existing.day_of_week;
    const startMinute = input.startTime ? hhmmToMinutes(input.startTime) : existing.start_minute;
    const endMinute = input.endTime ? hhmmToMinutes(input.endTime) : existing.end_minute;
    const isActive = input.isActive !== undefined ? input.isActive : Boolean(existing.is_active);

    if (endMinute <= startMinute) {
      throw new BadRequestError('End time must be after start time');
    }

    if (isActive) {
      const overlapRows = await queryRows<AvailabilityRow>(
        `SELECT id, start_minute, end_minute
         FROM staff_availability
         WHERE organization_id = ? AND staff_id = ? AND day_of_week = ? AND is_active = 1
           AND id <> ? AND start_minute < ? AND end_minute > ?`,
        [actor.organizationId, existing.staff_id, dayOfWeek, id, endMinute, startMinute],
        conn
      );
      if (overlapRows.length > 0) {
        throw new ConflictError(
          `Updated window overlaps with ${minutesToHHMM(overlapRows[0].start_minute)}–${minutesToHHMM(overlapRows[0].end_minute)} UTC`
        );
      }
    }

    await executeSql(
      `UPDATE staff_availability
       SET day_of_week = ?, start_minute = ?, end_minute = ?, is_active = ?, updated_at = ?
       WHERE id = ? AND organization_id = ?`,
      [dayOfWeek, startMinute, endMinute, isActive ? 1 : 0, toSqlUtc(new Date()), id, actor.organizationId],
      conn
    );

    await recordAuditLog(
      {
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'AVAILABILITY_UPDATED',
        entityType: 'staff_availability',
        entityId: id,
        metadata: { dayOfWeek, startMinute, endMinute, isActive },
        ipAddress: ipAddress ?? null,
      },
      conn
    );

    const rows = await queryRows<AvailabilityRow>(
      `SELECT sa.id, sa.organization_id, sa.staff_id, u.full_name AS staff_name,
              sa.day_of_week, sa.start_minute, sa.end_minute, sa.is_active
       FROM staff_availability sa
       INNER JOIN users u ON u.id = sa.staff_id AND u.organization_id = sa.organization_id
       WHERE sa.id = ? AND sa.organization_id = ?`,
      [id, actor.organizationId],
      conn
    );
    return mapAvailability(rows[0]);
  });
}

export async function deleteAvailability(
  actor: AuthUser,
  id: string,
  ipAddress?: string | null
) {
  const rows = await queryRows<AvailabilityRow>(
    'SELECT * FROM staff_availability WHERE id = ? AND organization_id = ?',
    [id, actor.organizationId]
  );
  const existing = rows[0];
  if (!existing) {
    throw new NotFoundError('Availability window not found');
  }
  if (actor.role === 'STAFF' && existing.staff_id !== actor.id) {
    throw new ForbiddenError('Staff members may only delete their own availability');
  }

  await executeSql('DELETE FROM staff_availability WHERE id = ? AND organization_id = ?', [
    id,
    actor.organizationId,
  ]);

  await recordAuditLog({
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    actorRole: actor.role,
    action: 'AVAILABILITY_DELETED',
    entityType: 'staff_availability',
    entityId: id,
    ipAddress: ipAddress ?? null,
  });

  return { deleted: true };
}
