import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  Timer,
  User as UserIcon,
  X,
} from 'lucide-react';
import { z } from 'zod';
import { EmptyState } from '../components/EmptyState';
import { SlotGridSkeleton } from '../components/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest, buildQuery } from '../lib/api';
import {
  addDaysUtcIso,
  formatCountdown,
  formatCurrency,
  formatUtcDateTime,
  formatUtcTime,
  todayUtcIso,
} from '../lib/format';
import { bookingNotesSchema } from '../lib/schemas';
import { ServiceItem, SlotHold, StaffMember, TimeSlot } from '../types';

type NotesForm = z.infer<typeof bookingNotesSchema>;

export function BookAppointmentPage() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [services, setServices] = useState<ServiceItem[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [selectedStaffId, setSelectedStaffId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(addDaysUtcIso(todayUtcIso(), 1));

  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const [activeHold, setActiveHold] = useState<SlotHold | null>(null);
  const [holdSecondsLeft, setHoldSecondsLeft] = useState<number>(0);
  const [holdingSlot, setHoldingSlot] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<NotesForm>({
    resolver: zodResolver(bookingNotesSchema),
    defaultValues: { notes: '' },
  });

  useEffect(() => {
    setLoadingCatalog(true);
    Promise.all([
      apiRequest<{ items: ServiceItem[] }>('/api/services'),
      apiRequest<{ items: StaffMember[] }>('/api/staff'),
      apiRequest<{ items: SlotHold[] }>('/api/holds/me'),
    ])
      .then(([svcRes, staffRes, holdsRes]) => {
        setServices(svcRes.items);
        setStaff(staffRes.items);
        if (svcRes.items[0]) setSelectedServiceId(svcRes.items[0].id);
        if (staffRes.items[0]) setSelectedStaffId(staffRes.items[0].id);
        if (holdsRes.items[0]) {
          setActiveHold(holdsRes.items[0]);
        }
      })
      .catch((err) => toast.error('Failed to load catalog', err.message))
      .finally(() => setLoadingCatalog(false));
  }, [toast]);

  const fetchSlots = useCallback(async () => {
    if (!selectedServiceId || !selectedStaffId || !selectedDate) return;
    setLoadingSlots(true);
    try {
      const res = await apiRequest<{ slots: TimeSlot[] }>(
        `/api/slots/available${buildQuery({
          serviceId: selectedServiceId,
          staffId: selectedStaffId,
          date: selectedDate,
        })}`
      );
      setSlots(res.slots);
    } catch (err) {
      setSlots([]);
      toast.error('Could not load available slots', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingSlots(false);
    }
  }, [selectedServiceId, selectedStaffId, selectedDate, toast]);

  useEffect(() => {
    fetchSlots();
  }, [fetchSlots]);

  // Live countdown timer for active temporary slot hold
  useEffect(() => {
    if (!activeHold) {
      setHoldSecondsLeft(0);
      return;
    }
    const tick = () => {
      const remaining = Math.ceil((new Date(activeHold.expiresAt).getTime() - Date.now()) / 1000);
      if (remaining <= 0) {
        setActiveHold(null);
        setHoldSecondsLeft(0);
        toast.warning('Slot hold expired', 'Please select a slot again to reserve it.');
        fetchSlots();
      } else {
        setHoldSecondsLeft(remaining);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeHold, fetchSlots, toast]);

  const handleSelectSlot = async (slot: TimeSlot) => {
    if (slot.status === 'HELD_BY_ME' && slot.holdId && slot.holdExpiresAt) {
      setActiveHold({
        id: slot.holdId,
        organizationId: user!.organizationId,
        staffId: selectedStaffId,
        serviceId: selectedServiceId,
        customerId: user!.id,
        slotStartUtc: slot.slotStartUtc,
        slotEndUtc: slot.slotEndUtc,
        expiresAt: slot.holdExpiresAt,
        createdAt: new Date().toISOString(),
      });
      return;
    }
    if (slot.status !== 'AVAILABLE') return;

    setHoldingSlot(slot.slotStartUtc);
    try {
      const hold = await apiRequest<SlotHold>('/api/holds', {
        method: 'POST',
        body: {
          serviceId: selectedServiceId,
          staffId: selectedStaffId,
          slotStartUtc: slot.slotStartUtc,
        },
      });
      setActiveHold(hold);
      toast.info('Slot temporarily held', 'Complete confirmation before the timer expires.');
      await fetchSlots();
    } catch (err) {
      toast.error('Could not hold slot', err instanceof Error ? err.message : 'Slot unavailable.');
      await fetchSlots();
    } finally {
      setHoldingSlot(null);
    }
  };

  const handleReleaseHold = async () => {
    if (!activeHold) return;
    try {
      await apiRequest(`/api/holds/${activeHold.id}`, { method: 'DELETE' });
      setActiveHold(null);
      toast.info('Hold released', 'The time slot is now available to others.');
      await fetchSlots();
    } catch (err) {
      toast.error('Failed to release hold', err instanceof Error ? err.message : undefined);
    }
  };

  const onConfirmBooking = async (values: NotesForm) => {
    if (!activeHold) return;
    setConfirming(true);
    try {
      await apiRequest('/api/bookings', {
        method: 'POST',
        body: {
          serviceId: activeHold.serviceId,
          staffId: activeHold.staffId,
          slotStartUtc: activeHold.slotStartUtc,
          holdId: activeHold.id,
          notes: values.notes || null,
        },
      });
      toast.success('Appointment confirmed!', `Booked for ${formatUtcDateTime(activeHold.slotStartUtc)}`);
      setActiveHold(null);
      reset();
      navigate('/bookings');
    } catch (err) {
      toast.error(
        'Booking could not be confirmed',
        err instanceof Error ? err.message : 'Please select another slot.'
      );
      await fetchSlots();
    } finally {
      setConfirming(false);
    }
  };

  const selectedService = services.find((s) => s.id === selectedServiceId);
  const selectedStaff = staff.find((s) => s.id === selectedStaffId);
  const heldService = activeHold ? services.find((s) => s.id === activeHold.serviceId) : null;
  const heldStaff = activeHold ? staff.find((s) => s.id === activeHold.staffId) : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Book an Appointment</h1>
        <p className="mt-1 text-sm text-slate-500">
          Select a service, specialist, and UTC time slot. Picking a slot places an exclusive temporary hold so no one else can claim it while you confirm.
        </p>
      </div>

      {/* Active Hold Banner */}
      {activeHold && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3.5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <Timer className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-amber-950">
                Slot reserved — expires in{' '}
                <span className="font-mono">{formatCountdown(holdSecondsLeft)}</span>
              </p>
              <p className="text-xs text-amber-800">
                {heldService?.name ?? activeHold.serviceName ?? 'Service'} with{' '}
                {heldStaff?.fullName ?? activeHold.staffName ?? 'Staff'} ·{' '}
                {formatUtcDateTime(activeHold.slotStartUtc)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleReleaseHold}
            className="btn-secondary !border-amber-300 !bg-white !py-1.5 text-xs text-amber-900 hover:!bg-amber-100"
          >
            <X className="h-3.5 w-3.5" />
            Release Hold
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Selection Column */}
        <div className="space-y-6 lg:col-span-8">
          {/* Step 1: Service */}
          <section className="card p-5">
            <div className="mb-4 flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                1
              </span>
              <h2 className="text-sm font-semibold text-slate-900">Choose a service</h2>
            </div>

            {loadingCatalog ? (
              <div className="grid gap-3 sm:grid-cols-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="skeleton h-24 rounded-xl" />
                ))}
              </div>
            ) : services.length === 0 ? (
              <EmptyState
                icon={Calendar}
                title="No services available"
                description="Ask your organization administrator to add active services before booking."
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {services.map((svc) => {
                  const selected = svc.id === selectedServiceId;
                  return (
                    <button
                      key={svc.id}
                      type="button"
                      onClick={() => setSelectedServiceId(svc.id)}
                      className={`flex flex-col rounded-xl border p-4 text-left transition ${
                        selected
                          ? 'border-indigo-600 bg-indigo-50/60 ring-2 ring-indigo-600/20'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: svc.colorHex }}
                        />
                        <span className="text-sm font-bold text-slate-900">
                          {formatCurrency(svc.priceCents, user?.currency)}
                        </span>
                      </div>
                      <p className="mt-2 text-sm font-semibold text-slate-900">{svc.name}</p>
                      <p className="mt-1 line-clamp-2 text-xs text-slate-500">
                        {svc.description || 'Scheduled appointment session'}
                      </p>
                      <p className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-slate-600">
                        <Clock className="h-3 w-3" />
                        {svc.durationMinutes} min
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Step 2: Staff & Date */}
          <section className="card p-5">
            <div className="mb-4 flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                2
              </span>
              <h2 className="text-sm font-semibold text-slate-900">Select specialist &amp; date (UTC)</h2>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label-text" htmlFor="staff-select">Specialist</label>
                <select
                  id="staff-select"
                  className="input-field"
                  value={selectedStaffId}
                  onChange={(e) => setSelectedStaffId(e.target.value)}
                >
                  {staff.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.fullName} {st.jobTitle ? `— ${st.jobTitle}` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text" htmlFor="date-select">Date (UTC)</label>
                <input
                  id="date-select"
                  type="date"
                  className="input-field"
                  min={todayUtcIso()}
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                />
              </div>
            </div>
          </section>

          {/* Step 3: Time Slot Grid */}
          <section className="card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                  3
                </span>
                <h2 className="text-sm font-semibold text-slate-900">Pick an available slot</h2>
              </div>
              <button
                type="button"
                onClick={fetchSlots}
                className="btn-secondary !px-2.5 !py-1.5 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingSlots ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            <div className="mb-4 flex flex-wrap gap-3 text-[11px] font-medium text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-slate-300 bg-white" /> Available
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> Your Hold
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-orange-200" /> Held by Other
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-200" /> Booked / Past
              </span>
            </div>

            {loadingSlots ? (
              <SlotGridSkeleton />
            ) : slots.length === 0 ? (
              <EmptyState
                icon={Clock}
                title="No slots on this date"
                description="This specialist has no active availability window on the selected day. Try another date."
              />
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                {slots.map((slot) => {
                  const isMine = slot.status === 'HELD_BY_ME' || activeHold?.slotStartUtc === slot.slotStartUtc;
                  const isAvail = slot.status === 'AVAILABLE';
                  const isOther = slot.status === 'HELD_BY_OTHER';
                  const isBusy = slot.status === 'BOOKED' || slot.status === 'PAST';
                  const isLoadingThis = holdingSlot === slot.slotStartUtc;

                  return (
                    <button
                      key={slot.slotStartUtc}
                      type="button"
                      disabled={isBusy || isOther || isLoadingThis}
                      onClick={() => handleSelectSlot(slot)}
                      className={`flex flex-col items-center justify-center rounded-lg border px-3 py-2.5 text-center transition ${
                        isMine
                          ? 'border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-400/40'
                          : isAvail
                          ? 'border-slate-200 bg-white text-slate-900 hover:border-indigo-500 hover:bg-indigo-50 hover:text-indigo-700'
                          : isOther
                          ? 'cursor-not-allowed border-orange-200 bg-orange-50 text-orange-700'
                          : 'cursor-not-allowed border-slate-100 bg-slate-100 text-slate-400 line-through'
                      }`}
                    >
                      <span className="font-mono text-sm font-semibold">
                        {isLoadingThis ? 'Holding...' : formatUtcTime(slot.slotStartUtc)}
                      </span>
                      <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wide">
                        {isMine
                          ? 'Held by you'
                          : isOther
                          ? 'Held'
                          : slot.status === 'BOOKED'
                          ? 'Booked'
                          : slot.status === 'PAST'
                          ? 'Past'
                          : 'UTC'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Summary & Confirm Panel */}
        <aside className="lg:col-span-4">
          <div className="card sticky top-6 p-5">
            <h2 className="text-sm font-semibold text-slate-900">Booking Summary</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Protected by ACID row-locking transaction
            </p>

            <div className="mt-5 space-y-3 border-y border-slate-100 py-4 text-sm">
              <div className="flex items-start justify-between gap-2">
                <span className="text-slate-500">Service</span>
                <span className="text-right font-medium text-slate-900">
                  {heldService?.name ?? selectedService?.name ?? '—'}
                </span>
              </div>
              <div className="flex items-start justify-between gap-2">
                <span className="text-slate-500">Specialist</span>
                <span className="inline-flex items-center gap-1.5 text-right font-medium text-slate-900">
                  <UserIcon className="h-3.5 w-3.5 text-slate-400" />
                  {heldStaff?.fullName ?? selectedStaff?.fullName ?? '—'}
                </span>
              </div>
              <div className="flex items-start justify-between gap-2">
                <span className="text-slate-500">Slot</span>
                <span className="text-right font-mono text-xs font-medium text-slate-900">
                  {activeHold ? formatUtcDateTime(activeHold.slotStartUtc) : 'Not selected'}
                </span>
              </div>
              <div className="flex items-start justify-between gap-2">
                <span className="text-slate-500">Duration</span>
                <span className="font-medium text-slate-900">
                  {heldService?.durationMinutes ?? selectedService?.durationMinutes ?? 0} min
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 text-base">
                <span className="font-semibold text-slate-900">Total</span>
                <span className="font-bold text-indigo-700">
                  {formatCurrency(
                    heldService?.priceCents ?? selectedService?.priceCents ?? 0,
                    user?.currency
                  )}
                </span>
              </div>
            </div>

            <form onSubmit={handleSubmit(onConfirmBooking)} className="mt-4 space-y-4">
              <div>
                <label className="label-text" htmlFor="booking-notes">
                  Notes (Optional)
                </label>
                <textarea
                  id="booking-notes"
                  rows={3}
                  className="input-field resize-none"
                  placeholder="Share goals, preparation details, or accessibility requests..."
                  {...register('notes')}
                />
                {errors.notes && (
                  <p className="mt-1 text-xs text-rose-600">{errors.notes.message}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={!activeHold || confirming}
                className="btn-primary w-full py-2.5"
              >
                <CheckCircle2 className="h-4 w-4" />
                {confirming
                  ? 'Confirming booking...'
                  : activeHold
                  ? `Confirm Booking (${formatCountdown(holdSecondsLeft)})`
                  : 'Select a slot to continue'}
              </button>

              <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
                <Lock className="h-3 w-3" />
                Atomic hold-to-booking conversion
              </p>
            </form>
          </div>
        </aside>
      </div>
    </div>
  );
}
