import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_NAME: z.string().default('slotgrid'),
  DB_USER: z.string().default('slotgrid_app'),
  DB_PASSWORD: z.string().default('slotgrid_dev_password_change_me'),
  DB_POOL_LIMIT: z.coerce.number().int().min(2).max(100).default(15),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev-access-secret-change-in-production-32ch'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev-refresh-secret-change-in-production-32ch'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  SLOT_HOLD_TTL_SECONDS: z.coerce.number().int().min(30).max(1800).default(300),
  HOLD_CLEANUP_INTERVAL_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(14).default(10),
});

export const env = envSchema.parse(process.env);
