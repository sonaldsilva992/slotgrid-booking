import crypto from 'crypto';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import {
  executeSql,
  isDuplicateEntryError,
  queryRows,
  withTransaction,
} from '../config/database';
import { AuthUser } from '../middleware/auth';
import { recordAuditLog } from '../utils/audit';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../utils/errors';
import {
  addMinutes,
  getUtcMinuteOfDay,
  parseSqlUtc,
  toIsoUtc,
  toSqlUtc,
} from '../utils/time';

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';

interface BookingDetailRow extends RowDataPacket {
  id: string;
  organization_id: string;
  service_id: string;
  service_name: string;
  service_color: string;
  staff_id: string;
  staff_name: string;
  staff_email: string;
  customer_id: string;
  customer_name: string;
  customer_email: string;
  slot_start_utc: string;
  slot_end_utc: string;
  status: BookingStatus;
  active_slot_key: number | null;
  price_cents: number;
  duration_minutes: number;
  notes: string | null;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface CountRow extends RowDataPacket {
  total: number;
}

function mapBooking(r: BookingDetailRow) {
  return {
    id: r.id,
    organizationId: r.organization_id,
    serviceId: r.service_id,
    serviceName: r.service_name,
    serviceColor: r.service_color,
    staffId: r.staff_id,
    staffName: r.staff_name,
    staffEmail: r.staff_email,
    customerId: r.customer_id,
    customerName: r.customer_name,
    customerEmail: r.customer_email,
    slotStartUtc: toIsoUtc(r.slot_start_utc),
    slotEndUtc: toIsoUtc(r.slot_end_utc),
    status: r.status,
    priceCents: r.price_cents,
    durationMinutes: r.duration_minutes,
    notes: r.notes,
    cancellationReason: r.cancellation_reason,
    cancelledAt: toIsoUtc(r.cancelled_at),
    completedAt: toIsoUtc(r.completed_at),
    createdAt: toIsoUtc(r.created_at),
    updatedAt: toIsoUtc(r.updated_at),
  };
}

const BOOKING_SELECT_SQL = `
  SELECT b.id, b.organization_id,
         b.service_id, s.name AS service_name, s.color_hex AS service_color,
         b.staff_id, st.full_name AS staff_name, st.email AS staff_email,
         b.customer_id, cu.full_name AS customer_name, cu.email AS customer_email,
         b.slot_start_utc, b.slot_end_utc, b.status, b.active_slot_key,
         b.price_cents, b.duration_minutes, b.notes, b.cancellation_reason,
         b.cancelled_at, b.completed_at, b.created_at, b.updated_at
  FROM bookings b
  INNER JOIN services s ON s.id = b.service_id AND s.organization_id = b.organization_id
  INNER JOIN users st ON st.id = b.staff_id AND st.organization_id = b.organization_id
  INNER JOIN users cu ON cu.id = b.customer_id AND cu.organization_id = b.organization_id
`;

const SORT_COLUMN_ALLOWLIST: Record<string, string> = {
  slot_start_utc: 'b.slot_start_utc',
  created_at: 'b.created_at',
  price_cents: 'b.price_cents',
  status: 'b.status',
};

/**
 * Shared ACID validation helper executed inside a transaction after acquiring
 * the staff row FOR UPDATE lock. Guarantees consistent locking order to prevent deadlocks:
 *   1. Staff user row (FOR UPDATE)
 *   2. Active bookings overlap check (FOR UPDATE)
 *   3. Active slot holds overlap check (FOR UPDATE)
 */
async function lockAndVerifySlotAvailability(
  conn: PoolConnection,
  opts: {
    organizationId: string;
    staffId: string;
    customerId: string;
    slotStart: Date;
    durationMinutes: number;
    holdId?: string | null;
    excludeBookingId?: string;
  }
): Promise<{ startSql: string; endSql: string; slotEnd: Date; nowSql: string }> {
  const now = new Date();
  const nowSql = toSqlUtc(now);
  const slotEnd = addMinutes(opts.slotStart, opts.durationMinutes);
  const startSql = toSqlUtc(opts.slotStart);
  const endSql = toSqlUtc(slotEnd);

  if (opts.slotStart.getTime() <= now.getTime()) {
    throw new BadRequestError('Cannot book or reschedule to a past time slot');
  }

  // 1. Serialize all concurrent operations for this staff member
  const staffRows = await queryRows<RowDataPacket & { id: string }>(
    `SELECT id FROM users
     WHERE id = ? AND organization_id = ? AND role = 'STAFF' AND is_active = 1
     FOR UPDATE`,
    [opts.staffId, opts.organizationId],
    conn
  );
  if (!staffRows[0]) {
    throw new NotFoundError('Active staff member not found in your organization');
  }

  // 2. Verify slot falls completely inside an active staff availability window (UTC)
  const dayOfWeek = opts.slotStart.getUTCDay();
  const startMinute = getUtcMinuteOfDay(opts.slotStart);
  const endMinute = startMinute + opts.durationMinutes;

  if (endMinute > 1440) {
    throw new BadRequestError('Slot crosses UTC midnight boundary');
  }

  const availRows = await queryRows<RowDataPacket & { id: string }>(
    `SELECT id FROM staff_availability
     WHERE organization_id = ? AND staff_id = ? AND day_of_week = ? AND is_active = 1
       AND start_minute <= ? AND end_minute >= ?
     LIMIT 1`,
    [opts.organizationId, opts.staffId, dayOfWeek, startMinute, endMinute],
    conn
  );
  if (!availRows[0]) {
    throw new BadRequestError('Selected time slot is outside the staff member’s availability window');
  }

  // 3. Check overlapping active bookings with FOR UPDATE lock
  const excludeClause = opts.excludeBookingId ? 'AND id <> ?' : '';
  const bookingParams: unknown[] = [opts.organizationId, opts.staffId, endSql, startSql];
  if (opts.excludeBookingId) bookingParams.push(opts.excludeBookingId);

  const conflictingBookings = await queryRows<RowDataPacket & { id: string; slot_start_utc: string }>(
    `SELECT id, slot_start_utc
     FROM bookings
     WHERE organization_id = ? AND staff_id = ?
       AND status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW')
       AND slot_start_utc < ? AND slot_end_utc > ?
       ${excludeClause}
     LIMIT 1
     FOR UPDATE`,
    bookingParams,
    conn
  );

  if (conflictingBookings[0]) {
    throw new ConflictError('This time slot is already booked. Please choose another slot.');
  }

  // 4. Clean expired holds for this staff member inside the locked section
  await executeSql(
    `DELETE FROM slot_holds
     WHERE organization_id = ? AND staff_id = ? AND expires_at <= ?`,
    [opts.organizationId, opts.staffId, nowSql],
    conn
  );

  // 5. Block if another customer holds an unexpired overlapping hold
  const otherHolds = await queryRows<RowDataPacket & { id: string; expires_at: string }>(
    `SELECT id, expires_at
     FROM slot_holds
     WHERE organization_id = ? AND staff_id = ?
       AND expires_at > ?
       AND slot_start_utc < ? AND slot_end_utc > ?
       AND customer_id <> ?
     LIMIT 1
     FOR UPDATE`,
    [opts.organizationId, opts.staffId, nowSql, endSql, startSql, opts.customerId],
    conn
  );

  if (otherHolds[0]) {
    const secsLeft = Math.max(
      1,
      Math.ceil((parseSqlUtc(otherHolds[0].expires_at).getTime() - now.getTime()) / 1000)
    );
    throw new ConflictError(
      `This time slot is currently held by another customer (${secsLeft}s remaining)`
    );
  }

  // 6. If a holdId was provided, ensure it belongs to this customer and matches
  if (opts.holdId) {
    const ownHolds = await queryRows<RowDataPacket & { id: string; expires_at: string }>(
      `SELECT id, expires_at FROM slot_holds
       WHERE id = ? AND organization_id = ? AND customer_id = ?
         AND staff_id = ? AND expires_at > ?
       LIMIT 1
       FOR UPDATE`,
      [opts.holdId, opts.organizationId, opts.customerId, opts.staffId, nowSql],
      conn
    );
    if (!ownHolds[0]) {
      throw new ConflictError('Your slot hold has expired or is no longer valid. Please select a slot again.');
    }
  }

  return { startSql, endSql, slotEnd, nowSql };
}

/**
 * Race-condition-free booking creation wrapped in an ACID transaction with
 * SELECT ... FOR UPDATE row locking AND the database UNIQUE composite constraint
 * (organization_id, staff_id, slot_start_utc, active_slot_key).
 */
export async function createBooking(
  actor: AuthUser,
  input: {
    serviceId: string;
    staffId: string;
    slotStartUtc: string;
    holdId?: string | null;
    customerId?: string;
    notes?: string | null;
  },
  ipAddress?: string | null
) {
  const slotStart = new Date(input.slotStartUtc);
  if (Number.isNaN(slotStart.getTime())) {
    throw new BadRequestError('Invalid slotStartUtc datetime');
  }

  const customerId = actor.role === 'ADMIN' && input.customerId ? input.customerId : actor.id;
  if (actor.role === 'CUSTOMER' && input.customerId && input.customerId !== actor.id) {
    throw new ForbiddenError('Customers may only create bookings for themselves');
  }

  return withTransaction(async (conn) => {
    // Load active service inside tenant
    const serviceRows = await queryRows<
      RowDataPacket & { id: string; duration_minutes: number; price_cents: number }
    >(
      `SELECT id, duration_minutes, price_cents
       FROM services
       WHERE id = ? AND organization_id = ? AND is_active = 1
       LIMIT 1`,
      [input.serviceId, actor.organizationId],
      conn
    );
    const service = serviceRows[0];
    if (!service) {
      throw new NotFoundError('Active service not found in your organization');
    }

    // Verify customer belongs to same tenant
    const custRows = await queryRows<RowDataPacket & { id: string }>(
      `SELECT id FROM users
       WHERE id = ? AND organization_id = ? AND is_active = 1
       LIMIT 1`,
      [customerId, actor.organizationId],
      conn
    );
    if (!custRows[0]) {
      throw new NotFoundError('Customer account not found in your organization');
    }

    const { startSql, endSql, nowSql } = await lockAndVerifySlotAvailability(conn, {
      organizationId: actor.organizationId,
      staffId: input.staffId,
      customerId,
      slotStart,
      durationMinutes: service.duration_minutes,
      holdId: input.holdId,
    });

    const bookingId = crypto.randomUUID();

    try {
      await executeSql(
        `INSERT INTO bookings (
          id, organization_id, service_id, staff_id, customer_id,
          slot_start_utc, slot_end_utc, status, active_slot_key,
          price_cents, duration_minutes, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', 1, ?, ?, ?, ?, ?)`,
        [
          bookingId,
          actor.organizationId,
          service.id,
          input.staffId,
          customerId,
          startSql,
          endSql,
          service.price_cents,
          service.duration_minutes,
          input.notes ?? null,
          nowSql,
          nowSql,
        ],
        conn
      );
    } catch (err) {
      // Final atomic safety net from UNIQUE(organization_id, staff_id, slot_start_utc, active_slot_key)
      if (isDuplicateEntryError(err)) {
        throw new ConflictError('This time slot was just booked by another customer');
      }
      throw err;
    }

    // Consume any matching hold by this customer atomically
    await executeSql(
      `DELETE FROM slot_holds
       WHERE organization_id = ? AND customer_id = ? AND staff_id = ?
         AND slot_start_utc < ? AND slot_end_utc > ?`,
      [actor.organizationId, customerId, input.staffId, endSql, startSql],
      conn
    );

    await recordAuditLog(
      {
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'BOOKING_CREATED',
        entityType: 'booking',
        entityId: bookingId,
        metadata: {
          serviceId: service.id,
          staffId: input.staffId,
          customerId,
          slotStartUtc: startSql,
          priceCents: service.price_cents,
        },
        ipAddress: ipAddress ?? null,
      },
      conn
    );

    const created = await queryRows<BookingDetailRow>(
      `${BOOKING_SELECT_SQL} WHERE b.id = ? AND b.organization_id = ?`,
      [bookingId, actor.organizationId],
      conn
    );
    return mapBooking(created[0]);
  });
}

export async function listBookings(
  actor: AuthUser,
  filters: {
    status?: BookingStatus;
    staffId?: string;
    serviceId?: string;
    customerId?: string;
    dateFrom?: string;
    dateTo?: string;
    search?: string;
    sortBy: string;
    sortDir: 'asc' | 'desc';
    page: number;
    limit: number;
  }
) {
  const where: string[] = ['b.organization_id = ?'];
  const params: unknown[] = [actor.organizationId];

  // Enforce RBAC row scoping
  if (actor.role === 'CUSTOMER') {
    where.push('b.customer_id = ?');
    params.push(actor.id);
  } else if (actor.role === 'STAFF') {
    where.push('b.staff_id = ?');
    params.push(actor.id);
  } else {
    // ADMIN can filter freely within own organization
    if (filters.staffId) {
      where.push('b.staff_id = ?');
      params.push(filters.staffId);
    }
    if (filters.customerId) {
      where.push('b.customer_id = ?');
      params.push(filters.customerId);
    }
  }

  if (filters.status) {
    where.push('b.status = ?');
    params.push(filters.status);
  }
  if (filters.serviceId) {
    where.push('b.service_id = ?');
    params.push(filters.serviceId);
  }
  if (filters.dateFrom) {
    where.push('b.slot_start_utc >= ?');
    params.push(`${filters.dateFrom} 00:00:00.000`);
  }
  if (filters.dateTo) {
    where.push('b.slot_start_utc <= ?');
    params.push(`${filters.dateTo} 23:59:59.999`);
  }
  if (filters.search) {
    const like = `%${filters.search}%`;
    where.push('(cu.full_name LIKE ? OR cu.email LIKE ? OR st.full_name LIKE ? OR s.name LIKE ? OR b.notes LIKE ?)');
    params.push(like, like, like, like, like);
  }

  const whereSql = where.join(' AND ');
  const sortCol = SORT_COLUMN_ALLOWLIST[filters.sortBy] ?? 'b.slot_start_utc';
  const sortDir = filters.sortDir === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(Math.max(1, filters.limit), 100);
  const page = Math.max(1, filters.page);
  const offset = (page - 1) * limit;

  const countRows = await queryRows<CountRow>(
    `SELECT COUNT(*) AS total
     FROM bookings b
     INNER JOIN services s ON s.id = b.service_id AND s.organization_id = b.organization_id
     INNER JOIN users st ON st.id = b.staff_id AND st.organization_id = b.organization_id
     INNER JOIN users cu ON cu.id = b.customer_id AND cu.organization_id = b.organization_id
     WHERE ${whereSql}`,
    params
  );

  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const rows = await queryRows<BookingDetailRow>(
    `${BOOKING_SELECT_SQL}
     WHERE ${whereSql}
     ORDER BY ${sortCol} ${sortDir}, b.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    items: rows.map(mapBooking),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
  };
}

export async function getBookingById(actor: AuthUser, bookingId: string) {
  const rows = await queryRows<BookingDetailRow>(
    `${BOOKING_SELECT_SQL} WHERE b.id = ? AND b.organization_id = ? LIMIT 1`,
    [bookingId, actor.organizationId]
  );
  const booking = rows[0];
  if (!booking) {
    throw new NotFoundError('Booking not found');
  }
  if (actor.role === 'CUSTOMER' && booking.customer_id !== actor.id) {
    throw new ForbiddenError('You can only view your own bookings');
  }
  if (actor.role === 'STAFF' && booking.staff_id !== actor.id) {
    throw new ForbiddenError('You can only view bookings assigned to you');
  }
  return mapBooking(booking);
}

export async function rescheduleBooking(
  actor: AuthUser,
  bookingId: string,
  input: {
    slotStartUtc: string;
    staffId?: string;
    holdId?: string | null;
    notes?: string | null;
  },
  ipAddress?: string | null
) {
  const newStart = new Date(input.slotStartUtc);
  if (Number.isNaN(newStart.getTime())) {
    throw new BadRequestError('Invalid slotStartUtc datetime');
  }

  return withTransaction(async (conn) => {
    const existingRows = await queryRows<BookingDetailRow>(
      `${BOOKING_SELECT_SQL} WHERE b.id = ? AND b.organization_id = ? FOR UPDATE`,
      [bookingId, actor.organizationId],
      conn
    );
    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundError('Booking not found');
    }

    if (actor.role === 'CUSTOMER' && existing.customer_id !== actor.id) {
      throw new ForbiddenError('You can only reschedule your own bookings');
    }
    if (actor.role === 'STAFF' && existing.staff_id !== actor.id) {
      throw new ForbiddenError('You can only reschedule bookings assigned to you');
    }
    if (existing.status === 'CANCELLED' || existing.status === 'COMPLETED' || existing.status === 'NO_SHOW') {
      throw new BadRequestError(`Cannot reschedule a booking with status ${existing.status}`);
    }

    const targetStaffId = input.staffId ?? existing.staff_id;

    const { startSql, endSql, nowSql } = await lockAndVerifySlotAvailability(conn, {
      organizationId: actor.organizationId,
      staffId: targetStaffId,
      customerId: existing.customer_id,
      slotStart: newStart,
      durationMinutes: existing.duration_minutes,
      holdId: input.holdId,
      excludeBookingId: existing.id,
    });

    try {
      await executeSql(
        `UPDATE bookings
         SET staff_id = ?, slot_start_utc = ?, slot_end_utc = ?,
             notes = ?, status = 'CONFIRMED', active_slot_key = 1, updated_at = ?
         WHERE id = ? AND organization_id = ?`,
        [
          targetStaffId,
          startSql,
          endSql,
          input.notes !== undefined ? input.notes : existing.notes,
          nowSql,
          existing.id,
          actor.organizationId,
        ],
        conn
      );
    } catch (err) {
      if (isDuplicateEntryError(err)) {
        throw new ConflictError('The requested reschedule slot is already taken');
      }
      throw err;
    }

    await executeSql(
      `DELETE FROM slot_holds
       WHERE organization_id = ? AND customer_id = ? AND staff_id = ?
         AND slot_start_utc < ? AND slot_end_utc > ?`,
      [actor.organizationId, existing.customer_id, targetStaffId, endSql, startSql],
      conn
    );

    await recordAuditLog(
      {
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'BOOKING_RESCHEDULED',
        entityType: 'booking',
        entityId: existing.id,
        metadata: {
          previousStartUtc: existing.slot_start_utc,
          newStartUtc: startSql,
          previousStaffId: existing.staff_id,
          newStaffId: targetStaffId,
        },
        ipAddress: ipAddress ?? null,
      },
      conn
    );

    const updated = await queryRows<BookingDetailRow>(
      `${BOOKING_SELECT_SQL} WHERE b.id = ? AND b.organization_id = ?`,
      [existing.id, actor.organizationId],
      conn
    );
    return mapBooking(updated[0]);
  });
}

export async function cancelBooking(
  actor: AuthUser,
  bookingId: string,
  reason?: string | null,
  ipAddress?: string | null
) {
  return withTransaction(async (conn) => {
    const rows = await queryRows<BookingDetailRow>(
      `${BOOKING_SELECT_SQL} WHERE b.id = ? AND b.organization_id = ? FOR UPDATE`,
      [bookingId, actor.organizationId],
      conn
    );
    const existing = rows[0];
    if (!existing) {
      throw new NotFoundError('Booking not found');
    }

    if (actor.role === 'CUSTOMER' && existing.customer_id !== actor.id) {
      throw new ForbiddenError('You can only cancel your own bookings');
    }
    if (actor.role === 'STAFF' && existing.staff_id !== actor.id) {
      throw new ForbiddenError('You can only cancel bookings assigned to you');
    }
    if (existing.status === 'CANCELLED') {
      throw new BadRequestError('Booking is already cancelled');
    }
    if (existing.status === 'COMPLETED') {
      throw new BadRequestError('Completed bookings cannot be cancelled');
    }

    const nowSql = toSqlUtc(new Date());

    // Setting active_slot_key = NULL frees the composite UNIQUE slot cleanly
    // while keeping the cancelled row for reporting & audit history!
    await executeSql(
      `UPDATE bookings
       SET status = 'CANCELLED', active_slot_key = NULL,
           cancellation_reason = ?, cancelled_at = ?, cancelled_by_id = ?, updated_at = ?
       WHERE id = ? AND organization_id = ?`,
      [reason ?? null, nowSql, actor.id, nowSql, bookingId, actor.organizationId],
      conn
    );

    await recordAuditLog(
      {
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'BOOKING_CANCELLED',
        entityType: 'booking',
        entityId: bookingId,
        metadata: { reason: reason ?? null, slotStartUtc: existing.slot_start_utc },
        ipAddress: ipAddress ?? null,
      },
      conn
    );

    const updated = await queryRows<BookingDetailRow>(
      `${BOOKING_SELECT_SQL} WHERE b.id = ? AND b.organization_id = ?`,
      [bookingId, actor.organizationId],
      conn
    );
    return mapBooking(updated[0]);
  });
}

export async function updateBookingStatus(
  actor: AuthUser,
  bookingId: string,
  status: 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW',
  reason?: string | null,
  ipAddress?: string | null
) {
  if (actor.role === 'CUSTOMER') {
    throw new ForbiddenError('Customers cannot change booking status directly; use cancel or reschedule');
  }

  if (status === 'CANCELLED') {
    return cancelBooking(actor, bookingId, reason, ipAddress);
  }

  return withTransaction(async (conn) => {
    const rows = await queryRows<BookingDetailRow>(
      `${BOOKING_SELECT_SQL} WHERE b.id = ? AND b.organization_id = ? FOR UPDATE`,
      [bookingId, actor.organizationId],
      conn
    );
    const existing = rows[0];
    if (!existing) {
      throw new NotFoundError('Booking not found');
    }

    if (actor.role === 'STAFF' && existing.staff_id !== actor.id) {
      throw new ForbiddenError('Staff members may only update bookings assigned to them');
    }
    if (existing.status === 'CANCELLED') {
      throw new BadRequestError('Cannot reactivate a cancelled booking; create a new booking instead');
    }

    const nowSql = toSqlUtc(new Date());
    const completedAt = status === 'COMPLETED' ? nowSql : existing.completed_at;

    await executeSql(
      `UPDATE bookings
       SET status = ?, active_slot_key = 1, completed_at = ?, updated_at = ?
       WHERE id = ? AND organization_id = ?`,
      [status, completedAt, nowSql, bookingId, actor.organizationId],
      conn
    );

    await recordAuditLog(
      {
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        actorRole: actor.role,
        action: `BOOKING_MARKED_${status}`,
        entityType: 'booking',
        entityId: bookingId,
        metadata: { previousStatus: existing.status, newStatus: status },
        ipAddress: ipAddress ?? null,
      },
      conn
    );

    const updated = await queryRows<BookingDetailRow>(
      `${BOOKING_SELECT_SQL} WHERE b.id = ? AND b.organization_id = ?`,
      [bookingId, actor.organizationId],
      conn
    );
    return mapBooking(updated[0]);
  });
}
