import { z } from 'zod';

export const loginFormSchema = z.object({
  organizationSlug: z.string().min(1, 'Please select an organization'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const registerFormSchema = z.object({
  organizationSlug: z.string().min(1, 'Please select an organization'),
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Include at least one uppercase letter')
    .regex(/[0-9]/, 'Include at least one number'),
  phone: z.string().trim().max(40).optional(),
});

export const serviceFormSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(160),
  description: z.string().trim().max(500).optional(),
  durationMinutes: z.coerce.number().int().min(15, 'Min 15 minutes').max(480, 'Max 480 minutes'),
  priceDollars: z.coerce.number().min(0, 'Price cannot be negative').max(100000),
  colorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Use a valid hex color (e.g. #4F46E5)'),
  isActive: z.boolean().default(true),
});

export const staffFormSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(160),
  email: z.string().trim().email('Valid email required'),
  password: z.string().min(8, 'Minimum 8 characters'),
  jobTitle: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(),
});

export const availabilityFormSchema = z
  .object({
    staffId: z.string().optional(),
    dayOfWeek: z.coerce.number().int().min(0).max(6),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format HH:MM'),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'Format HH:MM'),
  })
  .refine((v) => v.endTime > v.startTime, {
    message: 'End time must be after start time',
    path: ['endTime'],
  });

export const bookingNotesSchema = z.object({
  notes: z.string().trim().max(1000, 'Notes must be 1000 characters or fewer').optional(),
});

export const cancelReasonSchema = z.object({
  reason: z.string().trim().max(500, 'Max 500 characters').optional(),
});
