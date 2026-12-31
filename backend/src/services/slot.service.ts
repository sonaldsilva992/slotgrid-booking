import { RowDataPacket } from 'mysql2/promise';
import { queryRows } from '../config/database';
import { AuthUser } from '../middleware/auth';
import { NotFoundError } from '../utils/errors';
import { addDays, addMinutes, parseSqlUtc, startOfUtcDay, toSqlUtc } from '../utils/time';

export type SlotStatus = 'AVAILABLE' | 'HELD_BY_ME' | 'HELD_BY_OTHER' | 'BOOKED' | 'PAST';

export interface TimeSlot {
  slotStartUtc: string;
  slotEndUtc: string;
  status: SlotStatus;
  holdId?: string;
  holdExpiresAt?: string;
}

interface OrgStepRow extends RowDataPacket {
  slot_step_minutes: number;
}

interface ServiceDurationRow extends RowDataPacket {
  id: string;
  duration_minutes: number;
  buffer_minutes: number;
  is_active: number;
}

interface StaffRow extends RowDataPacket {
  id: string;
  is_active: number;
}

interface AvailWindowRow extends RowDataPacket {
  start_minute: number;
  end_minute: number;
}

interface BusyBookingRow extends RowDataPacket {
  slot_start_utc: string;
  slot_end_utc: string;
}

interface ActiveHoldRow extends RowDataPacket {
  id: string;
  customer_id: string;
  slot_start_utc: string;
  slot_end_utc: string;
  expires_at: string;
}

export async function getAvailableSlots(
  user: AuthUser,
  params: { serviceId: string; staffId: string; date: string }
): Promise<{
  date: string;
  slotStepMinutes: number;
  serviceDurationMinutes: number;
  slots: TimeSlot[];
}> {
  const orgRows = await queryRows<OrgStepRow>(
    'SELECT slot_step_minutes FROM organizations WHERE id = ? LIMIT 1',
    [user.organizationId]
  );
  const slotStepMinutes = orgRows[0]?.slot_step_minutes ?? 30;

  const serviceRows = await queryRows<ServiceDurationRow>(
    `SELECT id, duration_minutes, buffer_minutes, is_active
     FROM services
     WHERE id = ? AND organization_id = ? AND is_active = 1
     LIMIT 1`,
    [params.serviceId, user.organizationId]
  );
  const service = serviceRows[0];
  if (!service) {
    throw new NotFoundError('Active service not found');
  }

  const staffRows = await queryRows<StaffRow>(
    `SELECT id, is_active
     FROM users
     WHERE id = ? AND organization_id = ? AND role = 'STAFF' AND is_active = 1
     LIMIT 1`,
    [params.staffId, user.organizationId]
  );
  if (!staffRows[0]) {
    throw new NotFoundError('Active staff member not found');
  }

  const dayStart = startOfUtcDay(params.date);
  const dayEnd = addDays(dayStart, 1);
  const dayOfWeek = dayStart.getUTCDay();
  const now = new Date();

  const [windows, bookings, holds] = await Promise.all([
    queryRows<AvailWindowRow>(
      `SELECT start_minute, end_minute
       FROM staff_availability
       WHERE organization_id = ? AND staff_id = ? AND day_of_week = ? AND is_active = 1
       ORDER BY start_minute ASC`,
      [user.organizationId, params.staffId, dayOfWeek]
    ),
    queryRows<BusyBookingRow>(
      `SELECT slot_start_utc, slot_end_utc
       FROM bookings
       WHERE organization_id = ? AND staff_id = ?
         AND status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW')
         AND slot_start_utc < ? AND slot_end_utc > ?`,
      [user.organizationId, params.staffId, toSqlUtc(dayEnd), toSqlUtc(dayStart)]
    ),
    queryRows<ActiveHoldRow>(
      `SELECT id, customer_id, slot_start_utc, slot_end_utc, expires_at
       FROM slot_holds
       WHERE organization_id = ? AND staff_id = ?
         AND expires_at > ?
         AND slot_start_utc < ? AND slot_end_utc > ?`,
      [user.organizationId, params.staffId, toSqlUtc(now), toSqlUtc(dayEnd), toSqlUtc(dayStart)]
    ),
  ]);

  const parsedBookings = bookings.map((b) => ({
    start: parseSqlUtc(b.slot_start_utc).getTime(),
    end: parseSqlUtc(b.slot_end_utc).getTime(),
  }));

  const parsedHolds = holds.map((h) => ({
    id: h.id,
    customerId: h.customer_id,
    start: parseSqlUtc(h.slot_start_utc).getTime(),
    end: parseSqlUtc(h.slot_end_utc).getTime(),
    expiresAt: parseSqlUtc(h.expires_at).toISOString(),
  }));

  const slots: TimeSlot[] = [];
  const totalBlock = service.duration_minutes;

  for (const w of windows) {
    for (let minute = w.start_minute; minute + totalBlock <= w.end_minute; minute += slotStepMinutes) {
      const slotStart = addMinutes(dayStart, minute);
      const slotEnd = addMinutes(slotStart, totalBlock);
      const startMs = slotStart.getTime();
      const endMs = slotEnd.getTime();

      if (endMs <= now.getTime() || startMs < now.getTime()) {
        slots.push({
          slotStartUtc: slotStart.toISOString(),
          slotEndUtc: slotEnd.toISOString(),
          status: 'PAST',
        });
        continue;
      }

      const overlapsBooking = parsedBookings.some((b) => b.start < endMs && b.end > startMs);
      if (overlapsBooking) {
        slots.push({
          slotStartUtc: slotStart.toISOString(),
          slotEndUtc: slotEnd.toISOString(),
          status: 'BOOKED',
        });
        continue;
      }

      const matchingHold = parsedHolds.find((h) => h.start < endMs && h.end > startMs);
      if (matchingHold) {
        if (matchingHold.customerId === user.id) {
          slots.push({
            slotStartUtc: slotStart.toISOString(),
            slotEndUtc: slotEnd.toISOString(),
            status: 'HELD_BY_ME',
            holdId: matchingHold.id,
            holdExpiresAt: matchingHold.expiresAt,
          });
        } else {
          slots.push({
            slotStartUtc: slotStart.toISOString(),
            slotEndUtc: slotEnd.toISOString(),
            status: 'HELD_BY_OTHER',
            holdExpiresAt: matchingHold.expiresAt,
          });
        }
        continue;
      }

      slots.push({
        slotStartUtc: slotStart.toISOString(),
        slotEndUtc: slotEnd.toISOString(),
        status: 'AVAILABLE',
      });
    }
  }

  return {
    date: params.date,
    slotStepMinutes,
    serviceDurationMinutes: service.duration_minutes,
    slots,
  };
}
