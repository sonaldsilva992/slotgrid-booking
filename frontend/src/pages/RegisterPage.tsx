import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarClock } from 'lucide-react';
import { z } from 'zod';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import { registerFormSchema } from '../lib/schemas';
import { Organization } from '../types';

type RegisterValues = z.infer<typeof registerFormSchema>;

export function RegisterPage() {
  const { register: registerAccount } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      organizationSlug: 'apex-wellness',
      fullName: '',
      email: '',
      password: '',
      phone: '',
    },
  });

  useEffect(() => {
    apiRequest<{ items: Organization[] }>('/api/organizations', { skipAuthRefresh: true })
      .then((res) => {
        setOrgs(res.items);
        if (res.items.length > 0) setValue('organizationSlug', res.items[0].slug);
      })
      .catch(() => {});
  }, [setValue]);

  const onSubmit = async (values: RegisterValues) => {
    setSubmitting(true);
    try {
      const user = await registerAccount(values);
      toast.success('Account created', `Welcome to ${user.organizationName}!`);
      navigate('/book');
    } catch (err) {
      toast.error('Registration failed', err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <CalendarClock className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">Create customer account</h1>
          <p className="mt-1 text-sm text-slate-500">
            Book, hold, reschedule, and manage appointments online.
          </p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="card space-y-4 p-6" noValidate>
          <div>
            <label className="label-text" htmlFor="org">Organization</label>
            {orgs.length > 0 ? (
              <select id="org" className="input-field" {...register('organizationSlug')}>
                {orgs.map((o) => (
                  <option key={o.id} value={o.slug}>
                    {o.name}
                  </option>
                ))}
              </select>
            ) : (
              <input id="org" className="input-field" {...register('organizationSlug')} />
            )}
            {errors.organizationSlug && (
              <p className="mt-1 text-xs text-rose-600">{errors.organizationSlug.message}</p>
            )}
          </div>

          <div>
            <label className="label-text" htmlFor="fullName">Full Name</label>
            <input id="fullName" className="input-field" placeholder="Jordan Blake" {...register('fullName')} />
            {errors.fullName && <p className="mt-1 text-xs text-rose-600">{errors.fullName.message}</p>}
          </div>

          <div>
            <label className="label-text" htmlFor="email">Email</label>
            <input id="email" type="email" className="input-field" placeholder="jordan@example.com" {...register('email')} />
            {errors.email && <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>}
          </div>

          <div>
            <label className="label-text" htmlFor="phone">Phone (Optional)</label>
            <input id="phone" className="input-field" placeholder="+1-555-0199" {...register('phone')} />
          </div>

          <div>
            <label className="label-text" htmlFor="password">Password</label>
            <input id="password" type="password" className="input-field" placeholder="Min 8 chars, 1 uppercase, 1 number" {...register('password')} />
            {errors.password && <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>}
          </div>

          <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
            {submitting ? 'Creating account...' : 'Create account'}
          </button>

          <p className="text-center text-xs text-slate-500">
            Already have an account?{' '}
            <Link to="/login" className="font-semibold text-indigo-600 hover:text-indigo-700">
              Sign in
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
