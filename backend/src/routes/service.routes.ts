import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createServiceSchema, idParamSchema, updateServiceSchema } from '../schemas';
import * as serviceService from '../services/service.service';
import { asyncHandler } from '../utils/asyncHandler';

export const serviceRouter = Router();

serviceRouter.use(authenticate);

serviceRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const includeInactive = req.user!.role === 'ADMIN' && req.query.includeInactive === 'true';
    const items = await serviceService.listServices(req.user!.organizationId, includeInactive);
    res.json({ items });
  })
);

serviceRouter.post(
  '/',
  requireRole('ADMIN'),
  validate(createServiceSchema),
  asyncHandler(async (req, res) => {
    const created = await serviceService.createService(req.user!, req.body, req.ip);
    res.status(201).json(created);
  })
);

serviceRouter.patch(
  '/:id',
  requireRole('ADMIN'),
  validate(idParamSchema, 'params'),
  validate(updateServiceSchema),
  asyncHandler(async (req, res) => {
    const updated = await serviceService.updateService(req.user!, String(req.params.id), req.body, req.ip);
    res.json(updated);
  })
);

serviceRouter.delete(
  '/:id',
  requireRole('ADMIN'),
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await serviceService.deleteService(req.user!, String(req.params.id), req.ip);
    res.json(result);
  })
);
