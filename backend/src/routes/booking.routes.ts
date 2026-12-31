import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import {
  cancelBookingSchema,
  createBookingSchema,
  idParamSchema,
  listBookingsQuerySchema,
  rescheduleBookingSchema,
  updateBookingStatusSchema,
} from '../schemas';
import * as bookingService from '../services/booking.service';
import { asyncHandler } from '../utils/asyncHandler';

export const bookingRouter = Router();

bookingRouter.use(authenticate);

bookingRouter.get(
  '/',
  validate(listBookingsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const q = req.query as unknown as Parameters<typeof bookingService.listBookings>[1];
    const result = await bookingService.listBookings(req.user!, q);
    res.json(result);
  })
);

bookingRouter.get(
  '/:id',
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const booking = await bookingService.getBookingById(req.user!, String(req.params.id));
    res.json(booking);
  })
);

bookingRouter.post(
  '/',
  requireRole('CUSTOMER', 'ADMIN'),
  validate(createBookingSchema),
  asyncHandler(async (req, res) => {
    const booking = await bookingService.createBooking(req.user!, req.body, req.ip);
    res.status(201).json(booking);
  })
);

bookingRouter.post(
  '/:id/reschedule',
  validate(idParamSchema, 'params'),
  validate(rescheduleBookingSchema),
  asyncHandler(async (req, res) => {
    const booking = await bookingService.rescheduleBooking(req.user!, String(req.params.id), req.body, req.ip);
    res.json(booking);
  })
);

bookingRouter.post(
  '/:id/cancel',
  validate(idParamSchema, 'params'),
  validate(cancelBookingSchema),
  asyncHandler(async (req, res) => {
    const booking = await bookingService.cancelBooking(
      req.user!,
      String(req.params.id),
      req.body.reason,
      req.ip
    );
    res.json(booking);
  })
);

bookingRouter.patch(
  '/:id/status',
  requireRole('ADMIN', 'STAFF'),
  validate(idParamSchema, 'params'),
  validate(updateBookingStatusSchema),
  asyncHandler(async (req, res) => {
    const booking = await bookingService.updateBookingStatus(
      req.user!,
      String(req.params.id),
      req.body.status,
      req.body.reason,
      req.ip
    );
    res.json(booking);
  })
);
