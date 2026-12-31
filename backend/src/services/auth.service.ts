import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { RowDataPacket } from 'mysql2/promise';
import { executeSql, isDuplicateEntryError, queryRows, withTransaction } from '../config/database';
import { env } from '../config/env';
import { recordAuditLog } from '../utils/audit';
import { ConflictError, NotFoundError, UnauthorizedError } from '../utils/errors';
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  UserRole,
  verifyRefreshToken,
} from '../utils/jwt';
import { addDays, toSqlUtc } from '../utils/time';

interface UserAuthRow extends RowDataPacket {
  id: string;
  organization_id: string;
  org_slug: string;
  org_name: string;
  org_currency: string;
  org_timezone: string;
  org_slot_step: number;
  org_active: number;
  email: string;
  password_hash: string;
  full_name: string;
  role: UserRole;
  job_title: string | null;
  phone: string | null;
  is_active: number;
}

interface RefreshTokenRow extends RowDataPacket {
  id: string;
  user_id: string;
  organization_id: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
}

export interface SafeUser {
  id: string;
  organizationId: string;
  organizationSlug: string;
  organizationName: string;
  currency: string;
  timezone: string;
  slotStepMinutes: number;
  email: string;
  fullName: string;
  role: UserRole;
  jobTitle: string | null;
  phone: string | null;
}

export interface AuthSessionResult {
  user: SafeUser;
  accessToken: string;
  refreshToken: string;
}

function mapSafeUser(row: UserAuthRow): SafeUser {
  return {
    id: row.id,
    organizationId: row.organization_id,
    organizationSlug: row.org_slug,
    organizationName: row.org_name,
    currency: row.org_currency,
    timezone: row.org_timezone,
    slotStepMinutes: row.org_slot_step,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    jobTitle: row.job_title,
    phone: row.phone,
  };
}

