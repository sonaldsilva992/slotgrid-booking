import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createAvailabilitySchema, idParamSchema, updateAvailabilitySchema } from '../schemas';
import * as availabilityService from '../services/availability.service';
import { asyncHandler } from '../utils/asyncHandler';

export const availabilityRouter = Router();

availabilityRouter.use(authenticate);

availabilityRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const requestedStaffId = typeof req.query.staffId === 'string' ? req.query.staffId : undefined;
    const effectiveStaffId = req.user!.role === 'STAFF' && !requestedStaffId ? req.user!.id : requestedStaffId;
    const items = await availabilityService.listAvailability(req.user!.organizationId, effectiveStaffId);
    res.json({ items });
  })
);

availabilityRouter.post(
  '/',
  requireRole('ADMIN', 'STAFF'),
  validate(createAvailabilitySchema),
  asyncHandler(async (req, res) => {
    const created = await availabilityService.createAvailability(req.user!, req.body, req.ip);
    res.status(201).json(created);
  })
);

availabilityRouter.patch(
  '/:id',
  requireRole('ADMIN', 'STAFF'),
  validate(idParamSchema, 'params'),
  validate(updateAvailabilitySchema),
  asyncHandler(async (req, res) => {
    const updated = await availabilityService.updateAvailability(
      req.user!,
      String(req.params.id),
      req.body,
      req.ip
    );
    res.json(updated);
  })
);

availabilityRouter.delete(
  '/:id',
  requireRole('ADMIN', 'STAFF'),
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await availabilityService.deleteAvailability(req.user!, String(req.params.id), req.ip);
    res.json(result);
  })
);
