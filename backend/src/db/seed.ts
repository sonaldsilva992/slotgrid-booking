import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { RowDataPacket } from 'mysql2/promise';
import { closePool, executeSql, queryRows, withTransaction } from '../config/database';
import { env } from '../config/env';
import { addDays, addMinutes, startOfUtcDay, toSqlUtc, toUtcDateString } from '../utils/time';

/**
 * Deterministic UUIDs keep the seed script idempotent and predictable for docs/tests.
 */
export const SEED_IDS = {
  apex: {
    org: '11111111-1111-4111-8111-111111111101',
    admin: '11111111-1111-4111-8111-111111111201',
    staff1: '11111111-1111-4111-8111-111111111202',
    staff2: '11111111-1111-4111-8111-111111111203',
    customer1: '11111111-1111-4111-8111-111111111204',
    customer2: '11111111-1111-4111-8111-111111111205',
    customer3: '11111111-1111-4111-8111-111111111206',
    svcPhysio: '11111111-1111-4111-8111-111111111301',
    svcMassage: '11111111-1111-4111-8111-111111111302',
    svcConsult: '11111111-1111-4111-8111-111111111303',
  },
  northstar: {
    org: '22222222-2222-4222-8222-222222222101',
    admin: '22222222-2222-4222-8222-222222222201',
    staff1: '22222222-2222-4222-8222-222222222202',
    customer1: '22222222-2222-4222-8222-222222222203',
    svcStrategy: '22222222-2222-4222-8222-222222222301',
    svcTax: '22222222-2222-4222-8222-222222222302',
  },
};

const DEMO_PASSWORD = 'Password123!';

interface CountRow extends RowDataPacket {
  cnt: number;
}

