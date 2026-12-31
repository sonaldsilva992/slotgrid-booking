import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  Ban,
  CalendarCheck2,
  DollarSign,
  Sparkles,
  Timer,
} from 'lucide-react';
import { CardSkeleton, TableSkeleton } from '../components/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest, buildQuery } from '../lib/api';
import {
  addDaysUtcIso,
  formatCurrency,
  formatUtcShortDate,
  todayUtcIso,
} from '../lib/format';
import {
  DailyUtilizationPoint,
  ReportOverview,
  ServicePerformanceRow,
  StaffSummaryRow,
} from '../types';

export function ReportsPage() {
  const { user } = useAuth();
  const toast = useToast();

  const [dateFrom, setDateFrom] = useState(addDaysUtcIso(todayUtcIso(), -6));
  const [dateTo, setDateTo] = useState(addDaysUtcIso(todayUtcIso(), 3));

  const [overview, setOverview] = useState<ReportOverview | null>(null);
  const [daily, setDaily] = useState<DailyUtilizationPoint[]>([]);
  const [services, setServices] = useState<ServicePerformanceRow[]>([]);
  const [staffSummary, setStaffSummary] = useState<StaffSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [cleaning, setCleaning] = useState(false);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQuery({ dateFrom, dateTo });
      const [ov, dy, sv, st] = await Promise.all([
        apiRequest<ReportOverview>(`/api/reports/overview${qs}`),
        apiRequest<{ items: DailyUtilizationPoint[] }>(`/api/reports/daily-utilization${qs}`),
        apiRequest<{ items: ServicePerformanceRow[] }>(`/api/reports/service-performance${qs}`),
        apiRequest<{ items: StaffSummaryRow[] }>(`/api/reports/staff-summary${qs}`),
      ]);
      setOverview(ov);
      setDaily(dy.items);
      setServices(sv.items);
      setStaffSummary(st.items);
    } catch (err) {
      toast.error('Failed to load reports', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, toast]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleCleanupHolds = async () => {
    setCleaning(true);
    try {
      const res = await apiRequest<{ deletedCount: number }>('/api/holds/cleanup', { method: 'POST' });
      toast.success(
        'Expired holds cleaned',
        res.deletedCount > 0
          ? `Purged ${res.deletedCount} expired slot hold(s) from slot_holds.`
          : 'No expired slot holds needed cleanup.'
      );
      loadReports();
    } catch (err) {
      toast.error('Cleanup failed', err instanceof Error ? err.message : undefined);
    } finally {
      setCleaning(false);
    }
  };

  const chartData = daily.map((d) => ({
    label: formatUtcShortDate(d.date),
    utilizationPct: d.utilizationPct,
    revenueDollars: Number((d.revenueCents / 100).toFixed(2)),
    bookedMinutes: d.bookedMinutes,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Analytics &amp; SQL Reports</h1>
          <p className="mt-1 text-sm text-slate-500">
            Powered by standard SQL CTEs (<code className="font-mono text-xs">WITH RECURSIVE</code>), JOINs, <code className="font-mono text-xs">CASE WHEN</code> aggregations, and <code className="font-mono text-xs">GROUP BY</code>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="date"
            className="input-field !w-auto"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Report start date"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            className="input-field !w-auto"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Report end date"
          />
          <button
            type="button"
            disabled={cleaning}
            onClick={handleCleanupHolds}
            className="btn-secondary"
          >
            <Sparkles className="h-4 w-4 text-amber-500" />
            {cleaning ? 'Cleaning...' : 'Purge Expired Holds'}
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      {loading || !overview ? (
        <CardSkeleton count={4} />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="card p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Realized Revenue</p>
              <DollarSign className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {formatCurrency(overview.realizedRevenueCents, user?.currency)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Projected: {formatCurrency(overview.projectedRevenueCents, user?.currency)}
            </p>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total Bookings</p>
              <CalendarCheck2 className="h-4 w-4 text-indigo-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{overview.totalBookings}</p>
            <p className="mt-1 text-xs text-slate-500">
              {overview.completedBookings} completed · {overview.confirmedBookings} confirmed
            </p>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cancellation Rate</p>
              <Ban className="h-4 w-4 text-rose-500" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{overview.cancellationRatePct}%</p>
            <p className="mt-1 text-xs text-slate-500">
              {overview.cancelledBookings} cancelled · {overview.noShowBookings} no-show
            </p>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Booked Time &amp; Holds</p>
              <Timer className="h-4 w-4 text-amber-500" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {(overview.bookedMinutes / 60).toFixed(1)} hrs
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {overview.activeHolds} active temporary hold(s)
            </p>
          </div>
        </div>
      )}

      {/* Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Daily Utilization (%)</h2>
              <p className="text-xs text-slate-500">Booked minutes ÷ available staff minutes</p>
            </div>
            <Activity className="h-4 w-4 text-indigo-500" />
          </div>
          {loading ? (
            <div className="skeleton h-64 rounded-xl" />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} unit="%" />
                  <Tooltip
                    formatter={(v: number) => [`${v}%`, 'Utilization']}
                    contentStyle={{ borderRadius: 10, borderColor: '#e2e8f0', fontSize: 12 }}
                  />
                  <Bar dataKey="utilizationPct" fill="#4f46e5" radius={[6, 6, 0, 0]} maxBarSize={38} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Daily Completed Revenue</h2>
              <p className="text-xs text-slate-500">Realized revenue from completed bookings</p>
            </div>
            <DollarSign className="h-4 w-4 text-emerald-600" />
          </div>
          {loading ? (
            <div className="skeleton h-64 rounded-xl" />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={(v) => `$${v}`} />
                  <Tooltip
                    formatter={(v: number) => [`$${v}`, 'Revenue']}
                    contentStyle={{ borderRadius: 10, borderColor: '#e2e8f0', fontSize: 12 }}
                  />
                  <Bar dataKey="revenueDollars" fill="#059669" radius={[6, 6, 0, 0]} maxBarSize={38} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Service Performance Table */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Service Performance</h2>
        {loading ? (
          <TableSkeleton rows={3} cols={6} />
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Service</th>
                    <th className="px-4 py-3 text-right">Bookings</th>
                    <th className="px-4 py-3 text-right">Completed</th>
                    <th className="px-4 py-3 text-right">Cancel Rate</th>
                    <th className="px-4 py-3 text-right">Projected Rev.</th>
                    <th className="px-4 py-3 text-right">Realized Rev.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {services.map((s) => (
                    <tr key={s.serviceId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.colorHex }} />
                          <span className="font-semibold text-slate-900">{s.serviceName}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs">{s.totalBookings}</td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-emerald-700">{s.completedBookings}</td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs">
                        <span className={s.cancellationRatePct > 20 ? 'font-semibold text-rose-600' : 'text-slate-600'}>
                          {s.cancellationRatePct}%
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right text-slate-600">
                        {formatCurrency(s.projectedRevenueCents, user?.currency)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-bold text-slate-900">
                        {formatCurrency(s.realizedRevenueCents, user?.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Staff Summary Table */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Staff Summary</h2>
        {loading ? (
          <TableSkeleton rows={3} cols={5} />
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Specialist</th>
                    <th className="px-4 py-3 text-right">Bookings</th>
                    <th className="px-4 py-3 text-right">Completed</th>
                    <th className="px-4 py-3 text-right">Hours Booked</th>
                    <th className="px-4 py-3 text-right">Cancel Rate</th>
                    <th className="px-4 py-3 text-right">Realized Rev.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {staffSummary.map((st) => (
                    <tr key={st.staffId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-900">{st.staffName}</p>
                        <p className="text-xs text-slate-500">{st.jobTitle || 'Staff Member'}</p>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs">{st.totalBookings}</td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-emerald-700">{st.completedBookings}</td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs">{(st.bookedMinutes / 60).toFixed(1)}</td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs">{st.cancellationRatePct}%</td>
                      <td className="px-4 py-3.5 text-right font-bold text-slate-900">
                        {formatCurrency(st.realizedRevenueCents, user?.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
