import { RowDataPacket } from 'mysql2/promise';
import { queryRows } from '../config/database';
import { addDays, toSqlUtc, toUtcDateString } from '../utils/time';

interface ReportFilter {
  organizationId: string;
  dateFrom?: string;
  dateTo?: string;
  staffId?: string;
}

function resolveDateRange(filter: ReportFilter): { dateFrom: string; dateTo: string } {
  const today = new Date();
  const dateFrom = filter.dateFrom ?? toUtcDateString(addDays(today, -6));
  const dateTo = filter.dateTo ?? toUtcDateString(addDays(today, 3));
  return { dateFrom, dateTo };
}

interface OverviewRow extends RowDataPacket {
  total_bookings: number;
  confirmed_bookings: number;
  completed_bookings: number;
  cancelled_bookings: number;
  no_show_bookings: number;
  pending_bookings: number;
  realized_revenue_cents: number;
  projected_revenue_cents: number;
  booked_minutes: number;
  cancellation_rate_pct: number;
  completion_rate_pct: number;
  active_holds: number;
}

export async function getReportsOverview(filter: ReportFilter) {
  const { dateFrom, dateTo } = resolveDateRange(filter);
  const startSql = `${dateFrom} 00:00:00.000`;
  const endSql = `${dateTo} 23:59:59.999`;
  const staffFilter = filter.staffId ? 'AND b.staff_id = ?' : '';
  const params: unknown[] = [filter.organizationId, startSql, endSql];
  if (filter.staffId) params.push(filter.staffId);

  const rows = await queryRows<OverviewRow>(
    `WITH scoped_bookings AS (
       SELECT b.status, b.price_cents, b.duration_minutes
       FROM bookings b
       WHERE b.organization_id = ?
         AND b.slot_start_utc >= ?
         AND b.slot_start_utc <= ?
         ${staffFilter}
     ),
     active_hold_counts AS (
       SELECT COUNT(*) AS active_holds
       FROM slot_holds h
       WHERE h.organization_id = ?
         AND h.expires_at > ?
     )
     SELECT
       COUNT(sb.status) AS total_bookings,
       COALESCE(SUM(CASE WHEN sb.status = 'CONFIRMED' THEN 1 ELSE 0 END), 0) AS confirmed_bookings,
       COALESCE(SUM(CASE WHEN sb.status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS completed_bookings,
       COALESCE(SUM(CASE WHEN sb.status = 'CANCELLED' THEN 1 ELSE 0 END), 0) AS cancelled_bookings,
       COALESCE(SUM(CASE WHEN sb.status = 'NO_SHOW'   THEN 1 ELSE 0 END), 0) AS no_show_bookings,
       COALESCE(SUM(CASE WHEN sb.status = 'PENDING'   THEN 1 ELSE 0 END), 0) AS pending_bookings,
       COALESCE(SUM(CASE WHEN sb.status = 'COMPLETED' THEN sb.price_cents ELSE 0 END), 0) AS realized_revenue_cents,
       COALESCE(SUM(CASE WHEN sb.status IN ('PENDING', 'CONFIRMED', 'COMPLETED') THEN sb.price_cents ELSE 0 END), 0) AS projected_revenue_cents,
       COALESCE(SUM(CASE WHEN sb.status IN ('PENDING', 'CONFIRMED', 'COMPLETED') THEN sb.duration_minutes ELSE 0 END), 0) AS booked_minutes,
       CASE
         WHEN COUNT(sb.status) = 0 THEN 0
         ELSE ROUND(100.0 * SUM(CASE WHEN sb.status = 'CANCELLED' THEN 1 ELSE 0 END) / COUNT(sb.status), 1)
       END AS cancellation_rate_pct,
       CASE
         WHEN COUNT(sb.status) = 0 THEN 0
         ELSE ROUND(100.0 * SUM(CASE WHEN sb.status = 'COMPLETED' THEN 1 ELSE 0 END) / COUNT(sb.status), 1)
       END AS completion_rate_pct,
       (SELECT active_holds FROM active_hold_counts) AS active_holds
     FROM scoped_bookings sb`,
    [...params, filter.organizationId, toSqlUtc(new Date())]
  );

  const r = rows[0];
  return {
    dateFrom,
    dateTo,
    totalBookings: Number(r.total_bookings),
    confirmedBookings: Number(r.confirmed_bookings),
    completedBookings: Number(r.completed_bookings),
    cancelledBookings: Number(r.cancelled_bookings),
    noShowBookings: Number(r.no_show_bookings),
    pendingBookings: Number(r.pending_bookings),
    realizedRevenueCents: Number(r.realized_revenue_cents),
    projectedRevenueCents: Number(r.projected_revenue_cents),
    bookedMinutes: Number(r.booked_minutes),
    cancellationRatePct: Number(r.cancellation_rate_pct),
    completionRatePct: Number(r.completion_rate_pct),
    activeHolds: Number(r.active_holds),
  };
}