export async function runSeed(): Promise<void> {
  const existingOrgs = await queryRows<CountRow>(
    'SELECT COUNT(*) AS cnt FROM organizations WHERE id IN (?, ?)',
    [SEED_IDS.apex.org, SEED_IDS.northstar.org]
  );

  if (existingOrgs[0].cnt >= 2) {
    console.log('[seed] Demo organizations already exist — skipping seed.');
    return;
  }

  console.log('[seed] Seeding multi-tenant demo data...');
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, env.BCRYPT_ROUNDS);
  const now = new Date();
  const nowSql = toSqlUtc(now);
  const todayUtc = startOfUtcDay(toUtcDateString(now));

  await withTransaction(async (conn) => {
    // 1. Organizations
    await executeSql(
      `INSERT INTO organizations (id, name, slug, timezone, currency, slot_step_minutes, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?), (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        SEED_IDS.apex.org, 'Apex Wellness Studio', 'apex-wellness', 'UTC', 'USD', 30, nowSql, nowSql,
        SEED_IDS.northstar.org, 'Northstar Advisory', 'northstar-advisory', 'UTC', 'USD', 30, nowSql, nowSql,
      ],
      conn
    );

    // 2. Users across both tenants
    const users = [
      // Apex Wellness
      [SEED_IDS.apex.admin, SEED_IDS.apex.org, 'admin@apexwellness.com', 'Elena Vance', 'ADMIN', 'Studio Director', '+1-555-0101'],
      [SEED_IDS.apex.staff1, SEED_IDS.apex.org, 'maya@apexwellness.com', 'Dr. Maya Patel', 'STAFF', 'Senior Physiotherapist', '+1-555-0102'],
      [SEED_IDS.apex.staff2, SEED_IDS.apex.org, 'liam@apexwellness.com', 'Liam O’Connor', 'STAFF', 'Sports Recovery Specialist', '+1-555-0103'],
      [SEED_IDS.apex.customer1, SEED_IDS.apex.org, 'arjun@example.com', 'Arjun Mehta', 'CUSTOMER', null, '+1-555-0110'],
      [SEED_IDS.apex.customer2, SEED_IDS.apex.org, 'sophia@example.com', 'Sophia Chen', 'CUSTOMER', null, '+1-555-0111'],
      [SEED_IDS.apex.customer3, SEED_IDS.apex.org, 'marcus@example.com', 'Marcus Reid', 'CUSTOMER', null, '+1-555-0112'],
      // Northstar Advisory
      [SEED_IDS.northstar.admin, SEED_IDS.northstar.org, 'admin@northstar.io', 'Clara Brooks', 'ADMIN', 'Managing Partner', '+1-555-0201'],
      [SEED_IDS.northstar.staff1, SEED_IDS.northstar.org, 'david@northstar.io', 'David Kim', 'STAFF', 'Principal Advisor', '+1-555-0202'],
      [SEED_IDS.northstar.customer1, SEED_IDS.northstar.org, 'nina@example.com', 'Nina Foster', 'CUSTOMER', null, '+1-555-0210'],
    ];

    for (const [id, orgId, email, fullName, role, jobTitle, phone] of users) {
      await executeSql(
        `INSERT INTO users (id, organization_id, email, password_hash, full_name, role, job_title, phone, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [id, orgId, email, passwordHash, fullName, role, jobTitle, phone, nowSql, nowSql],
        conn
      );
    }

    // 3. Services
    const services = [
      [SEED_IDS.apex.svcPhysio, SEED_IDS.apex.org, 'Physiotherapy Assessment', 'Comprehensive 60-minute musculoskeletal evaluation and recovery roadmap.', 60, 0, 12000, '#4F46E5'],
      [SEED_IDS.apex.svcMassage, SEED_IDS.apex.org, 'Deep Tissue Recovery', 'Targeted therapeutic bodywork to relieve tension and accelerate muscle recovery.', 45, 0, 9500, '#0D9488'],
      [SEED_IDS.apex.svcConsult, SEED_IDS.apex.org, 'Wellness Consultation', 'Focused 30-minute intake session covering mobility goals and care planning.', 30, 0, 6000, '#7C3AED'],
      [SEED_IDS.northstar.svcStrategy, SEED_IDS.northstar.org, 'Strategy Review Session', 'Executive 60-minute roadmap alignment and quarterly KPI review.', 60, 0, 25000, '#2563EB'],
      [SEED_IDS.northstar.svcTax, SEED_IDS.northstar.org, 'Tax Optimization Brief', 'Focused 30-minute entity structure and tax compliance briefing.', 30, 0, 15000, '#059669'],
    ];

    for (const [id, orgId, name, desc, duration, buffer, price, color] of services) {
      await executeSql(
        `INSERT INTO services (id, organization_id, name, description, duration_minutes, buffer_minutes, price_cents, color_hex, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [id, orgId, name, desc, duration, buffer, price, color, nowSql, nowSql],
        conn
      );
    }

    // 4. Staff weekly availability (UTC minutes: 09:00 = 540, 17:00 = 1020, etc.)
    // Mon–Sat for Maya, Mon–Fri for Liam, Mon–Fri for David
    const availabilityEntries: Array<[string, string, number, number, number]> = [];
    for (const dow of [0, 1, 2, 3, 4, 5, 6]) {
      if (dow >= 1 && dow <= 6) {
        availabilityEntries.push([SEED_IDS.apex.org, SEED_IDS.apex.staff1, dow, 540, 1020]);
      }
      if (dow === 0) {
        availabilityEntries.push([SEED_IDS.apex.org, SEED_IDS.apex.staff1, dow, 600, 900]);
      }
      if (dow >= 1 && dow <= 5) {
        availabilityEntries.push([SEED_IDS.apex.org, SEED_IDS.apex.staff2, dow, 600, 1080]);
        availabilityEntries.push([SEED_IDS.northstar.org, SEED_IDS.northstar.staff1, dow, 540, 1020]);
      }
    }

    for (const [orgId, staffId, dow, startMin, endMin] of availabilityEntries) {
      await executeSql(
        `INSERT INTO staff_availability (id, organization_id, staff_id, day_of_week, start_minute, end_minute, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [crypto.randomUUID(), orgId, staffId, dow, startMin, endMin, nowSql, nowSql],
        conn
      );
    }

    // 5. Realistic bookings across the last 7 days, today, and next 5 days
    type SeedBooking = {
      orgId: string;
      serviceId: string;
      staffId: string;
      customerId: string;
      dayOffset: number;
      hourUtc: number;
      minuteUtc: number;
      duration: number;
      priceCents: number;
      status: 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW' | 'PENDING';
      notes?: string;
      cancelReason?: string;
    };

    const seedBookings: SeedBooking[] = [
      // Apex Wellness historical + current + upcoming
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcPhysio, staffId: SEED_IDS.apex.staff1, customerId: SEED_IDS.apex.customer1, dayOffset: -6, hourUtc: 9, minuteUtc: 0, duration: 60, priceCents: 12000, status: 'COMPLETED', notes: 'Right knee mobility follow-up' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcMassage, staffId: SEED_IDS.apex.staff2, customerId: SEED_IDS.apex.customer2, dayOffset: -6, hourUtc: 11, minuteUtc: 0, duration: 45, priceCents: 9500, status: 'COMPLETED', notes: 'Upper back tension' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcConsult, staffId: SEED_IDS.apex.staff1, customerId: SEED_IDS.apex.customer3, dayOffset: -5, hourUtc: 10, minuteUtc: 0, duration: 30, priceCents: 6000, status: 'COMPLETED' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcPhysio, staffId: SEED_IDS.apex.staff1, customerId: SEED_IDS.apex.customer2, dayOffset: -5, hourUtc: 13, minuteUtc: 0, duration: 60, priceCents: 12000, status: 'CANCELLED', cancelReason: 'Travel conflict' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcPhysio, staffId: SEED_IDS.apex.staff1, customerId: SEED_IDS.apex.customer1, dayOffset: -4, hourUtc: 9, minuteUtc: 30, duration: 60, priceCents: 12000, status: 'COMPLETED' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcMassage, staffId: SEED_IDS.apex.staff2, customerId: SEED_IDS.apex.customer3, dayOffset: -4, hourUtc: 14, minuteUtc: 0, duration: 45, priceCents: 9500, status: 'NO_SHOW' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcConsult, staffId: SEED_IDS.apex.staff2, customerId: SEED_IDS.apex.customer1, dayOffset: -3, hourUtc: 10, minuteUtc: 30, duration: 30, priceCents: 6000, status: 'COMPLETED' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcPhysio, staffId: SEED_IDS.apex.staff1, customerId: SEED_IDS.apex.customer2, dayOffset: -3, hourUtc: 11, minuteUtc: 0, duration: 60, priceCents: 12000, status: 'COMPLETED' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcMassage, staffId: SEED_IDS.apex.staff2, customerId: SEED_IDS.apex.customer2, dayOffset: -2, hourUtc: 12, minuteUtc: 0, duration: 45, priceCents: 9500, status: 'COMPLETED' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcPhysio, staffId: SEED_IDS.apex.staff1, customerId: SEED_IDS.apex.customer3, dayOffset: -2, hourUtc: 15, minuteUtc: 0, duration: 60, priceCents: 12000, status: 'CANCELLED', cancelReason: 'Rescheduled for next week' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcConsult, staffId: SEED_IDS.apex.staff1, customerId: SEED_IDS.apex.customer1, dayOffset: -1, hourUtc: 10, minuteUtc: 0, duration: 30, priceCents: 6000, status: 'COMPLETED' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcMassage, staffId: SEED_IDS.apex.staff2, customerId: SEED_IDS.apex.customer1, dayOffset: -1, hourUtc: 13, minuteUtc: 0, duration: 45, priceCents: 9500, status: 'COMPLETED' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcPhysio, staffId: SEED_IDS.apex.staff1, customerId: SEED_IDS.apex.customer2, dayOffset: 0, hourUtc: 11, minuteUtc: 0, duration: 60, priceCents: 12000, status: 'CONFIRMED', notes: 'Post-marathon check-in' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcConsult, staffId: SEED_IDS.apex.staff1, customerId: SEED_IDS.apex.customer3, dayOffset: 1, hourUtc: 10, minuteUtc: 0, duration: 30, priceCents: 6000, status: 'CONFIRMED', notes: 'New shoulder exercise plan' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcPhysio, staffId: SEED_IDS.apex.staff1, customerId: SEED_IDS.apex.customer1, dayOffset: 2, hourUtc: 14, minuteUtc: 0, duration: 60, priceCents: 12000, status: 'CONFIRMED' },
      { orgId: SEED_IDS.apex.org, serviceId: SEED_IDS.apex.svcMassage, staffId: SEED_IDS.apex.staff2, customerId: SEED_IDS.apex.customer2, dayOffset: 3, hourUtc: 11, minuteUtc: 30, duration: 45, priceCents: 9500, status: 'PENDING' },
      // Northstar Advisory (separate tenant)
      { orgId: SEED_IDS.northstar.org, serviceId: SEED_IDS.northstar.svcStrategy, staffId: SEED_IDS.northstar.staff1, customerId: SEED_IDS.northstar.customer1, dayOffset: -3, hourUtc: 10, minuteUtc: 0, duration: 60, priceCents: 25000, status: 'COMPLETED', notes: 'Q4 growth roadmap' },
      { orgId: SEED_IDS.northstar.org, serviceId: SEED_IDS.northstar.svcTax, staffId: SEED_IDS.northstar.staff1, customerId: SEED_IDS.northstar.customer1, dayOffset: -1, hourUtc: 14, minuteUtc: 0, duration: 30, priceCents: 15000, status: 'CANCELLED', cancelReason: 'Waiting on audit packet' },
      { orgId: SEED_IDS.northstar.org, serviceId: SEED_IDS.northstar.svcStrategy, staffId: SEED_IDS.northstar.staff1, customerId: SEED_IDS.northstar.customer1, dayOffset: 2, hourUtc: 11, minuteUtc: 0, duration: 60, priceCents: 25000, status: 'CONFIRMED', notes: 'Annual planning kickoff' },
    ];

    for (const b of seedBookings) {
      const slotStart = addMinutes(addDays(todayUtc, b.dayOffset), b.hourUtc * 60 + b.minuteUtc);
      const slotEnd = addMinutes(slotStart, b.duration);
      const isCancelled = b.status === 'CANCELLED';
      const activeKey = isCancelled ? null : 1;
      const id = crypto.randomUUID();

      await executeSql(
        `INSERT INTO bookings (
          id, organization_id, service_id, staff_id, customer_id,
          slot_start_utc, slot_end_utc, status, active_slot_key,
          price_cents, duration_minutes, notes, cancellation_reason,
          cancelled_at, cancelled_by_id, completed_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, b.orgId, b.serviceId, b.staffId, b.customerId,
          toSqlUtc(slotStart), toSqlUtc(slotEnd), b.status, activeKey,
          b.priceCents, b.duration, b.notes ?? null, b.cancelReason ?? null,
          isCancelled ? nowSql : null,
          isCancelled ? b.customerId : null,
          b.status === 'COMPLETED' ? toSqlUtc(slotEnd) : null,
          nowSql, nowSql,
        ],
        conn
      );

      // Add a matching audit entry
      await executeSql(
        `INSERT INTO audit_logs (
          id, organization_id, actor_user_id, actor_role, action,
          entity_type, entity_id, metadata_json, ip_address, created_at
        ) VALUES (?, ?, ?, 'CUSTOMER', 'BOOKING_SEEDED', 'booking', ?, ?, '127.0.0.1', ?)`,
        [
          crypto.randomUUID(),
          b.orgId,
          b.customerId,
          id,
          JSON.stringify({ status: b.status, slotStartUtc: toSqlUtc(slotStart) }),
          nowSql,
        ],
        conn
      );
    }

    // 6. One expired slot hold to showcase cleanup query immediately
    const expiredStart = addMinutes(addDays(todayUtc, 1), 15 * 60);
    await executeSql(
      `INSERT INTO slot_holds (
        id, organization_id, staff_id, service_id, customer_id,
        slot_start_utc, slot_end_utc, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        SEED_IDS.apex.org,
        SEED_IDS.apex.staff1,
        SEED_IDS.apex.svcConsult,
        SEED_IDS.apex.customer3,
        toSqlUtc(expiredStart),
        toSqlUtc(addMinutes(expiredStart, 30)),
        toSqlUtc(addMinutes(now, -5)),
        toSqlUtc(addMinutes(now, -10)),
      ],
      conn
    );
  });

  console.log('[seed] Seed completed successfully.');
  console.log('[seed] Demo password for all seeded users: Password123!');
  console.log('[seed] Org 1 (apex-wellness): admin@apexwellness.com | maya@apexwellness.com | arjun@example.com');
  console.log('[seed] Org 2 (northstar-advisory): admin@northstar.io | david@northstar.io | nina@example.com');
}

if (require.main === module) {
  runSeed()
    .then(async () => {
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[seed] Failed:', err);
      await closePool();
      process.exit(1);
    });
}
