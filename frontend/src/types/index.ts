export type UserRole = 'ADMIN' | 'STAFF' | 'CUSTOMER';

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  currency: string;
  slotStepMinutes: number;
}

export interface User {
  id: string;
  organizationId: string;
  organizationSlug: string;
  organizationName: string;
  currency: string;
  timezone: string;
  slotStepMinutes: number;
  email: string;
  fullName: string;
  role: UserRole;
  jobTitle: string | null;
  phone: string | null;
}

export interface ServiceItem {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  priceCents: number;
  colorHex: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StaffMember {
  id: string;
  organizationId: string;
  email: string;
  fullName: string;
  jobTitle: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  availabilityWindows: number;
  upcomingBookings: number;
}

export interface AvailabilityWindow {
  id: string;
  organizationId: string;
  staffId: string;
  staffName?: string;
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  startTime: string;
  endTime: string;
  isActive: boolean;
}

export type SlotStatus = 'AVAILABLE' | 'HELD_BY_ME' | 'HELD_BY_OTHER' | 'BOOKED' | 'PAST';

export interface TimeSlot {
  slotStartUtc: string;
  slotEndUtc: string;
  status: SlotStatus;
  holdId?: string;
  holdExpiresAt?: string;
}

export interface SlotHold {
  id: string;
  organizationId: string;
  staffId: string;
  serviceId: string;
  customerId: string;
  serviceName?: string;
  staffName?: string;
  slotStartUtc: string;
  slotEndUtc: string;
  expiresAt: string;
  createdAt: string;
}

export interface Booking {
  id: string;
  organizationId: string;
  serviceId: string;
  serviceName: string;
  serviceColor: string;
  staffId: string;
  staffName: string;
  staffEmail: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  slotStartUtc: string;
  slotEndUtc: string;
  status: BookingStatus;
  priceCents: number;
  durationMinutes: number;
  notes: string | null;
  cancellationReason: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: Pagination;
}

export interface ReportOverview {
  dateFrom: string;
  dateTo: string;
  totalBookings: number;
  confirmedBookings: number;
  completedBookings: number;
  cancelledBookings: number;
  noShowBookings: number;
  pendingBookings: number;
  realizedRevenueCents: number;
  projectedRevenueCents: number;
  bookedMinutes: number;
  cancellationRatePct: number;
  completionRatePct: number;
  activeHolds: number;
}

export interface DailyUtilizationPoint {
  date: string;
  availableMinutes: number;
  bookedMinutes: number;
  totalBookings: number;
  completedBookings: number;
  cancelledBookings: number;
  noShowBookings: number;
  revenueCents: number;
  utilizationPct: number;
  cancellationRatePct: number;
}

export interface ServicePerformanceRow {
  serviceId: string;
  serviceName: string;
  colorHex: string;
  priceCents: number;
  totalBookings: number;
  confirmedBookings: number;
  completedBookings: number;
  cancelledBookings: number;
  noShowBookings: number;
  realizedRevenueCents: number;
  projectedRevenueCents: number;
  cancellationRatePct: number;
  completionRatePct: number;
}

export interface StaffSummaryRow {
  staffId: string;
  staffName: string;
  jobTitle: string | null;
  totalBookings: number;
  completedBookings: number;
  cancelledBookings: number;
  bookedMinutes: number;
  realizedRevenueCents: number;
  cancellationRatePct: number;
}

export interface AuditLogItem {
  id: string;
  organizationId: string;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}
