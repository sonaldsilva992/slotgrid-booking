import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { reportQuerySchema } from '../schemas';
import * as reportService from '../services/report.service';
import { asyncHandler } from '../utils/asyncHandler';

export const reportRouter = Router();

reportRouter.use(authenticate, requireRole('ADMIN'));

reportRouter.get(
  '/overview',
  validate(reportQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const data = await reportService.getReportsOverview({
      organizationId: req.user!.organizationId,
      dateFrom: req.query.dateFrom as string | undefined,
      dateTo: req.query.dateTo as string | undefined,
      staffId: req.query.staffId as string | undefined,
    });
    res.json(data);
  })
);

reportRouter.get(
  '/daily-utilization',
  validate(reportQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const items = await reportService.getDailyUtilizationReport({
      organizationId: req.user!.organizationId,
      dateFrom: req.query.dateFrom as string | undefined,
      dateTo: req.query.dateTo as string | undefined,
      staffId: req.query.staffId as string | undefined,
    });
    res.json({ items });
  })
);

reportRouter.get(
  '/service-performance',
  validate(reportQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const items = await reportService.getServicePerformanceReport({
      organizationId: req.user!.organizationId,
      dateFrom: req.query.dateFrom as string | undefined,
      dateTo: req.query.dateTo as string | undefined,
      staffId: req.query.staffId as string | undefined,
    });
    res.json({ items });
  })
);

reportRouter.get(
  '/staff-summary',
  validate(reportQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const items = await reportService.getStaffSummaryReport({
      organizationId: req.user!.organizationId,
      dateFrom: req.query.dateFrom as string | undefined,
      dateTo: req.query.dateTo as string | undefined,
    });
    res.json({ items });
  })
);
