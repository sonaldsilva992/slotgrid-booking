import { RowDataPacket } from 'mysql2/promise';
import { queryRows } from '../config/database';

interface OrganizationRow extends RowDataPacket {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  currency: string;
  slot_step_minutes: number;
}

export async function listPublicOrganizations() {
  const rows = await queryRows<OrganizationRow>(
    `SELECT id, name, slug, timezone, currency, slot_step_minutes
     FROM organizations
     WHERE is_active = 1
     ORDER BY name ASC`
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    timezone: r.timezone,
    currency: r.currency,
    slotStepMinutes: r.slot_step_minutes,
  }));
}