interface DailyUtilizationRow extends RowDataPacket {
  report_date: string;
  available_minutes: number;
  booked_minutes: number;
  total_bookings: number;
  completed_bookings: number;
  cancelled_bookings: number;
  no_show_bookings: number;
  revenue_cents: number;
  utilization_pct: number;
  cancellation_rate_pct: number;
}

/**
 * Daily utilization report using pure standard SQL:
 * - WITH RECURSIVE date_spine CTE
 * - JOINs to staff_availability and bookings
 * - CASE WHEN conditional aggregations
 * - GROUP BY report_date
 */
export async function getDailyUtilizationReport(filter: ReportFilter) {
  const { dateFrom, dateTo } = resolveDateRange(filter);
  const availStaffFilter = filter.staffId ? 'AND sa.staff_id = ?' : '';
  const bookingStaffFilter = filter.staffId ? 'AND b.staff_id = ?' : '';

  const params: unknown[] = [dateFrom, dateTo, filter.organizationId];
  if (filter.staffId) params.push(filter.staffId);
  params.push(filter.organizationId, `${dateFrom} 00:00:00.000`, `${dateTo} 23:59:59.999`);
  if (filter.staffId) params.push(filter.staffId);

  const rows = await queryRows<DailyUtilizationRow>(
    `WITH RECURSIVE date_spine AS (
       SELECT CAST(? AS DATE) AS report_date
       UNION ALL
       SELECT DATE_ADD(report_date, INTERVAL 1 DAY)
       FROM date_spine
       WHERE report_date < CAST(? AS DATE)
     ),
     daily_availability AS (
       SELECT
         ds.report_date,
         COALESCE(SUM(sa.end_minute - sa.start_minute), 0) AS available_minutes
       FROM date_spine ds
       LEFT JOIN staff_availability sa
         ON sa.organization_id = ?
        AND sa.is_active = 1
        AND sa.day_of_week = (DAYOFWEEK(ds.report_date) - 1)
        ${availStaffFilter}
       GROUP BY ds.report_date
     ),
     daily_bookings AS (
       SELECT
         CAST(b.slot_start_utc AS DATE) AS report_date,
         COUNT(*) AS total_bookings,
         SUM(CASE WHEN b.status IN ('PENDING', 'CONFIRMED', 'COMPLETED') THEN b.duration_minutes ELSE 0 END) AS booked_minutes,
         SUM(CASE WHEN b.status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_bookings,
         SUM(CASE WHEN b.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled_bookings,
         SUM(CASE WHEN b.status = 'NO_SHOW'   THEN 1 ELSE 0 END) AS no_show_bookings,
         SUM(CASE WHEN b.status = 'COMPLETED' THEN b.price_cents ELSE 0 END) AS revenue_cents
       FROM bookings b
       WHERE b.organization_id = ?
         AND b.slot_start_utc >= ?
         AND b.slot_start_utc <= ?
         ${bookingStaffFilter}
       GROUP BY CAST(b.slot_start_utc AS DATE)
     )
     SELECT
       CAST(da.report_date AS CHAR) AS report_date,
       da.available_minutes,
       COALESCE(db.booked_minutes, 0) AS booked_minutes,
       COALESCE(db.total_bookings, 0) AS total_bookings,
       COALESCE(db.completed_bookings, 0) AS completed_bookings,
       COALESCE(db.cancelled_bookings, 0) AS cancelled_bookings,
       COALESCE(db.no_show_bookings, 0) AS no_show_bookings,
       COALESCE(db.revenue_cents, 0) AS revenue_cents,
       CASE
         WHEN da.available_minutes = 0 THEN 0
         ELSE ROUND(100.0 * COALESCE(db.booked_minutes, 0) / da.available_minutes, 1)
       END AS utilization_pct,
       CASE
         WHEN COALESCE(db.total_bookings, 0) = 0 THEN 0
         ELSE ROUND(100.0 * COALESCE(db.cancelled_bookings, 0) / db.total_bookings, 1)
       END AS cancellation_rate_pct
     FROM daily_availability da
     LEFT JOIN daily_bookings db ON db.report_date = da.report_date
     ORDER BY da.report_date ASC`,
    params
  );

  return rows.map((r) => ({
    date: r.report_date,
    availableMinutes: Number(r.available_minutes),
    bookedMinutes: Number(r.booked_minutes),
    totalBookings: Number(r.total_bookings),
    completedBookings: Number(r.completed_bookings),
    cancelledBookings: Number(r.cancelled_bookings),
    noShowBookings: Number(r.no_show_bookings),
    revenueCents: Number(r.revenue_cents),
    utilizationPct: Number(r.utilization_pct),
    cancellationRatePct: Number(r.cancellation_rate_pct),
  }));
}

