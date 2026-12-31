import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createStaffSchema, idParamSchema, updateStaffSchema } from '../schemas';
import * as staffService from '../services/staff.service';
import { asyncHandler } from '../utils/asyncHandler';

export const staffRouter = Router();

staffRouter.use(authenticate);

staffRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const includeInactive = req.user!.role === 'ADMIN' && req.query.includeInactive === 'true';
    const items = await staffService.listStaff(req.user!.organizationId, includeInactive);
    res.json({ items });
  })
);

staffRouter.post(
  '/',
  requireRole('ADMIN'),
  validate(createStaffSchema),
  asyncHandler(async (req, res) => {
    const created = await staffService.createStaff(req.user!, req.body, req.ip);
    res.status(201).json(created);
  })
);

staffRouter.patch(
  '/:id',
  requireRole('ADMIN'),
  validate(idParamSchema, 'params'),
  validate(updateStaffSchema),
  asyncHandler(async (req, res) => {
    const updated = await staffService.updateStaff(req.user!, String(req.params.id), req.body, req.ip);
    res.json(updated);
  })
);
