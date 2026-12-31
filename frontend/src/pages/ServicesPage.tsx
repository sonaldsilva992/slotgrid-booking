import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Briefcase, Clock, Edit3, Plus, Trash2 } from 'lucide-react';
import { z } from 'zod';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { TableSkeleton } from '../components/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import { formatCurrency } from '../lib/format';
import { serviceFormSchema } from '../lib/schemas';
import { ServiceItem } from '../types';

type ServiceFormValues = z.infer<typeof serviceFormSchema>;

const PRESET_COLORS = ['#4F46E5', '#0D9488', '#7C3AED', '#2563EB', '#059669', '#D97706', '#E11D48'];

export function ServicesPage() {
  const { user } = useAuth();
  const toast = useToast();

  const [services, setServices] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceItem | null>(null);
  const [saving, setSaving] = useState(false);

  const form = useForm<ServiceFormValues>({
    resolver: zodResolver(serviceFormSchema),
    defaultValues: {
      name: '',
      description: '',
      durationMinutes: 60,
      priceDollars: 100,
      colorHex: '#4F46E5',
      isActive: true,
    },
  });

  const fetchServices = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: ServiceItem[] }>('/api/services?includeInactive=true');
      setServices(res.items);
    } catch (err) {
      toast.error('Failed to load services', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchServices();
  }, [fetchServices]);

  const openCreate = () => {
    setEditing(null);
    form.reset({
      name: '',
      description: '',
      durationMinutes: 60,
      priceDollars: 100,
      colorHex: '#4F46E5',
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEdit = (svc: ServiceItem) => {
    setEditing(svc);
    form.reset({
      name: svc.name,
      description: svc.description ?? '',
      durationMinutes: svc.durationMinutes,
      priceDollars: svc.priceCents / 100,
      colorHex: svc.colorHex,
      isActive: svc.isActive,
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: ServiceFormValues) => {
    setSaving(true);
    const payload = {
      name: values.name,
      description: values.description || null,
      durationMinutes: values.durationMinutes,
      priceCents: Math.round(values.priceDollars * 100),
      colorHex: values.colorHex,
      isActive: values.isActive,
    };

    try {
      if (editing) {
        await apiRequest(`/api/services/${editing.id}`, { method: 'PATCH', body: payload });
        toast.success('Service updated', values.name);
      } else {
        await apiRequest('/api/services', { method: 'POST', body: payload });
        toast.success('Service created', values.name);
      }
      setModalOpen(false);
      fetchServices();
    } catch (err) {
      toast.error('Could not save service', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (svc: ServiceItem) => {
    try {
      const res = await apiRequest<{ deleted: boolean; archived: boolean }>(`/api/services/${svc.id}`, {
        method: 'DELETE',
      });
      if (res.archived) {
        toast.info('Service archived', 'Existing bookings reference this service, so it was deactivated to protect reports.');
      } else {
        toast.success('Service deleted');
      }
      fetchServices();
    } catch (err) {
      toast.error('Delete failed', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Service Catalog</h1>
          <p className="mt-1 text-sm text-slate-500">
            Configure bookable durations and pricing for {user?.organizationName}.
          </p>
        </div>
        <button className="btn-primary self-start sm:self-auto" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          Add Service
        </button>
      </div>

      {loading ? (
        <TableSkeleton rows={4} cols={5} />
      ) : services.length === 0 ? (
        <EmptyState
          icon={Briefcase}
          title="No services created yet"
          description="Add your first bookable service so customers can schedule appointments."
          action={
            <button className="btn-primary" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Create service
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {services.map((svc) => (
            <div key={svc.id} className={`card flex flex-col justify-between p-5 ${svc.isActive ? '' : 'opacity-65'}`}>
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: svc.colorHex }} />
                    <h3 className="text-base font-semibold text-slate-900">{svc.name}</h3>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      svc.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {svc.isActive ? 'Active' : 'Archived'}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-500">
                  {svc.description || 'No description provided.'}
                </p>
                <div className="mt-4 flex items-center gap-4 text-sm">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    {svc.durationMinutes} min
                  </span>
                  <span className="font-bold text-slate-900">
                    {formatCurrency(svc.priceCents, user?.currency)}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  onClick={() => openEdit(svc)}
                  className="btn-secondary !px-2.5 !py-1.5 text-xs"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit
                </button>
                <button
                  onClick={() => handleDelete(svc)}
                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                  aria-label="Delete or archive service"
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
        title={editing ? 'Edit service' : 'Create new service'}
        size="md"
      >
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="label-text" htmlFor="svc-name">Name</label>
            <input id="svc-name" className="input-field" placeholder="Physiotherapy Assessment" {...form.register('name')} />
            {form.formState.errors.name && (
              <p className="mt-1 text-xs text-rose-600">{form.formState.errors.name.message}</p>
            )}
          </div>

          <div>
            <label className="label-text" htmlFor="svc-desc">Description</label>
            <textarea id="svc-desc" rows={2} className="input-field resize-none" {...form.register('description')} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-text" htmlFor="svc-dur">Duration (min)</label>
              <input id="svc-dur" type="number" min={15} max={480} step={15} className="input-field" {...form.register('durationMinutes')} />
              {form.formState.errors.durationMinutes && (
                <p className="mt-1 text-xs text-rose-600">{form.formState.errors.durationMinutes.message}</p>
              )}
            </div>
            <div>
              <label className="label-text" htmlFor="svc-price">Price ({user?.currency ?? 'USD'})</label>
              <input id="svc-price" type="number" min={0} step="0.01" className="input-field" {...form.register('priceDollars')} />
              {form.formState.errors.priceDollars && (
                <p className="mt-1 text-xs text-rose-600">{form.formState.errors.priceDollars.message}</p>
              )}
            </div>
          </div>

          <div>
            <p className="label-text">Accent color</p>
            <div className="flex flex-wrap gap-2">
              {PRESET_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => form.setValue('colorHex', hex)}
                  className={`h-7 w-7 rounded-full border-2 transition ${
                    form.watch('colorHex') === hex ? 'scale-110 border-slate-900' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-indigo-600" {...form.register('isActive')} />
            Active &amp; visible to customers
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : editing ? 'Save changes' : 'Create service'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
