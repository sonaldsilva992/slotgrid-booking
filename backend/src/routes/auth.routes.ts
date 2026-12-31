import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { loginSchema, registerSchema } from '../schemas';
import * as authService from '../services/auth.service';
import { asyncHandler } from '../utils/asyncHandler';
import { clearAuthCookies, REFRESH_COOKIE_NAME, setAuthCookies } from '../utils/cookies';
import { UnauthorizedError } from '../utils/errors';

export const authRouter = Router();

authRouter.post(
  '/login',
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const result = await authService.login(req.body, req.ip);
    setAuthCookies(res, result.accessToken, result.refreshToken);
    res.json({ user: result.user });
  })
);

authRouter.post(
  '/register',
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const result = await authService.registerCustomer(req.body, req.ip);
    setAuthCookies(res, result.accessToken, result.refreshToken);
    res.status(201).json({ user: result.user });
  })
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!refreshToken) {
      throw new UnauthorizedError('Refresh token cookie missing');
    }
    const result = await authService.refreshSession(refreshToken);
    setAuthCookies(res, result.accessToken, result.refreshToken);
    res.json({ user: result.user });
  })
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    await authService.logout(refreshToken);
    clearAuthCookies(res);
    res.json({ success: true });
  })
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await authService.getCurrentUser(req.user!.id, req.user!.organizationId);
    res.json({ user });
  })
);
