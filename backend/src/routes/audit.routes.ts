import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { auditQuerySchema } from '../schemas';
import * as auditService from '../services/audit.service';
import { asyncHandler } from '../utils/asyncHandler';

export const auditRouter = Router();

auditRouter.use(authenticate, requireRole('ADMIN'));

auditRouter.get(
  '/',
  validate(auditQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const q = req.query as unknown as {
      entityType?: string;
      action?: string;
      page: number;
      limit: number;
    };
    const result = await auditService.listAuditLogs(req.user!.organizationId, q);
    res.json(result);
  })
);
