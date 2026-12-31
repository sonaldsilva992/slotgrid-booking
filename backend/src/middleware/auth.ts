import { NextFunction, Request, Response } from 'express';
import { RowDataPacket } from 'mysql2/promise';
import { queryRows } from '../config/database';
import { ACCESS_COOKIE_NAME } from '../utils/cookies';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';
import { UserRole, verifyAccessToken } from '../utils/jwt';

export interface AuthUser {
  id: string;
  organizationId: string;
  organizationSlug: string;
  organizationName: string;
  role: UserRole;
  email: string;
  fullName: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

interface UserLookupRow extends RowDataPacket {
  id: string;
  organization_id: string;
  org_slug: string;
  org_name: string;
  role: UserRole;
  email: string;
  full_name: string;
  is_active: number;
  org_active: number;
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token =
      req.cookies?.[ACCESS_COOKIE_NAME] ||
      (req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : undefined);

    if (!token) {
      throw new UnauthorizedError('Authentication token missing');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new UnauthorizedError('Invalid or expired authentication token');
    }

    const rows = await queryRows<UserLookupRow>(
      `SELECT u.id, u.organization_id, o.slug AS org_slug, o.name AS org_name,
              u.role, u.email, u.full_name, u.is_active, o.is_active AS org_active
       FROM users u
       INNER JOIN organizations o ON o.id = u.organization_id
       WHERE u.id = ? AND u.organization_id = ?
       LIMIT 1`,
      [payload.sub, payload.orgId]
    );

    const user = rows[0];
    if (!user || !user.is_active || !user.org_active) {
      throw new UnauthorizedError('Account is inactive or no longer exists');
    }

    req.user = {
      id: user.id,
      organizationId: user.organization_id,
      organizationSlug: user.org_slug,
      organizationName: user.org_name,
      role: user.role,
      email: user.email,
      fullName: user.full_name,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(
        new ForbiddenError(
          `Role ${req.user.role} is not authorized to access this resource`
        )
      );
      return;
    }
    next();
  };
}
