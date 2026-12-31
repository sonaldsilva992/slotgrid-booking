import { describe, expect, it } from 'vitest';
import { splitSqlStatements } from '../../src/db/migrate';
import { createBookingSchema, createServiceSchema, registerSchema } from '../../src/schemas';
import {
  getUtcMinuteOfDay,
  hhmmToMinutes,
  minutesToHHMM,
  parseSqlUtc,
  toSqlUtc,
} from '../../src/utils/time';

describe('Unit: Time & SQL utility helpers', () => {
  it('converts between Date and UTC SQL DATETIME(3) deterministically', () => {
    const d = new Date('2026-12-31T14:30:00.000Z');
    const sql = toSqlUtc(d);
    expect(sql).toBe('2026-12-31 14:30:00.000');
    expect(parseSqlUtc(sql).toISOString()).toBe('2026-12-31T14:30:00.000Z');
    expect(getUtcMinuteOfDay(d)).toBe(870);
  });

  it('converts HH:MM strings to minutes and back', () => {
    expect(hhmmToMinutes('09:30')).toBe(570);
    expect(minutesToHHMM(570)).toBe('09:30');
    expect(hhmmToMinutes('24:00')).toBe(1440);
  });

  it('splits SQL migration files while ignoring comment lines', () => {
    const sql = `
      -- Header comment
      CREATE TABLE foo (id CHAR(36) PRIMARY KEY);
      -- Second comment
      CREATE INDEX idx_foo ON foo (id);
    `;
    const stmts = splitSqlStatements(sql);
    expect(stmts).toHaveLength(2);
    expect(stmts[0]).toContain('CREATE TABLE foo');
    expect(stmts[1]).toContain('CREATE INDEX idx_foo');
  });
});

describe('Unit: Zod validation schemas', () => {
  it('rejects weak customer registration passwords', () => {
    const res = registerSchema.safeParse({
      organizationSlug: 'apex-wellness',
      fullName: 'Test User',
      email: 'test@example.com',
      password: 'weak',
    });
    expect(res.success).toBe(false);
  });

  it('validates service creation durations and positive prices', () => {
    expect(
      createServiceSchema.safeParse({
        name: 'Bad',
        durationMinutes: 5,
        priceCents: -10,
      }).success
    ).toBe(false);

    expect(
      createServiceSchema.safeParse({
        name: 'Good Consultation',
        durationMinutes: 30,
        priceCents: 6000,
        colorHex: '#4F46E5',
      }).success
    ).toBe(true);
  });

  it('requires valid UUIDs and ISO-8601 datetime on bookings', () => {
    expect(
      createBookingSchema.safeParse({
        serviceId: 'not-a-uuid',
        staffId: '11111111-1111-4111-8111-111111111202',
        slotStartUtc: '2027-01-10T10:00:00Z',
      }).success
    ).toBe(false);

    expect(
      createBookingSchema.safeParse({
        serviceId: '11111111-1111-4111-8111-111111111301',
        staffId: '11111111-1111-4111-8111-111111111202',
        slotStartUtc: '2027-01-10T10:00:00.000Z',
      }).success
    ).toBe(true);
  });
});
