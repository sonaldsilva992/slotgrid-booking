import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { availableSlotsQuerySchema } from '../schemas';
import * as slotService from '../services/slot.service';
import { asyncHandler } from '../utils/asyncHandler';

export const slotRouter = Router();

slotRouter.use(authenticate);

slotRouter.get(
  '/available',
  validate(availableSlotsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await slotService.getAvailableSlots(req.user!, {
      serviceId: String(req.query.serviceId),
      staffId: String(req.query.staffId),
      date: String(req.query.date),
    });
    res.json(result);
  })
);
