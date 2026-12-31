import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { queryRows } from './config/database';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { auditRouter } from './routes/audit.routes';
import { authRouter } from './routes/auth.routes';
import { availabilityRouter } from './routes/availability.routes';
import { bookingRouter } from './routes/booking.routes';
import { holdRouter } from './routes/hold.routes';
import { organizationRouter } from './routes/organization.routes';
import { reportRouter } from './routes/report.routes';
import { serviceRouter } from './routes/service.routes';
import { slotRouter } from './routes/slot.routes';
import { staffRouter } from './routes/staff.routes';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());

  const allowedOrigins = env.CORS_ORIGIN.split(',').map((o) => o.trim());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`CORS blocked origin: ${origin}`));
        }
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Rate limit auth endpoints in non-test environments
  if (env.NODE_ENV !== 'test') {
    app.use(
      '/api/auth/login',
      rateLimit({
        windowMs: 60_000,
        max: 30,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many login attempts; try again shortly' } },
      })
    );
  }

  app.get('/api/health', async (_req, res) => {
    try {
      await queryRows('SELECT 1 AS ok');
      res.json({ status: 'ok', database: 'connected', timestamp: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'disconnected' });
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api/organizations', organizationRouter);
  app.use('/api/services', serviceRouter);
  app.use('/api/staff', staffRouter);
  app.use('/api/availability', availabilityRouter);
  app.use('/api/slots', slotRouter);
  app.use('/api/holds', holdRouter);
  app.use('/api/bookings', bookingRouter);
  app.use('/api/reports', reportRouter);
  app.use('/api/audit-logs', auditRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
