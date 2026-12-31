import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, UserCheck, UserMinus, Users } from 'lucide-react';
import { z } from 'zod';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { TableSkeleton } from '../components/Skeleton';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import { staffFormSchema } from '../lib/schemas';
import { StaffMember } from '../types';

type StaffValues = z.infer<typeof staffFormSchema>;

export function StaffPage() {
  const toast = useToast();
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const form = useForm<StaffValues>({
    resolver: zodResolver(staffFormSchema),
    defaultValues: { fullName: '', email: '', password: '', jobTitle: '', phone: '' },
  });

  const fetchStaff = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: StaffMember[] }>('/api/staff?includeInactive=true');
      setStaff(res.items);
    } catch (err) {
      toast.error('Failed to load staff', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchStaff();
  }, [fetchStaff]);

  const onSubmit = async (values: StaffValues) => {
    setSaving(true);
    try {
      await apiRequest('/api/staff', {
        method: 'POST',
        body: {
          fullName: values.fullName,
          email: values.email,
          password: values.password,
          jobTitle: values.jobTitle || null,
          phone: values.phone || null,
        },
      });
      toast.success('Staff member added', `${values.fullName} can now sign in and configure availability.`);
      setModalOpen(false);
      form.reset();
      fetchStaff();
    } catch (err) {
      toast.error('Could not add staff', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (st: StaffMember) => {
    try {
      await apiRequest(`/api/staff/${st.id}`, {
        method: 'PATCH',
        body: { isActive: !st.isActive },
      });
      toast.success(st.isActive ? 'Staff deactivated' : 'Staff reactivated', st.fullName);
      fetchStaff();
    } catch (err) {
      toast.error('Update failed', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Staff Directory</h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage specialists who handle bookings and configure weekly schedules.
          </p>
        </div>
        <button className="btn-primary self-start sm:self-auto" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Staff Member
        </button>
      </div>

      {loading ? (
        <TableSkeleton rows={4} cols={5} />
      ) : staff.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No staff members yet"
          description="Add specialists to assign availability windows and accept appointments."
          action={
            <button className="btn-primary" onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4" />
              Add specialist
            </button>
          }
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Specialist</th>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3 text-center">Availability Windows</th>
                  <th className="px-4 py-3 text-center">Upcoming Bookings</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staff.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-slate-900">{st.fullName}</p>
                      <p className="text-xs text-slate-500">{st.email}</p>
                    </td>
                    <td className="px-4 py-3.5 text-slate-600">{st.jobTitle || '—'}</td>
                    <td className="px-4 py-3.5 text-center font-mono text-xs font-semibold text-slate-700">
                      {st.availabilityWindows}
                    </td>
                    <td className="px-4 py-3.5 text-center font-mono text-xs font-semibold text-indigo-700">
                      {st.upcomingBookings}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          st.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {st.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        onClick={() => toggleActive(st)}
                        className="btn-secondary !px-2.5 !py-1.5 text-xs"
                      >
                        {st.isActive ? (
                          <>
                            <UserMinus className="h-3.5 w-3.5 text-rose-500" /> Deactivate
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-3.5 w-3.5 text-emerald-600" /> Activate
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Add staff member" size="sm">
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="label-text" htmlFor="st-name">Full Name</label>
            <input id="st-name" className="input-field" placeholder="Dr. Sam Rivera" {...form.register('fullName')} />
            {form.formState.errors.fullName && (
              <p className="mt-1 text-xs text-rose-600">{form.formState.errors.fullName.message}</p>
            )}
          </div>
          <div>
            <label className="label-text" htmlFor="st-email">Work Email</label>
            <input id="st-email" type="email" className="input-field" placeholder="sam@organization.com" {...form.register('email')} />
            {form.formState.errors.email && (
              <p className="mt-1 text-xs text-rose-600">{form.formState.errors.email.message}</p>
            )}
          </div>
          <div>
            <label className="label-text" htmlFor="st-title">Job Title</label>
            <input id="st-title" className="input-field" placeholder="Senior Therapist" {...form.register('jobTitle')} />
          </div>
          <div>
            <label className="label-text" htmlFor="st-pass">Temporary Password</label>
            <input id="st-pass" type="password" className="input-field" placeholder="Minimum 8 characters" {...form.register('password')} />
            {form.formState.errors.password && (
              <p className="mt-1 text-xs text-rose-600">{form.formState.errors.password.message}</p>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Adding...' : 'Add specialist'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
