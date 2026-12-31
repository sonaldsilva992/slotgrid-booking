import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { requireRole } from '../../src/middleware/auth';
import { ForbiddenError, UnauthorizedError } from '../../src/utils/errors';
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from '../../src/utils/jwt';

describe('Unit: JWT signing, verification & token hashing', () => {
  it('signs and verifies access and refresh tokens with strict type checks', () => {
    const access = signAccessToken({
      sub: 'user-1',
      orgId: 'org-1',
      orgSlug: 'apex-wellness',
      role: 'ADMIN',
      email: 'admin@apexwellness.com',
    });
    const refresh = signRefreshToken({
      sub: 'user-1',
      orgId: 'org-1',
      jti: 'rt-1',
    });

    const decodedAccess = verifyAccessToken(access);
    expect(decodedAccess.role).toBe('ADMIN');
    expect(decodedAccess.orgId).toBe('org-1');
    expect(decodedAccess.type).toBe('access');

    const decodedRefresh = verifyRefreshToken(refresh);
    expect(decodedRefresh.jti).toBe('rt-1');
    expect(decodedRefresh.type).toBe('refresh');

    // Cross-type verification must fail
    expect(() => verifyRefreshToken(access)).toThrow();
    expect(() => verifyAccessToken(refresh)).toThrow();

    // Hashing is deterministic SHA-256 hex (64 chars)
    const h1 = hashToken(refresh);
    expect(h1).toHaveLength(64);
    expect(hashToken(refresh)).toBe(h1);
  });
});

describe('Unit: RBAC middleware enforcement', () => {
  it('rejects unauthenticated requests with UnauthorizedError', () => {
    const middleware = requireRole('ADMIN');
    let received: unknown;
    middleware({} as never, {} as never, (err?: unknown) => {
      received = err;
    });
    expect(received).toBeInstanceOf(UnauthorizedError);
  });

  it('blocks CUSTOMER from ADMIN-only middleware with ForbiddenError', () => {
    const middleware = requireRole('ADMIN');
    let received: unknown;
    middleware(
      { user: { role: 'CUSTOMER' } } as never,
      {} as never,
      (err?: unknown) => {
        received = err;
      }
    );
    expect(received).toBeInstanceOf(ForbiddenError);
  });

  it('allows matching role to proceed', () => {
    const middleware = requireRole('ADMIN', 'STAFF');
    let received: unknown = 'sentinel';
    middleware(
      { user: { role: 'STAFF' } } as never,
      {} as never,
      (err?: unknown) => {
        received = err;
      }
    );
    expect(received).toBeUndefined();
  });

  it('returns 401 from protected HTTP routes when no cookie or bearer token is sent', async () => {
    const app = createApp();
    const [bookings, reports, services] = await Promise.all([
      request(app).get('/api/bookings'),
      request(app).get('/api/reports/overview'),
      request(app).post('/api/services').send({ name: 'X', durationMinutes: 30, priceCents: 100 }),
    ]);

    expect(bookings.status).toBe(401);
    expect(reports.status).toBe(401);
    expect(services.status).toBe(401);
  });
});