interface ServicePerformanceRow extends RowDataPacket {
  service_id: string;
  service_name: string;
  color_hex: string;
  price_cents: number;
  total_bookings: number;
  confirmed_bookings: number;
  completed_bookings: number;
  cancelled_bookings: number;
  no_show_bookings: number;
  realized_revenue_cents: number;
  projected_revenue_cents: number;
  cancellation_rate_pct: number;
  completion_rate_pct: number;
}

export async function getServicePerformanceReport(filter: ReportFilter) {
  const { dateFrom, dateTo } = resolveDateRange(filter);
  const staffFilter = filter.staffId ? 'AND b.staff_id = ?' : '';
  const params: unknown[] = [
    `${dateFrom} 00:00:00.000`,
    `${dateTo} 23:59:59.999`,
  ];
  if (filter.staffId) params.push(filter.staffId);
  params.push(filter.organizationId);

  const rows = await queryRows<ServicePerformanceRow>(
    `WITH service_agg AS (
       SELECT
         s.id AS service_id,
         s.name AS service_name,
         s.color_hex,
         s.price_cents,
         COUNT(b.id) AS total_bookings,
         COALESCE(SUM(CASE WHEN b.status = 'CONFIRMED' THEN 1 ELSE 0 END), 0) AS confirmed_bookings,
         COALESCE(SUM(CASE WHEN b.status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS completed_bookings,
         COALESCE(SUM(CASE WHEN b.status = 'CANCELLED' THEN 1 ELSE 0 END), 0) AS cancelled_bookings,
         COALESCE(SUM(CASE WHEN b.status = 'NO_SHOW'   THEN 1 ELSE 0 END), 0) AS no_show_bookings,
         COALESCE(SUM(CASE WHEN b.status = 'COMPLETED' THEN b.price_cents ELSE 0 END), 0) AS realized_revenue_cents,
         COALESCE(SUM(CASE WHEN b.status IN ('PENDING', 'CONFIRMED', 'COMPLETED') THEN b.price_cents ELSE 0 END), 0) AS projected_revenue_cents
       FROM services s
       LEFT JOIN bookings b
         ON b.service_id = s.id
        AND b.organization_id = s.organization_id
        AND b.slot_start_utc >= ?
        AND b.slot_start_utc <= ?
        ${staffFilter}
       WHERE s.organization_id = ?
       GROUP BY s.id, s.name, s.color_hex, s.price_cents
     )
     SELECT
       service_id, service_name, color_hex, price_cents,
       total_bookings, confirmed_bookings, completed_bookings,
       cancelled_bookings, no_show_bookings,
       realized_revenue_cents, projected_revenue_cents,
       CASE WHEN total_bookings = 0 THEN 0
            ELSE ROUND(100.0 * cancelled_bookings / total_bookings, 1)
       END AS cancellation_rate_pct,
       CASE WHEN total_bookings = 0 THEN 0
            ELSE ROUND(100.0 * completed_bookings / total_bookings, 1)
       END AS completion_rate_pct
     FROM service_agg
     ORDER BY realized_revenue_cents DESC, total_bookings DESC`,
    params
  );

  return rows.map((r) => ({
    serviceId: r.service_id,
    serviceName: r.service_name,
    colorHex: r.color_hex,
    priceCents: Number(r.price_cents),
    totalBookings: Number(r.total_bookings),
    confirmedBookings: Number(r.confirmed_bookings),
    completedBookings: Number(r.completed_bookings),
    cancelledBookings: Number(r.cancelled_bookings),
    noShowBookings: Number(r.no_show_bookings),
    realizedRevenueCents: Number(r.realized_revenue_cents),
    projectedRevenueCents: Number(r.projected_revenue_cents),
    cancellationRatePct: Number(r.cancellation_rate_pct),
    completionRatePct: Number(r.completion_rate_pct),
  }));
}

