import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import {
  CalendarPlus,
  CalendarX2,
  CheckCircle2,
  ClipboardList,
  Clock,
  RefreshCw,
  Search,
  UserX,
  XCircle,
} from 'lucide-react';
import { z } from 'zod';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { Pagination } from '../components/Pagination';
import { TableSkeleton } from '../components/Skeleton';
import { BookingStatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest, buildQuery } from '../lib/api';
import {
  addDaysUtcIso,
  formatCurrency,
  formatUtcDate,
  formatUtcTime,
  todayUtcIso,
} from '../lib/format';
import { cancelReasonSchema } from '../lib/schemas';
import {
  Booking,
  BookingStatus,
  PaginatedResponse,
  Pagination as PaginationMeta,
  StaffMember,
  TimeSlot,
} from '../types';

type CancelValues = z.infer<typeof cancelReasonSchema>;

export function BookingsPage() {
  const { user } = useAuth();
  const toast = useToast();

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });
  const [loading, setLoading] = useState(true);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);

  // Filters
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [staffFilter, setStaffFilter] = useState<string>('');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Action Modals
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const [rescheduleTarget, setRescheduleTarget] = useState<Booking | null>(null);
  const [reschedDate, setReschedDate] = useState<string>(addDaysUtcIso(todayUtcIso(), 1));
  const [reschedStaffId, setReschedStaffId] = useState<string>('');
  const [reschedSlots, setReschedSlots] = useState<TimeSlot[]>([]);
  const [loadingReschedSlots, setLoadingReschedSlots] = useState(false);
  const [selectedReschedSlot, setSelectedReschedSlot] = useState<string>('');
  const [rescheduling, setRescheduling] = useState(false);

  const cancelForm = useForm<CancelValues>({
    resolver: zodResolver(cancelReasonSchema),
    defaultValues: { reason: '' },
  });

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (user?.role === 'ADMIN') {
      apiRequest<{ items: StaffMember[] }>('/api/staff?includeInactive=true')
        .then((res) => setStaffList(res.items))
        .catch(() => {});
    }
  }, [user?.role]);

  const fetchBookings = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQuery({
        page,
        limit: 10,
        status: statusFilter,
        staffId: user?.role === 'ADMIN' ? staffFilter : undefined,
        dateFrom,
        dateTo,
        search: debouncedSearch,
        sortBy: 'slot_start_utc',
        sortDir,
      });
      const res = await apiRequest<PaginatedResponse<Booking>>(`/api/bookings${qs}`);
      setBookings(res.items);
      setPagination(res.pagination);
    } catch (err) {
      toast.error('Failed to load bookings', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, staffFilter, dateFrom, dateTo, debouncedSearch, sortDir, user?.role, toast]);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  const handleStatusChange = async (booking: Booking, status: BookingStatus) => {
    try {
      await apiRequest(`/api/bookings/${booking.id}/status`, {
        method: 'PATCH',
        body: { status },
      });
      toast.success(`Marked ${status.replace('_', ' ')}`, `${booking.serviceName} updated.`);
      fetchBookings();
    } catch (err) {
      toast.error('Could not update booking', err instanceof Error ? err.message : undefined);
    }
  };

  const onSubmitCancel = async (values: CancelValues) => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await apiRequest(`/api/bookings/${cancelTarget.id}/cancel`, {
        method: 'POST',
        body: { reason: values.reason || null },
      });
      toast.success('Booking cancelled', 'The time slot has been released for others.');
      setCancelTarget(null);
      cancelForm.reset();
      fetchBookings();
    } catch (err) {
      toast.error('Cancellation failed', err instanceof Error ? err.message : undefined);
    } finally {
      setCancelling(false);
    }
  };

  const openReschedule = (b: Booking) => {
    setRescheduleTarget(b);
    setReschedStaffId(b.staffId);
    setReschedDate(addDaysUtcIso(todayUtcIso(), 1));
    setSelectedReschedSlot('');
  };

  useEffect(() => {
    if (!rescheduleTarget || !reschedStaffId || !reschedDate) return;
    setLoadingReschedSlots(true);
    setSelectedReschedSlot('');
    apiRequest<{ slots: TimeSlot[] }>(
      `/api/slots/available${buildQuery({
        serviceId: rescheduleTarget.serviceId,
        staffId: reschedStaffId,
        date: reschedDate,
      })}`
    )
      .then((res) => setReschedSlots(res.slots.filter((s) => s.status === 'AVAILABLE')))
      .catch(() => setReschedSlots([]))
      .finally(() => setLoadingReschedSlots(false));
  }, [rescheduleTarget, reschedStaffId, reschedDate]);

  const confirmReschedule = async () => {
    if (!rescheduleTarget || !selectedReschedSlot) return;
    setRescheduling(true);
    try {
      await apiRequest(`/api/bookings/${rescheduleTarget.id}/reschedule`, {
        method: 'POST',
        body: {
          slotStartUtc: selectedReschedSlot,
          staffId: reschedStaffId,
        },
      });
      toast.success('Booking rescheduled', 'Updated slot locked atomically.');
      setRescheduleTarget(null);
      fetchBookings();
    } catch (err) {
      toast.error('Reschedule failed', err instanceof Error ? err.message : undefined);
    } finally {
      setRescheduling(false);
    }
  };

  const title =
    user?.role === 'ADMIN'
      ? 'All Organization Bookings'
      : user?.role === 'STAFF'
      ? 'My Assigned Bookings'
      : 'My Bookings';

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">
            Filter, search, reschedule, or manage appointment status with server-side pagination.
          </p>
        </div>
        {(user?.role === 'CUSTOMER' || user?.role === 'ADMIN') && (
          <Link to="/book" className="btn-primary self-start sm:self-auto">
            <CalendarPlus className="h-4 w-4" />
            New Booking
          </Link>
        )}
      </div>

      {/* Filters Toolbar */}
      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            className="input-field pl-9"
            placeholder="Search customer, service, or notes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="input-field"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="PENDING">Pending</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="NO_SHOW">No-Show</option>
        </select>
        {user?.role === 'ADMIN' ? (
          <select
            className="input-field"
            value={staffFilter}
            onChange={(e) => {
              setStaffFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All staff</option>
            {staffList.map((st) => (
              <option key={st.id} value={st.id}>
                {st.fullName}
              </option>
            ))}
          </select>
        ) : (
          <select
            className="input-field"
            value={sortDir}
            onChange={(e) => setSortDir(e.target.value as 'asc' | 'desc')}
          >
            <option value="desc">Newest first</option>
            <option value="asc">Oldest first</option>
          </select>
        )}
        <input
          type="date"
          className="input-field"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setPage(1);
          }}
          aria-label="Date from"
        />
        <input
          type="date"
          className="input-field"
          value={dateTo}
          onChange={(e) => {
            setDateTo(e.target.value);
            setPage(1);
          }}
          aria-label="Date to"
        />
      </div>

      {/* Table */}
      {loading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : bookings.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No bookings match your filters"
          description="Try clearing your search or date range, or create a new appointment."
          action={
            <button
              className="btn-secondary"
              onClick={() => {
                setStatusFilter('');
                setStaffFilter('');
                setDateFrom('');
                setDateTo('');
                setSearch('');
                setPage(1);
              }}
            >
              <RefreshCw className="h-4 w-4" />
              Reset filters
            </button>
          }
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date &amp; Time (UTC)</th>
                  <th className="px-4 py-3">Service</th>
                  <th className="px-4 py-3">{user?.role === 'CUSTOMER' ? 'Specialist' : 'Customer'}</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Price</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bookings.map((b) => {
                  const canModify = b.status === 'CONFIRMED' || b.status === 'PENDING';
                  return (
                    <tr key={b.id} className="transition hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-900">{formatUtcDate(b.slotStartUtc)}</p>
                        <p className="mt-0.5 font-mono text-xs text-slate-500">
                          {formatUtcTime(b.slotStartUtc)}–{formatUtcTime(b.slotEndUtc)} UTC
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: b.serviceColor }}
                          />
                          <div>
                            <p className="font-medium text-slate-900">{b.serviceName}</p>
                            <p className="text-xs text-slate-500">{b.durationMinutes} min</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-900">
                          {user?.role === 'CUSTOMER' ? b.staffName : b.customerName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {user?.role === 'CUSTOMER' ? b.staffEmail : b.customerEmail}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <BookingStatusBadge status={b.status} />
                        {b.cancellationReason && (
                          <p className="mt-1 max-w-[180px] truncate text-[11px] text-rose-600" title={b.cancellationReason}>
                            {b.cancellationReason}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-slate-900">
                        {formatCurrency(b.priceCents, user?.currency)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {canModify && (user?.role === 'STAFF' || user?.role === 'ADMIN') && (
                            <>
                              <button
                                onClick={() => handleStatusChange(b, 'COMPLETED')}
                                title="Mark completed"
                                className="rounded-lg p-1.5 text-emerald-600 transition hover:bg-emerald-50"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                              </button>
                              <button
                                onClick={() => handleStatusChange(b, 'NO_SHOW')}
                                title="Mark no-show"
                                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100"
                              >
                                <UserX className="h-4 w-4" />
                              </button>
                            </>
                          )}
                          {canModify && (
                            <>
                              <button
                                onClick={() => openReschedule(b)}
                                title="Reschedule"
                                className="rounded-lg p-1.5 text-indigo-600 transition hover:bg-indigo-50"
                              >
                                <Clock className="h-4 w-4" />
                              </button>
                              <button
                                onClick={() => setCancelTarget(b)}
                                title="Cancel booking"
                                className="rounded-lg p-1.5 text-rose-600 transition hover:bg-rose-50"
                              >
                                <XCircle className="h-4 w-4" />
                              </button>
                            </>
                          )}
                          {!canModify && <span className="text-xs text-slate-400">—</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination meta={pagination} onPageChange={setPage} />
        </div>
      )}

      {/* Cancel Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancel appointment"
        subtitle={
          cancelTarget
            ? `${cancelTarget.serviceName} on ${formatUtcDate(cancelTarget.slotStartUtc)} at ${formatUtcTime(cancelTarget.slotStartUtc)} UTC`
            : undefined
        }
        size="sm"
      >
        <form onSubmit={cancelForm.handleSubmit(onSubmitCancel)} className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">
            <CalendarX2 className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <p>
              Cancelling clears the slot lock (<code className="font-mono">active_slot_key = NULL</code>) so this time can be booked again while keeping this record for reporting.
            </p>
          </div>
          <div>
            <label className="label-text" htmlFor="cancel-reason">Reason (Optional)</label>
            <textarea
              id="cancel-reason"
              rows={3}
              className="input-field resize-none"
              placeholder="Schedule conflict, feeling better, etc."
              {...cancelForm.register('reason')}
            />
            {cancelForm.formState.errors.reason && (
              <p className="mt-1 text-xs text-rose-600">{cancelForm.formState.errors.reason.message}</p>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setCancelTarget(null)}>
              Keep booking
            </button>
            <button type="submit" disabled={cancelling} className="btn-danger">
              {cancelling ? 'Cancelling...' : 'Confirm cancellation'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reschedule Modal */}
      <Modal
        open={Boolean(rescheduleTarget)}
        onClose={() => setRescheduleTarget(null)}
        title="Reschedule appointment"
        subtitle={rescheduleTarget ? `${rescheduleTarget.serviceName} (${rescheduleTarget.durationMinutes} min)` : undefined}
        size="md"
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label-text" htmlFor="resched-date">New Date (UTC)</label>
              <input
                id="resched-date"
                type="date"
                className="input-field"
                min={todayUtcIso()}
                value={reschedDate}
                onChange={(e) => setReschedDate(e.target.value)}
              />
            </div>
            {user?.role === 'ADMIN' && (
              <div>
                <label className="label-text" htmlFor="resched-staff">Specialist</label>
                <select
                  id="resched-staff"
                  className="input-field"
                  value={reschedStaffId}
                  onChange={(e) => setReschedStaffId(e.target.value)}
                >
                  {staffList.filter((s) => s.isActive).map((st) => (
                    <option key={st.id} value={st.id}>{st.fullName}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <p className="label-text">Available slots</p>
            {loadingReschedSlots ? (
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div key={n} className="skeleton h-10 rounded-lg" />
                ))}
              </div>
            ) : reschedSlots.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                No open slots on this date. Pick another date above.
              </p>
            ) : (
              <div className="grid max-h-48 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-4">
                {reschedSlots.map((slot) => (
                  <button
                    key={slot.slotStartUtc}
                    type="button"
                    onClick={() => setSelectedReschedSlot(slot.slotStartUtc)}
                    className={`rounded-lg border px-2 py-2 font-mono text-xs font-semibold transition ${
                      selectedReschedSlot === slot.slotStartUtc
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-indigo-400 hover:bg-indigo-50'
                    }`}
                  >
                    {formatUtcTime(slot.slotStartUtc)}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button type="button" className="btn-secondary" onClick={() => setRescheduleTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              disabled={!selectedReschedSlot || rescheduling}
              onClick={confirmReschedule}
              className="btn-primary"
            >
              {rescheduling ? 'Moving...' : 'Save new slot'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
