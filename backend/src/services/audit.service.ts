import { RowDataPacket } from 'mysql2/promise';
import { queryRows } from '../config/database';
import { toIsoUtc } from '../utils/time';

interface AuditRow extends RowDataPacket {
  id: string;
  organization_id: string;
  actor_user_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata_json: string | null;
  ip_address: string | null;
  created_at: string;
}

export async function listAuditLogs(
  organizationId: string,
  filters: {
    entityType?: string;
    action?: string;
    page: number;
    limit: number;
  }
) {
  const where: string[] = ['a.organization_id = ?'];
  const params: unknown[] = [organizationId];

  if (filters.entityType) {
    where.push('a.entity_type = ?');
    params.push(filters.entityType);
  }
  if (filters.action) {
    where.push('a.action LIKE ?');
    params.push(`%${filters.action}%`);
  }

  const whereSql = where.join(' AND ');
  const limit = Math.min(Math.max(1, filters.limit), 100);
  const page = Math.max(1, filters.page);
  const offset = (page - 1) * limit;

  const countRows = await queryRows<RowDataPacket & { total: number }>(
    `SELECT COUNT(*) AS total FROM audit_logs a WHERE ${whereSql}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const rows = await queryRows<AuditRow>(
    `SELECT a.id, a.organization_id, a.actor_user_id,
            u.full_name AS actor_name, u.email AS actor_email,
            a.actor_role, a.action, a.entity_type, a.entity_id,
            a.metadata_json, a.ip_address, a.created_at
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.actor_user_id
     WHERE ${whereSql}
     ORDER BY a.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    items: rows.map((r) => {
      let metadata: unknown = null;
      if (r.metadata_json) {
        try {
          metadata = JSON.parse(r.metadata_json);
        } catch {
          metadata = r.metadata_json;
        }
      }
      return {
        id: r.id,
        organizationId: r.organization_id,
        actorUserId: r.actor_user_id,
        actorName: r.actor_name,
        actorEmail: r.actor_email,
        actorRole: r.actor_role,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        metadata,
        ipAddress: r.ip_address,
        createdAt: toIsoUtc(r.created_at),
      };
    }),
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
