import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { RowDataPacket } from 'mysql2/promise';
import { executeSql, isDuplicateEntryError, queryRows } from '../config/database';
import { env } from '../config/env';
import { AuthUser } from '../middleware/auth';
import { recordAuditLog } from '../utils/audit';
import { ConflictError, NotFoundError } from '../utils/errors';
import { toIsoUtc, toSqlUtc } from '../utils/time';

interface StaffRow extends RowDataPacket {
  id: string;
  organization_id: string;
  email: string;
  full_name: string;
  job_title: string | null;
  phone: string | null;
  is_active: number;
  created_at: string;
  availability_windows?: number;
  upcoming_bookings?: number;
}

function mapStaff(r: StaffRow) {
  return {
    id: r.id,
    organizationId: r.organization_id,
    email: r.email,
    fullName: r.full_name,
    jobTitle: r.job_title,
    phone: r.phone,
    isActive: Boolean(r.is_active),
    createdAt: toIsoUtc(r.created_at),
    availabilityWindows: Number(r.availability_windows ?? 0),
    upcomingBookings: Number(r.upcoming_bookings ?? 0),
  };
}

export async function listStaff(organizationId: string, includeInactive = false) {
  const activeClause = includeInactive ? '' : 'AND u.is_active = 1';
  const rows = await queryRows<StaffRow>(
    `SELECT u.id, u.organization_id, u.email, u.full_name, u.job_title, u.phone,
            u.is_active, u.created_at,
            COUNT(DISTINCT CASE WHEN sa.is_active = 1 THEN sa.id END) AS availability_windows,
            COUNT(DISTINCT CASE WHEN b.status IN ('PENDING', 'CONFIRMED') AND b.slot_start_utc >= ? THEN b.id END) AS upcoming_bookings
     FROM users u
     LEFT JOIN staff_availability sa
       ON sa.staff_id = u.id AND sa.organization_id = u.organization_id
     LEFT JOIN bookings b
       ON b.staff_id = u.id AND b.organization_id = u.organization_id
     WHERE u.organization_id = ? AND u.role = 'STAFF' ${activeClause}
     GROUP BY u.id, u.organization_id, u.email, u.full_name, u.job_title, u.phone, u.is_active, u.created_at
     ORDER BY u.is_active DESC, u.full_name ASC`,
    [toSqlUtc(new Date()), organizationId]
  );
  return rows.map(mapStaff);
}

export async function createStaff(
  actor: AuthUser,
  input: {
    fullName: string;
    email: string;
    password: string;
    jobTitle?: string | null;
    phone?: string | null;
  },
  ipAddress?: string | null
) {
  const id = crypto.randomUUID();
  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
  const nowSql = toSqlUtc(new Date());

  try {
    await executeSql(
      `INSERT INTO users (
        id, organization_id, email, password_hash, full_name, role,
        job_title, phone, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'STAFF', ?, ?, 1, ?, ?)`,
      [
        id,
        actor.organizationId,
        input.email.toLowerCase(),
        passwordHash,
        input.fullName,
        input.jobTitle ?? null,
        input.phone ?? null,
        nowSql,
        nowSql,
      ]
    );
  } catch (err) {
    if (isDuplicateEntryError(err)) {
      throw new ConflictError('A user with this email already exists in your organization');
    }
    throw err;
  }

  await recordAuditLog({
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    actorRole: actor.role,
    action: 'STAFF_CREATED',
    entityType: 'user',
    entityId: id,
    metadata: { email: input.email.toLowerCase(), fullName: input.fullName },
    ipAddress: ipAddress ?? null,
  });

  const rows = await queryRows<StaffRow>(
    `SELECT id, organization_id, email, full_name, job_title, phone, is_active, created_at
     FROM users WHERE id = ? AND organization_id = ?`,
    [id, actor.organizationId]
  );
  return mapStaff(rows[0]);
}

export async function updateStaff(
  actor: AuthUser,
  staffId: string,
  input: {
    fullName?: string;
    jobTitle?: string | null;
    phone?: string | null;
    isActive?: boolean;
  },
  ipAddress?: string | null
) {
  const existing = await queryRows<StaffRow>(
    `SELECT id, organization_id, email, full_name, job_title, phone, is_active, created_at
     FROM users
     WHERE id = ? AND organization_id = ? AND role = 'STAFF'`,
    [staffId, actor.organizationId]
  );
  if (!existing[0]) {
    throw new NotFoundError('Staff member not found');
  }

  const sets: string[] = [];
  const params: unknown[] = [];

  if (input.fullName !== undefined) { sets.push('full_name = ?'); params.push(input.fullName); }
  if (input.jobTitle !== undefined) { sets.push('job_title = ?'); params.push(input.jobTitle); }
  if (input.phone !== undefined) { sets.push('phone = ?'); params.push(input.phone); }
  if (input.isActive !== undefined) { sets.push('is_active = ?'); params.push(input.isActive ? 1 : 0); }

  if (sets.length > 0) {
    sets.push('updated_at = ?');
    params.push(toSqlUtc(new Date()));
    params.push(staffId, actor.organizationId);

    await executeSql(
      `UPDATE users SET ${sets.join(', ')} WHERE id = ? AND organization_id = ? AND role = 'STAFF'`,
      params
    );
  }

  await recordAuditLog({
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    actorRole: actor.role,
    action: 'STAFF_UPDATED',
    entityType: 'user',
    entityId: staffId,
    metadata: input as Record<string, unknown>,
    ipAddress: ipAddress ?? null,
  });

  const rows = await queryRows<StaffRow>(
    `SELECT id, organization_id, email, full_name, job_title, phone, is_active, created_at
     FROM users WHERE id = ? AND organization_id = ?`,
    [staffId, actor.organizationId]
  );
  return mapStaff(rows[0]);
}
