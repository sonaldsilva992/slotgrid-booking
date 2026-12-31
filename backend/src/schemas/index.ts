import { z } from 'zod';

export const uuidSchema = z.string().uuid('Must be a valid UUID');

export const idParamSchema = z.object({
  id: uuidSchema,
});

const timeStringSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'Time must be in HH:MM format (UTC)');

const isoDateTimeSchema = z
  .string()
  .datetime({ offset: true, message: 'Must be a valid ISO-8601 datetime string' });

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

// Auth schemas
export const loginSchema = z.object({
  organizationSlug: z.string().trim().min(2).max(80),
  email: z.string().trim().email('Valid email is required').max(255),
  password: z.string().min(1, 'Password is required').max(128),
});

export const registerSchema = z.object({
  organizationSlug: z.string().trim().min(2).max(80),
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(160),
  email: z.string().trim().email('Valid email is required').max(255),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  phone: z.string().trim().max(40).optional().or(z.literal('')),
});

// Service schemas
export const createServiceSchema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).optional().nullable(),
  durationMinutes: z.coerce.number().int().min(15).max(480),
  bufferMinutes: z.coerce.number().int().min(0).max(120).default(0),
  priceCents: z.coerce.number().int().min(0).max(10_000_000),
  colorHex: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a 6-digit hex code')
    .default('#4F46E5'),
  isActive: z.boolean().default(true),
});

export const updateServiceSchema = createServiceSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  'At least one field must be provided'
);

// Staff schemas
export const createStaffSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(255),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128),
  jobTitle: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
});

export const updateStaffSchema = z.object({
  fullName: z.string().trim().min(2).max(160).optional(),
  jobTitle: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  isActive: z.boolean().optional(),
});

// Availability schemas
export const createAvailabilitySchema = z.object({
  staffId: uuidSchema.optional(),
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  startTime: timeStringSchema,
  endTime: timeStringSchema,
  isActive: z.boolean().default(true),
});

export const updateAvailabilitySchema = z.object({
  dayOfWeek: z.coerce.number().int().min(0).max(6).optional(),
  startTime: timeStringSchema.optional(),
  endTime: timeStringSchema.optional(),
  isActive: z.boolean().optional(),
});

// Slot discovery query
export const availableSlotsQuerySchema = z.object({
  serviceId: uuidSchema,
  staffId: uuidSchema,
  date: dateOnlySchema,
});

// Slot hold schemas
export const createHoldSchema = z.object({
  serviceId: uuidSchema,
  staffId: uuidSchema,
  slotStartUtc: isoDateTimeSchema,
});

// Booking schemas
export const createBookingSchema = z.object({
  serviceId: uuidSchema,
  staffId: uuidSchema,
  slotStartUtc: isoDateTimeSchema,
  holdId: uuidSchema.optional().nullable(),
  customerId: uuidSchema.optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const rescheduleBookingSchema = z.object({
  slotStartUtc: isoDateTimeSchema,
  staffId: uuidSchema.optional(),
  holdId: uuidSchema.optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const updateBookingStatusSchema = z.object({
  status: z.enum(['CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const cancelBookingSchema = z.object({
  reason: z.string().trim().max(500).optional().nullable(),
});

export const listBookingsQuerySchema = z.object({
  status: z.enum(['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']).optional(),
  staffId: uuidSchema.optional(),
  serviceId: uuidSchema.optional(),
  customerId: uuidSchema.optional(),
  dateFrom: dateOnlySchema.optional(),
  dateTo: dateOnlySchema.optional(),
  search: z.string().trim().max(120).optional(),
  sortBy: z.enum(['slot_start_utc', 'created_at', 'price_cents', 'status']).default('slot_start_utc'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

// Report query
export const reportQuerySchema = z.object({
  dateFrom: dateOnlySchema.optional(),
  dateTo: dateOnlySchema.optional(),
  staffId: uuidSchema.optional(),
});

// Audit log query
export const auditQuerySchema = z.object({
  entityType: z.string().trim().max(60).optional(),
  action: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