async function issueTokens(
  user: SafeUser,
  replacedByConn?: Parameters<Parameters<typeof withTransaction>[0]>[0]
): Promise<{ accessToken: string; refreshToken: string; refreshTokenId: string }> {
  const refreshTokenId = crypto.randomUUID();
  const accessToken = signAccessToken({
    sub: user.id,
    orgId: user.organizationId,
    orgSlug: user.organizationSlug,
    role: user.role,
    email: user.email,
  });
  const refreshToken = signRefreshToken({
    sub: user.id,
    orgId: user.organizationId,
    jti: refreshTokenId,
  });

  const now = new Date();
  const expiresAt = addDays(now, env.JWT_REFRESH_TTL_DAYS);

  await executeSql(
    `INSERT INTO refresh_tokens (
      id, user_id, organization_id, token_hash, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      refreshTokenId,
      user.id,
      user.organizationId,
      hashToken(refreshToken),
      toSqlUtc(expiresAt),
      toSqlUtc(now),
    ],
    replacedByConn
  );

  return { accessToken, refreshToken, refreshTokenId };
}

export async function login(
  input: { organizationSlug: string; email: string; password: string },
  ipAddress?: string | null
): Promise<AuthSessionResult> {
  const rows = await queryRows<UserAuthRow>(
    `SELECT u.id, u.organization_id, o.slug AS org_slug, o.name AS org_name,
            o.currency AS org_currency, o.timezone AS org_timezone,
            o.slot_step_minutes AS org_slot_step, o.is_active AS org_active,
            u.email, u.password_hash, u.full_name, u.role, u.job_title, u.phone, u.is_active
     FROM users u
     INNER JOIN organizations o ON o.id = u.organization_id
     WHERE o.slug = ? AND u.email = ?
     LIMIT 1`,
    [input.organizationSlug.toLowerCase(), input.email.toLowerCase()]
  );

  const row = rows[0];
  if (!row || !row.is_active || !row.org_active) {
    throw new UnauthorizedError('Invalid organization, email, or password');
  }

  const valid = await bcrypt.compare(input.password, row.password_hash);
  if (!valid) {
    throw new UnauthorizedError('Invalid organization, email, or password');
  }

  const user = mapSafeUser(row);
  const { accessToken, refreshToken } = await issueTokens(user);

  await recordAuditLog({
    organizationId: user.organizationId,
    actorUserId: user.id,
    actorRole: user.role,
    action: 'USER_LOGIN',
    entityType: 'user',
    entityId: user.id,
    ipAddress: ipAddress ?? null,
  });

  return { user, accessToken, refreshToken };
}

export async function registerCustomer(
  input: {
    organizationSlug: string;
    fullName: string;
    email: string;
    password: string;
    phone?: string;
  },
  ipAddress?: string | null
): Promise<AuthSessionResult> {
  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);

  return withTransaction(async (conn) => {
    const orgRows = await queryRows<RowDataPacket & {
      id: string;
      slug: string;
      name: string;
      currency: string;
      timezone: string;
      slot_step_minutes: number;
      is_active: number;
    }>(
      `SELECT id, slug, name, currency, timezone, slot_step_minutes, is_active
       FROM organizations
       WHERE slug = ? AND is_active = 1
       LIMIT 1`,
      [input.organizationSlug.toLowerCase()],
      conn
    );

    const org = orgRows[0];
    if (!org) {
      throw new NotFoundError('Organization not found');
    }

    const userId = crypto.randomUUID();
    const nowSql = toSqlUtc(new Date());
    const email = input.email.toLowerCase();

    try {
      await executeSql(
        `INSERT INTO users (
          id, organization_id, email, password_hash, full_name, role,
          phone, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'CUSTOMER', ?, 1, ?, ?)`,
        [userId, org.id, email, passwordHash, input.fullName, input.phone || null, nowSql, nowSql],
        conn
      );
    } catch (err) {
      if (isDuplicateEntryError(err)) {
        throw new ConflictError('An account with this email already exists in this organization');
      }
      throw err;
    }

    const user: SafeUser = {
      id: userId,
      organizationId: org.id,
      organizationSlug: org.slug,
      organizationName: org.name,
      currency: org.currency,
      timezone: org.timezone,
      slotStepMinutes: org.slot_step_minutes,
      email,
      fullName: input.fullName,
      role: 'CUSTOMER',
      jobTitle: null,
      phone: input.phone || null,
    };

    const { accessToken, refreshToken } = await issueTokens(user, conn);

    await recordAuditLog(
      {
        organizationId: org.id,
        actorUserId: userId,
        actorRole: 'CUSTOMER',
        action: 'CUSTOMER_REGISTERED',
        entityType: 'user',
        entityId: userId,
        ipAddress: ipAddress ?? null,
      },
      conn
    );

    return { user, accessToken, refreshToken };
  });
}

export async function refreshSession(rawRefreshToken: string): Promise<AuthSessionResult> {
  let payload;
  try {
    payload = verifyRefreshToken(rawRefreshToken);
  } catch {
    throw new UnauthorizedError('Invalid or expired refresh token');
  }

  const tokenHash = hashToken(rawRefreshToken);

  return withTransaction(async (conn) => {
    const rtRows = await queryRows<RefreshTokenRow>(
      `SELECT id, user_id, organization_id, token_hash, expires_at, revoked_at
       FROM refresh_tokens
       WHERE token_hash = ?
       LIMIT 1
       FOR UPDATE`,
      [tokenHash],
      conn
    );

    const stored = rtRows[0];
    if (!stored) {
      throw new UnauthorizedError('Refresh token not recognized');
    }

    if (stored.revoked_at) {
      // Reuse detection: revoke all active refresh tokens for this user
      await executeSql(
        'UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
        [toSqlUtc(new Date()), stored.user_id],
        conn
      );
      throw new UnauthorizedError('Refresh token has been revoked; please sign in again');
    }

    const now = new Date();
    const expires = new Date(`${stored.expires_at.replace(' ', 'T')}Z`);
    if (expires.getTime() <= now.getTime()) {
      throw new UnauthorizedError('Refresh token has expired');
    }

    const userRows = await queryRows<UserAuthRow>(
      `SELECT u.id, u.organization_id, o.slug AS org_slug, o.name AS org_name,
              o.currency AS org_currency, o.timezone AS org_timezone,
              o.slot_step_minutes AS org_slot_step, o.is_active AS org_active,
              u.email, u.password_hash, u.full_name, u.role, u.job_title, u.phone, u.is_active
       FROM users u
       INNER JOIN organizations o ON o.id = u.organization_id
       WHERE u.id = ? AND u.organization_id = ?
       LIMIT 1`,
      [payload.sub, payload.orgId],
      conn
    );

    const row = userRows[0];
    if (!row || !row.is_active || !row.org_active) {
      throw new UnauthorizedError('Account is no longer active');
    }

    const user = mapSafeUser(row);
    const { accessToken, refreshToken, refreshTokenId } = await issueTokens(user, conn);

    await executeSql(
      'UPDATE refresh_tokens SET revoked_at = ?, replaced_by_id = ? WHERE id = ?',
      [toSqlUtc(now), refreshTokenId, stored.id],
      conn
    );

    return { user, accessToken, refreshToken };
  });
}

export async function logout(rawRefreshToken?: string): Promise<void> {
  if (!rawRefreshToken) return;
  const tokenHash = hashToken(rawRefreshToken);
  await executeSql(
    'UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL',
    [toSqlUtc(new Date()), tokenHash]
  );
}

export async function getCurrentUser(userId: string, organizationId: string): Promise<SafeUser> {
  const rows = await queryRows<UserAuthRow>(
    `SELECT u.id, u.organization_id, o.slug AS org_slug, o.name AS org_name,
            o.currency AS org_currency, o.timezone AS org_timezone,
            o.slot_step_minutes AS org_slot_step, o.is_active AS org_active,
            u.email, u.password_hash, u.full_name, u.role, u.job_title, u.phone, u.is_active
     FROM users u
     INNER JOIN organizations o ON o.id = u.organization_id
     WHERE u.id = ? AND u.organization_id = ?
     LIMIT 1`,
    [userId, organizationId]
  );
  if (!rows[0]) {
    throw new NotFoundError('User not found');
  }
  return mapSafeUser(rows[0]);
}
