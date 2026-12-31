import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createHoldSchema, idParamSchema } from '../schemas';
import * as holdService from '../services/hold.service';
import { recordAuditLog } from '../utils/audit';
import { asyncHandler } from '../utils/asyncHandler';

export const holdRouter = Router();

holdRouter.use(authenticate);

holdRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    const items = await holdService.listMyActiveHolds(req.user!);
    res.json({ items });
  })
);

holdRouter.post(
  '/',
  requireRole('CUSTOMER', 'ADMIN'),
  validate(createHoldSchema),
  asyncHandler(async (req, res) => {
    const hold = await holdService.createSlotHold(req.user!, req.body, req.ip);
    res.status(201).json(hold);
  })
);

holdRouter.delete(
  '/:id',
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await holdService.releaseSlotHold(req.user!, String(req.params.id), req.ip);
    res.json(result);
  })
);

holdRouter.post(
  '/cleanup',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const deletedCount = await holdService.cleanupExpiredHolds(req.user!.organizationId);
    await recordAuditLog({
      organizationId: req.user!.organizationId,
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'SLOT_HOLDS_CLEANED',
      entityType: 'slot_hold',
      metadata: { deletedCount },
      ipAddress: req.ip,
    });
    res.json({ deletedCount });
  })
);
