import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarClock, Lock, ShieldCheck, Zap } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../lib/api';
import { loginFormSchema } from '../lib/schemas';
import { Organization } from '../types';
import { z } from 'zod';

type LoginFormValues = z.infer<typeof loginFormSchema>;

const DEMO_ACCOUNTS = [
  { label: 'Apex Admin', org: 'apex-wellness', email: 'admin@apexwellness.com', role: 'ADMIN' },
  { label: 'Apex Staff', org: 'apex-wellness', email: 'maya@apexwellness.com', role: 'STAFF' },
  { label: 'Apex Customer', org: 'apex-wellness', email: 'arjun@example.com', role: 'CUSTOMER' },
  { label: 'Northstar Admin', org: 'northstar-advisory', email: 'admin@northstar.io', role: 'ADMIN' },
  { label: 'Northstar Customer', org: 'northstar-advisory', email: 'nina@example.com', role: 'CUSTOMER' },
];

export function LoginPage() {
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      organizationSlug: 'apex-wellness',
      email: '',
      password: '',
    },
  });

  useEffect(() => {
    apiRequest<{ items: Organization[] }>('/api/organizations', { skipAuthRefresh: true })
      .then((res) => {
        setOrgs(res.items);
        if (res.items.length > 0) {
          setValue('organizationSlug', res.items[0].slug);
        }
      })
      .catch(() => {
        // Keep fallback default slug if org list endpoint is momentarily unavailable
      });
  }, [setValue]);

  const onSubmit = async (values: LoginFormValues) => {
    setSubmitting(true);
    try {
      const user = await login(values);
      toast.success(`Welcome back, ${user.fullName}`, `Signed in to ${user.organizationName}`);
      if (user.role === 'ADMIN') navigate('/reports');
      else if (user.role === 'STAFF') navigate('/bookings');
      else navigate('/book');
    } catch (err) {
      toast.error('Sign in failed', err instanceof Error ? err.message : 'Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const quickFill = (org: string, email: string) => {
    setValue('organizationSlug', org, { shouldValidate: true });
    setValue('email', email, { shouldValidate: true });
    setValue('password', 'Password123!', { shouldValidate: true });
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-12">
      {/* Left Brand Panel */}
      <div className="hidden flex-col justify-between bg-slate-900 p-10 text-white lg:col-span-5 lg:flex">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500">
            <CalendarClock className="h-5 w-5 text-white" />
          </div>
          <div>
            <p className="text-base font-bold tracking-tight">SlotGrid</p>
            <p className="text-xs text-slate-400">Multi-Tenant Booking Engine</p>
          </div>
        </div>

        <div className="space-y-6">
          <h1 className="text-3xl font-bold leading-tight tracking-tight">
            Zero double-bookings.
            <br />
            Standard SQL at the core.
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Built with ACID transactions, row-level <code className="font-mono text-indigo-300">SELECT ... FOR UPDATE</code> locking, expiring slot holds, and strict composite unique constraints for multi-tenant isolation.
          </p>
          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-3 text-sm text-slate-200">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-indigo-400">
                <Lock className="h-4 w-4" />
              </div>
              <span>Race-condition-free booking transactions</span>
            </div>
            <div className="flex items-center gap-3 text-sm text-slate-200">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-emerald-400">
                <Zap className="h-4 w-4" />
              </div>
              <span>Expiring temporary slot holds &amp; cleanup worker</span>
            </div>
            <div className="flex items-center gap-3 text-sm text-slate-200">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-sky-400">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <span>HttpOnly JWT cookies &amp; role-based access control</span>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-500">
          SlotGrid Demo Environment · Password: <code className="font-mono text-slate-300">Password123!</code>
        </p>
      </div>

      {/* Right Sign-In Form */}
      <div className="flex items-center justify-center bg-slate-50 px-6 py-12 lg:col-span-7">
        <div className="w-full max-w-md space-y-6">
          <div className="text-center lg:text-left">
            <div className="mb-4 inline-flex items-center gap-2 lg:hidden">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white">
                <CalendarClock className="h-5 w-5" />
              </div>
              <span className="text-lg font-bold text-slate-900">SlotGrid</span>
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Sign in to your workspace</h2>
            <p className="mt-1 text-sm text-slate-500">
              Select your organization and enter your credentials.
            </p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="card space-y-4 p-6" noValidate>
            <div>
              <label className="label-text" htmlFor="organizationSlug">
                Organization
              </label>
              {orgs.length > 0 ? (
                <select id="organizationSlug" className="input-field" {...register('organizationSlug')}>
                  {orgs.map((o) => (
                    <option key={o.id} value={o.slug}>
                      {o.name} ({o.slug})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="organizationSlug"
                  type="text"
                  className="input-field"
                  placeholder="apex-wellness"
                  {...register('organizationSlug')}
                />
              )}
              {errors.organizationSlug && (
                <p className="mt-1 text-xs text-rose-600">{errors.organizationSlug.message}</p>
              )}
            </div>

            <div>
              <label className="label-text" htmlFor="email">
                Email Address
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                className="input-field"
                placeholder="you@company.com"
                {...register('email')}
              />
              {errors.email && <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>}
            </div>

            <div>
              <label className="label-text" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                className="input-field"
                placeholder="••••••••"
                {...register('password')}
              />
              {errors.password && (
                <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>
              )}
            </div>

            <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
              {submitting ? 'Signing in...' : 'Sign in'}
            </button>

            <p className="text-center text-xs text-slate-500">
              New customer?{' '}
              <Link to="/register" className="font-semibold text-indigo-600 hover:text-indigo-700">
                Create an account
              </Link>
            </p>
          </form>

          {/* Quick-fill demo credentials */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Quick-fill Demo Accounts
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => quickFill(acc.org, acc.email)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                >
                  {acc.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
