import crypto from 'crypto';
import { RowDataPacket } from 'mysql2/promise';
import { executeSql, isDuplicateEntryError, queryRows } from '../config/database';
import { AuthUser } from '../middleware/auth';
import { recordAuditLog } from '../utils/audit';
import { ConflictError, NotFoundError } from '../utils/errors';
import { toIsoUtc, toSqlUtc } from '../utils/time';

interface ServiceRow extends RowDataPacket {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  duration_minutes: number;
  buffer_minutes: number;
  price_cents: number;
  color_hex: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

function mapService(r: ServiceRow) {
  return {
    id: r.id,
    organizationId: r.organization_id,
    name: r.name,
    description: r.description,
    durationMinutes: r.duration_minutes,
    bufferMinutes: r.buffer_minutes,
    priceCents: r.price_cents,
    colorHex: r.color_hex,
    isActive: Boolean(r.is_active),
    createdAt: toIsoUtc(r.created_at),
    updatedAt: toIsoUtc(r.updated_at),
  };
}

export async function listServices(organizationId: string, includeInactive = false) {
  const sql = includeInactive
    ? `SELECT * FROM services WHERE organization_id = ? ORDER BY is_active DESC, name ASC`
    : `SELECT * FROM services WHERE organization_id = ? AND is_active = 1 ORDER BY name ASC`;
  const rows = await queryRows<ServiceRow>(sql, [organizationId]);
  return rows.map(mapService);
}

export async function createService(
  actor: AuthUser,
  input: {
    name: string;
    description?: string | null;
    durationMinutes: number;
    bufferMinutes: number;
    priceCents: number;
    colorHex: string;
    isActive: boolean;
  },
  ipAddress?: string | null
) {
  const id = crypto.randomUUID();
  const nowSql = toSqlUtc(new Date());

  try {
    await executeSql(
      `INSERT INTO services (
        id, organization_id, name, description, duration_minutes,
        buffer_minutes, price_cents, color_hex, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        actor.organizationId,
        input.name,
        input.description ?? null,
        input.durationMinutes,
        input.bufferMinutes,
        input.priceCents,
        input.colorHex,
        input.isActive ? 1 : 0,
        nowSql,
        nowSql,
      ]
    );
  } catch (err) {
    if (isDuplicateEntryError(err)) {
      throw new ConflictError(`Service "${input.name}" already exists in your organization`);
    }
    throw err;
  }

  await recordAuditLog({
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    actorRole: actor.role,
    action: 'SERVICE_CREATED',
    entityType: 'service',
    entityId: id,
    metadata: { name: input.name, durationMinutes: input.durationMinutes, priceCents: input.priceCents },
    ipAddress: ipAddress ?? null,
  });

  const rows = await queryRows<ServiceRow>(
    'SELECT * FROM services WHERE id = ? AND organization_id = ?',
    [id, actor.organizationId]
  );
  return mapService(rows[0]);
}

export async function updateService(
  actor: AuthUser,
  serviceId: string,
  input: Partial<{
    name: string;
    description: string | null;
    durationMinutes: number;
    bufferMinutes: number;
    priceCents: number;
    colorHex: string;
    isActive: boolean;
  }>,
  ipAddress?: string | null
) {
  const existing = await queryRows<ServiceRow>(
    'SELECT * FROM services WHERE id = ? AND organization_id = ?',
    [serviceId, actor.organizationId]
  );
  if (!existing[0]) {
    throw new NotFoundError('Service not found');
  }

  const sets: string[] = [];
  const params: unknown[] = [];

  if (input.name !== undefined) { sets.push('name = ?'); params.push(input.name); }
  if (input.description !== undefined) { sets.push('description = ?'); params.push(input.description); }
  if (input.durationMinutes !== undefined) { sets.push('duration_minutes = ?'); params.push(input.durationMinutes); }
  if (input.bufferMinutes !== undefined) { sets.push('buffer_minutes = ?'); params.push(input.bufferMinutes); }
  if (input.priceCents !== undefined) { sets.push('price_cents = ?'); params.push(input.priceCents); }
  if (input.colorHex !== undefined) { sets.push('color_hex = ?'); params.push(input.colorHex); }
  if (input.isActive !== undefined) { sets.push('is_active = ?'); params.push(input.isActive ? 1 : 0); }

  sets.push('updated_at = ?');
  params.push(toSqlUtc(new Date()));
  params.push(serviceId, actor.organizationId);

  try {
    await executeSql(
      `UPDATE services SET ${sets.join(', ')} WHERE id = ? AND organization_id = ?`,
      params
    );
  } catch (err) {
    if (isDuplicateEntryError(err)) {
      throw new ConflictError(`Service "${input.name}" already exists in your organization`);
    }
    throw err;
  }

  await recordAuditLog({
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    actorRole: actor.role,
    action: 'SERVICE_UPDATED',
    entityType: 'service',
    entityId: serviceId,
    metadata: input as Record<string, unknown>,
    ipAddress: ipAddress ?? null,
  });

  const rows = await queryRows<ServiceRow>(
    'SELECT * FROM services WHERE id = ? AND organization_id = ?',
    [serviceId, actor.organizationId]
  );
  return mapService(rows[0]);
}

export async function deleteService(actor: AuthUser, serviceId: string, ipAddress?: string | null) {
  const existing = await queryRows<ServiceRow>(
    'SELECT * FROM services WHERE id = ? AND organization_id = ?',
    [serviceId, actor.organizationId]
  );
  if (!existing[0]) {
    throw new NotFoundError('Service not found');
  }

  // Soft-archive if bookings reference this service to preserve historical reports
  const refRows = await queryRows<RowDataPacket & { cnt: number }>(
    'SELECT COUNT(*) AS cnt FROM bookings WHERE service_id = ? AND organization_id = ?',
    [serviceId, actor.organizationId]
  );

  if (refRows[0].cnt > 0) {
    await executeSql(
      'UPDATE services SET is_active = 0, updated_at = ? WHERE id = ? AND organization_id = ?',
      [toSqlUtc(new Date()), serviceId, actor.organizationId]
    );
    await recordAuditLog({
      organizationId: actor.organizationId,
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'SERVICE_ARCHIVED',
      entityType: 'service',
      entityId: serviceId,
      metadata: { reason: 'has_existing_bookings', bookingCount: refRows[0].cnt },
      ipAddress: ipAddress ?? null,
    });
    return { deleted: false, archived: true };
  }

  await executeSql('DELETE FROM services WHERE id = ? AND organization_id = ?', [
    serviceId,
    actor.organizationId,
  ]);

  await recordAuditLog({
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    actorRole: actor.role,
    action: 'SERVICE_DELETED',
    entityType: 'service',
    entityId: serviceId,
    ipAddress: ipAddress ?? null,
  });

  return { deleted: true, archived: false };
}
