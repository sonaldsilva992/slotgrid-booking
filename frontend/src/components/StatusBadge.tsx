import { BookingStatus, UserRole } from '../types';

const STATUS_STYLES: Record<BookingStatus, { bg: string; dot: string; label: string }> = {
  CONFIRMED: { bg: 'bg-indigo-50 text-indigo-700 ring-indigo-200', dot: 'bg-indigo-500', label: 'Confirmed' },
  PENDING: { bg: 'bg-amber-50 text-amber-700 ring-amber-200', dot: 'bg-amber-500', label: 'Pending' },
  COMPLETED: { bg: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-500', label: 'Completed' },
  CANCELLED: { bg: 'bg-rose-50 text-rose-700 ring-rose-200', dot: 'bg-rose-500', label: 'Cancelled' },
  NO_SHOW: { bg: 'bg-slate-100 text-slate-700 ring-slate-200', dot: 'bg-slate-500', label: 'No-Show' },
};

export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  const s = STATUS_STYLES[status] ?? STATUS_STYLES.PENDING;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${s.bg}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

const ROLE_STYLES: Record<UserRole, string> = {
  ADMIN: 'bg-violet-50 text-violet-700 ring-violet-200',
  STAFF: 'bg-sky-50 text-sky-700 ring-sky-200',
  CUSTOMER: 'bg-slate-100 text-slate-700 ring-slate-200',
};

export function RoleBadge({ role }: { role: UserRole }) {
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold tracking-wide ring-1 ring-inset ${ROLE_STYLES[role]}`}>
      {role}
    </span>
  );
}
