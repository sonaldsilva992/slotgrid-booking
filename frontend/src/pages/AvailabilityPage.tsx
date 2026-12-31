import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Clock, Plus, Trash2 } from 'lucide-react';
import { z } from 'zod';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { TableSkeleton } from '../components/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest, buildQuery } from '../lib/api';
import { DAY_NAMES } from '../lib/format';
import { availabilityFormSchema } from '../lib/schemas';
import { AvailabilityWindow, StaffMember } from '../types';

type AvailValues = z.infer<typeof availabilityFormSchema>;

export function AvailabilityPage() {
  const { user } = useAuth();
  const toast = useToast();

  const [windows, setWindows] = useState<AvailabilityWindow[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState<string>(user?.role === 'STAFF' ? user.id : '');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const form = useForm<AvailValues>({
    resolver: zodResolver(availabilityFormSchema),
    defaultValues: {
      staffId: user?.id ?? '',
      dayOfWeek: 1,
      startTime: '09:00',
      endTime: '17:00',
    },
  });

  useEffect(() => {
    if (user?.role === 'ADMIN') {
      apiRequest<{ items: StaffMember[] }>('/api/staff?includeInactive=true')
        .then((res) => {
          setStaffList(res.items);
          if (res.items[0] && !selectedStaffId) {
            setSelectedStaffId(res.items[0].id);
            form.setValue('staffId', res.items[0].id);
          }
        })
        .catch(() => {});
    }
  }, [user?.role, form, selectedStaffId]);

  const fetchWindows = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQuery({
        staffId: user?.role === 'ADMIN' ? selectedStaffId || undefined : user?.id,
      });
      const res = await apiRequest<{ items: AvailabilityWindow[] }>(`/api/availability${qs}`);
      setWindows(res.items);
    } catch (err) {
      toast.error('Failed to load availability', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [user?.role, user?.id, selectedStaffId, toast]);

  useEffect(() => {
    fetchWindows();
  }, [fetchWindows]);

  const onCreate = async (values: AvailValues) => {
    setSaving(true);
    try {
      await apiRequest('/api/availability', {
        method: 'POST',
        body: {
          staffId: user?.role === 'ADMIN' ? selectedStaffId || values.staffId : undefined,
          dayOfWeek: values.dayOfWeek,
          startTime: values.startTime,
          endTime: values.endTime,
          isActive: true,
        },
      });
      toast.success('Availability added', `${DAY_NAMES[values.dayOfWeek]} ${values.startTime}–${values.endTime} UTC`);
      setModalOpen(false);
      fetchWindows();
    } catch (err) {
      toast.error('Could not add window', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (w: AvailabilityWindow) => {
    try {
      await apiRequest(`/api/availability/${w.id}`, {
        method: 'PATCH',
        body: { isActive: !w.isActive },
      });
      toast.success(w.isActive ? 'Window paused' : 'Window activated');
      fetchWindows();
    } catch (err) {
      toast.error('Update failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDelete = async (w: AvailabilityWindow) => {
    try {
      await apiRequest(`/api/availability/${w.id}`, { method: 'DELETE' });
      toast.info('Availability window removed');
      fetchWindows();
    } catch (err) {
      toast.error('Delete failed', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {user?.role === 'STAFF' ? 'My Weekly Availability' : 'Staff Availability Windows'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Define recurring weekly UTC hours. Overlapping windows for the same specialist are blocked automatically.
          </p>
        </div>
        <button className="btn-primary self-start sm:self-auto" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Window
        </button>
      </div>

      {user?.role === 'ADMIN' && (
        <div className="card flex flex-wrap items-center gap-3 p-4">
          <label className="text-xs font-semibold uppercase tracking-wide text-slate-500" htmlFor="avail-staff">
            Viewing specialist:
          </label>
          <select
            id="avail-staff"
            className="input-field !w-auto min-w-[240px]"
            value={selectedStaffId}
            onChange={(e) => {
              setSelectedStaffId(e.target.value);
              form.setValue('staffId', e.target.value);
            }}
          >
            <option value="">All staff members</option>
            {staffList.map((st) => (
              <option key={st.id} value={st.id}>
                {st.fullName}
              </option>
            ))}
          </select>
        </div>
      )}

      {loading ? (
        <TableSkeleton rows={5} cols={4} />
      ) : windows.length === 0 ? (
        <EmptyState
          icon={Clock}
          title="No availability windows configured"
          description="Add recurring weekly UTC hours so customers can discover and book available time slots."
          action={
            <button className="btn-primary" onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4" />
              Add first window
            </button>
          }
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {windows.map((w) => (
            <div
              key={w.id}
              className={`card flex flex-col justify-between p-4 transition ${
                w.isActive ? '' : 'bg-slate-50 opacity-75'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                    {DAY_NAMES[w.dayOfWeek]}
                  </p>
                  <p className="mt-1 font-mono text-lg font-bold text-slate-900">
                    {w.startTime} – {w.endTime}
                    <span className="ml-1 text-xs font-normal text-slate-500">UTC</span>
                  </p>
                  {user?.role === 'ADMIN' && w.staffName && (
                    <p className="mt-1 text-xs text-slate-500">{w.staffName}</p>
                  )}
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    w.isActive
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {w.isActive ? 'Active' : 'Paused'}
                </span>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                <button
                  onClick={() => toggleActive(w)}
                  className="text-xs font-medium text-slate-600 hover:text-indigo-600"
                >
                  {w.isActive ? 'Pause window' : 'Activate window'}
                </button>
                <button
                  onClick={() => handleDelete(w)}
                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                  aria-label="Delete availability window"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add availability window"
        subtitle="Times are interpreted in UTC and repeat weekly."
        size="sm"
      >
        <form onSubmit={form.handleSubmit(onCreate)} className="space-y-4">
          {user?.role === 'ADMIN' && !selectedStaffId && (
            <div>
              <label className="label-text" htmlFor="modal-staff">Specialist</label>
              <select id="modal-staff" className="input-field" {...form.register('staffId')}>
                {staffList.map((st) => (
                  <option key={st.id} value={st.id}>{st.fullName}</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="label-text" htmlFor="dow">Day of Week</label>
            <select id="dow" className="input-field" {...form.register('dayOfWeek')}>
              {DAY_NAMES.map((name, idx) => (
                <option key={name} value={idx}>{name}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-text" htmlFor="startTime">Start (UTC)</label>
              <input id="startTime" type="time" className="input-field font-mono" {...form.register('startTime')} />
              {form.formState.errors.startTime && (
                <p className="mt-1 text-xs text-rose-600">{form.formState.errors.startTime.message}</p>
              )}
            </div>
            <div>
              <label className="label-text" htmlFor="endTime">End (UTC)</label>
              <input id="endTime" type="time" className="input-field font-mono" {...form.register('endTime')} />
              {form.formState.errors.endTime && (
                <p className="mt-1 text-xs text-rose-600">{form.formState.errors.endTime.message}</p>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : 'Save window'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
