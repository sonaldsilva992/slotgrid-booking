import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { Pagination } from '../components/Pagination';
import { TableSkeleton } from '../components/Skeleton';
import { useToast } from '../context/ToastContext';
import { apiRequest, buildQuery } from '../lib/api';
import { formatUtcDateTime } from '../lib/format';
import { AuditLogItem, PaginatedResponse, Pagination as PaginationMeta } from '../types';

export function AuditLogsPage() {
  const toast = useToast();
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });
  const [loading, setLoading] = useState(true);
  const [entityType, setEntityType] = useState('');
  const [page, setPage] = useState(1);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQuery({ page, limit: 20, entityType });
      const res = await apiRequest<PaginatedResponse<AuditLogItem>>(`/api/audit-logs${qs}`);
      setLogs(res.items);
      setPagination(res.pagination);
    } catch (err) {
      toast.error('Failed to load audit logs', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [page, entityType, toast]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Audit Trail</h1>
          <p className="mt-1 text-sm text-slate-500">
            Immutable log of bookings, holds, cancellations, availability edits, and logins for your organization.
          </p>
        </div>
        <select
          className="input-field !w-auto min-w-[200px]"
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All entities</option>
          <option value="booking">Bookings</option>
          <option value="slot_hold">Slot Holds</option>
          <option value="staff_availability">Availability</option>
          <option value="service">Services</option>
          <option value="user">Users</option>
        </select>
      </div>

      {loading ? (
        <TableSkeleton rows={8} cols={5} />
      ) : logs.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No audit events found"
          description="Activity within your organization will appear here automatically."
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Timestamp (UTC)</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Metadata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {formatUtcDateTime(log.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-xs font-semibold text-slate-900">{log.actorName || 'System'}</p>
                      <p className="text-[11px] text-slate-500">{log.actorRole || 'SYSTEM'}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-800">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{log.entityType}</td>
                    <td className="max-w-xs truncate px-4 py-3 font-mono text-[11px] text-slate-500">
                      {log.metadata ? JSON.stringify(log.metadata) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination meta={pagination} onPageChange={setPage} />
        </div>
      )}
    </div>
  );
}
