import request from 'supertest';
import { createApp } from '../../src/app';
import { queryRows } from '../../src/config/database';
import { runMigrations } from '../../src/db/migrate';
import { runSeed } from '../../src/db/seed';
import { addDays, startOfUtcDay, toUtcDateString } from '../../src/utils/time';

export const app = createApp();

export async function isDatabaseAvailable(): Promise<boolean> {
  try {
    await queryRows('SELECT 1 AS ok');
    return true;
  } catch {
    return false;
  }
}

export async function ensureTestDbReady(): Promise<void> {
  await runMigrations();
  await runSeed();
}

export async function loginAs(organizationSlug: string, email: string, password = 'Password123!') {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/login')
    .send({ organizationSlug, email, password });

  if (res.status !== 200) {
    throw new Error(`Login failed for ${email} (${organizationSlug}): ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { agent, user: res.body.user };
}

/**
 * Returns an ISO UTC slot timestamp far enough in the future on a weekday (Mon–Fri)
 * so it falls cleanly inside every seeded staff member's 10:00–17:00 UTC availability.
 */
export function futureWeekdaySlotIso(daysAhead: number, hourUtc = 12, minuteUtc = 0): string {
  let target = addDays(startOfUtcDay(toUtcDateString(new Date())), daysAhead);
  while (target.getUTCDay() === 0 || target.getUTCDay() === 6) {
    target = addDays(target, 1);
  }
  target.setUTCHours(hourUtc, minuteUtc, 0, 0);
  return target.toISOString();
}