interface StaffSummaryRow extends RowDataPacket {
  staff_id: string;
  staff_name: string;
  job_title: string | null;
  total_bookings: number;
  completed_bookings: number;
  cancelled_bookings: number;
  booked_minutes: number;
  realized_revenue_cents: number;
  cancellation_rate_pct: number;
}

export async function getStaffSummaryReport(filter: ReportFilter) {
  const { dateFrom, dateTo } = resolveDateRange(filter);

  const rows = await queryRows<StaffSummaryRow>(
    `WITH staff_stats AS (
       SELECT
         u.id AS staff_id,
         u.full_name AS staff_name,
         u.job_title,
         COUNT(b.id) AS total_bookings,
         COALESCE(SUM(CASE WHEN b.status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS completed_bookings,
         COALESCE(SUM(CASE WHEN b.status = 'CANCELLED' THEN 1 ELSE 0 END), 0) AS cancelled_bookings,
         COALESCE(SUM(CASE WHEN b.status IN ('PENDING', 'CONFIRMED', 'COMPLETED') THEN b.duration_minutes ELSE 0 END), 0) AS booked_minutes,
         COALESCE(SUM(CASE WHEN b.status = 'COMPLETED' THEN b.price_cents ELSE 0 END), 0) AS realized_revenue_cents
       FROM users u
       LEFT JOIN bookings b
         ON b.staff_id = u.id
        AND b.organization_id = u.organization_id
        AND b.slot_start_utc >= ?
        AND b.slot_start_utc <= ?
       WHERE u.organization_id = ? AND u.role = 'STAFF'
       GROUP BY u.id, u.full_name, u.job_title
     )
     SELECT
       staff_id, staff_name, job_title,
       total_bookings, completed_bookings, cancelled_bookings,
       booked_minutes, realized_revenue_cents,
       CASE WHEN total_bookings = 0 THEN 0
            ELSE ROUND(100.0 * cancelled_bookings / total_bookings, 1)
       END AS cancellation_rate_pct
     FROM staff_stats
     ORDER BY realized_revenue_cents DESC, total_bookings DESC`,
    [`${dateFrom} 00:00:00.000`, `${dateTo} 23:59:59.999`, filter.organizationId]
  );

  return rows.map((r) => ({
    staffId: r.staff_id,
    staffName: r.staff_name,
    jobTitle: r.job_title,
    totalBookings: Number(r.total_bookings),
    completedBookings: Number(r.completed_bookings),
    cancelledBookings: Number(r.cancelled_bookings),
    bookedMinutes: Number(r.booked_minutes),
    realizedRevenueCents: Number(r.realized_revenue_cents),
    cancellationRatePct: Number(r.cancellation_rate_pct),
  }));
}
