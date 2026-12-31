import crypto from 'crypto';
import { DbClient, executeSql, getPool } from '../config/database';
import { UserRole } from './jwt';
import { toSqlUtc } from './time';

export interface AuditLogInput {
  organizationId: string;
  actorUserId?: string | null;
  actorRole?: UserRole | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
}

export async function recordAuditLog(
  input: AuditLogInput,
  client: DbClient = getPool()
): Promise<void> {
  await executeSql(
    `INSERT INTO audit_logs (
      id, organization_id, actor_user_id, actor_role, action,
      entity_type, entity_id, metadata_json, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      input.organizationId,
      input.actorUserId ?? null,
      input.actorRole ?? null,
      input.action,
      input.entityType,
      input.entityId ?? null,
      input.metadata ? JSON.stringify(input.metadata) : null,
      input.ipAddress ?? null,
      toSqlUtc(new Date()),
    ],
    client
  );
}
