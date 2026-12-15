'use strict';

/**
 * Sales dashboards.
 *
 *  GET /api/dashboard/sales   (manager) — company totals for a month, every
 *      staff member's sales against their target, the monthly series for the
 *      chart (this year against last year), the status breakdown behind the
 *      target ring, and the latest bookings.
 *  GET /api/dashboard/me      (staff + manager) — the same shape for the
 *      signed-in person only.
 *  PUT /api/staff-targets/:userId (manager) — set a monthly sales target.
 *
 * Every figure is read from bookings + payments; nothing is estimated:
 *   sales       sum of bookings.total_price for bookings created in the month
 *               whose status is not rejected/cancelled
 *   collected   payments recorded against those same bookings (refunds
 *               subtract), whatever date they were paid
 *   outstanding sales - collected
 * There is no cost per booking stored anywhere in the system, so the routes
 * never report a profit figure.
 */

const express = require('express');
const { getPool } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { requireVisibility } = require('../middleware/visibility');
const { toCsv } = require('../services/csv');
const { buildXlsxReport } = require('../services/xlsx');
const { buildTableReportPdf } = require('../services/pdf');

const router = express.Router();

const EXCLUDED_STATUSES = ['rejected', 'cancelled'];
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const SERIES_MONTHS = 12;

const STATUS_BUCKETS = [
  { key: 'completed', label: 'مكتملة', statuses: ['completed'] },
  { key: 'approved', label: 'معتمدة', statuses: ['approved'] },
  { key: 'pending', label: 'بانتظار الموافقة', statuses: ['pending_manager'] },
  { key: 'dropped', label: 'ملغاة أو مرفوضة', statuses: ['cancelled', 'rejected'] }
];

function monthKey(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function addMonths(month, delta) {
  const [year, mon] = month.split('-').map(Number);
  return monthKey(new Date(Date.UTC(year, mon - 1 + delta, 1)));
}

function monthRange(raw) {
  const fallback = monthKey(new Date());
  const value = String(raw || '').trim();
  const month = MONTH_RE.test(value) ? value : fallback;
  return { month, start: `${month}-01`, next: `${addMonths(month, 1)}-01` };
}

function pct(sales, target) {
  if (!target || target <= 0) return null;
  return Math.round((sales / target) * 1000) / 10;
}

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

function change(current, previous) {
  if (!previous || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/** Revenue streams in the selected creation month. Ticket bookings are counted
 * once from their bookings row; guest_passes only represent issued QR passes.
 * Photography is already included in the event booking total_price. */
async function monthTotals(client, start, next, userId) {
  const result = await client.query(
    `WITH event_bookings AS (
       SELECT b.id, b.total_price, b.user_id
         FROM bookings b
        WHERE b.created_at >= $1::date AND b.created_at < $2::date
          AND b.status <> ALL ($3::text[]) AND b.booking_type <> 'ticket'
          AND ($4::bigint IS NULL OR b.user_id=$4::bigint)
     ), event_paid AS (
       SELECT p.booking_id,SUM(CASE WHEN p.kind='refund' THEN -p.amount ELSE p.amount END)::float8 AS amount
         FROM payments p JOIN event_bookings b ON b.id=p.booking_id GROUP BY p.booking_id
     ), ticket_bookings AS (
       SELECT b.id,b.total_price,b.user_id FROM bookings b
        WHERE b.created_at >= $1::date AND b.created_at < $2::date
          AND b.booking_type='ticket' AND b.payment_status='paid'
          AND b.status <> ALL ($3::text[])
          AND ($4::bigint IS NULL OR b.user_id=$4::bigint)
     ), ticket_paid AS (
       SELECT p.booking_id,SUM(CASE WHEN p.kind='refund' THEN -p.amount ELSE p.amount END)::float8 AS amount
         FROM payments p JOIN ticket_bookings b ON b.id=p.booking_id GROUP BY p.booking_id
     ), quotes AS (
       SELECT COALESCE(SUM((q.quote_snapshot->>'total')::numeric),0)::float8 AS quoted,
              COUNT(*)::int AS count FROM rg_quote_orders q
        WHERE q.created_at >= $1::date AND q.created_at < $2::date
          AND ($4::bigint IS NULL OR q.user_id=$4::bigint)
     )
     SELECT (SELECT COALESCE(SUM(total_price),0)::float8 FROM event_bookings) AS event_sales,
            (SELECT COALESCE(SUM(paid.amount),0)::float8 FROM event_paid paid) AS event_collected,
            (SELECT COUNT(*)::int FROM event_bookings) AS event_bookings,
            (SELECT COALESCE(SUM(total_price),0)::float8 FROM ticket_bookings) AS ticket_sales,
            (SELECT COALESCE(SUM(paid.amount),0)::float8 FROM ticket_paid paid) AS ticket_collected,
            (SELECT COUNT(*)::int FROM ticket_bookings) AS ticket_bookings,
            (SELECT COALESCE(SUM(ticket_count),0)::int FROM bookings b WHERE b.id IN (SELECT id FROM ticket_bookings)) AS tickets_sold,
            (SELECT quoted FROM quotes) AS quote_pipeline,
            (SELECT count FROM quotes) AS quote_count`,
    [start,next,EXCLUDED_STATUSES,userId]
  );
  const r=result.rows[0];
  const eventSales=round2(r.event_sales), eventCollected=round2(r.event_collected);
  const ticketSales=round2(r.ticket_sales), ticketCollected=round2(r.ticket_collected);
  const sales=round2(eventSales+ticketSales), collected=round2(eventCollected+ticketCollected);
  return {
    sales,collected,bookings:Number(r.event_bookings)+Number(r.ticket_bookings),
    outstanding:round2(sales-collected),
    revenueBreakdown:{
      total: sales, collected, outstanding:round2(sales-collected),
      eventBookings:{sales:eventSales,collected:eventCollected,count:Number(r.event_bookings)},
      tickets:{sales:ticketSales,collected:ticketCollected,bookings:Number(r.ticket_bookings),quantity:Number(r.tickets_sold)},
      royalGateQuotes:{quoted:round2(r.quote_pipeline),count:Number(r.quote_count),includedInRevenue:false}
    }
  };
}

/** 12 months ending at `month`, each with this year's and last year's sales. */
async function monthlySeries(client, month, userId) {
  const months = [];
  for (let i = SERIES_MONTHS - 1; i >= 0; i -= 1) months.push(addMonths(month, -i));
  const lastYearMonths = months.map((m) => addMonths(m, -12));
  const from = `${lastYearMonths[0]}-01`;
  const to = `${addMonths(month, 1)}-01`;

  const res = await client.query(
    `SELECT month, SUM(sales)::float8 AS sales FROM (
       SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month, SUM(total_price) AS sales
         FROM bookings WHERE created_at >= $1::date AND created_at < $2::date
          AND status <> ALL ($3::text[]) AND booking_type <> 'ticket'
          AND ($4::bigint IS NULL OR user_id=$4::bigint) GROUP BY 1
       UNION ALL
       SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month, SUM(total_price) AS sales
         FROM bookings WHERE created_at >= $1::date AND created_at < $2::date
          AND status <> ALL ($3::text[]) AND booking_type='ticket' AND payment_status='paid'
          AND ($4::bigint IS NULL OR user_id=$4::bigint) GROUP BY 1
     ) streams GROUP BY month`,
    [from, to, EXCLUDED_STATUSES, userId]
  );
  const byMonth = new Map();
  for (const row of res.rows) byMonth.set(row.month, Number(row.sales));

  return months.map((m, i) => ({
    month: m,
    sales: round2(byMonth.get(m) || 0),
    lastYear: round2(byMonth.get(lastYearMonths[i]) || 0)
  }));
}

/** How the month's bookings sit by status, for the ring's breakdown. */
async function statusBreakdown(client, start, next, userId) {
  const res = await client.query(
    `SELECT status, COUNT(*)::int AS n
       FROM bookings
      WHERE created_at >= $1::date AND created_at < $2::date
        AND ($3::bigint IS NULL OR user_id = $3::bigint)
      GROUP BY 1`,
    [start, next, userId]
  );
  const counts = new Map();
  for (const row of res.rows) counts.set(row.status, Number(row.n));
  return STATUS_BUCKETS.map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    count: bucket.statuses.reduce((sum, s) => sum + (counts.get(s) || 0), 0)
  }));
}

async function recentBookings(client, start, next, userId, limit) {
  const res = await client.query(
    `SELECT b.booking_code, b.client_name, b.party_title,
            to_char(b.requested_date, 'DD/MM/YYYY') AS party_date,
            b.total_price::float8 AS total, b.status, u.full_name AS staff
       FROM bookings b
       JOIN users u ON u.id = b.user_id
      WHERE b.created_at >= $1::date AND b.created_at < $2::date
        AND ($3::bigint IS NULL OR b.user_id = $3::bigint)
      ORDER BY b.created_at DESC
      LIMIT $4`,
    [start, next, userId, limit]
  );
  return res.rows.map((r) => ({
    code: r.booking_code,
    client: r.client_name,
    title: r.party_title,
    date: r.party_date,
    total: Number(r.total),
    status: r.status,
    staff: r.staff
  }));
}

async function loadTargets(client, start) {
  const res = await client.query(
    'SELECT user_id, target_amount::float8 AS target FROM staff_targets WHERE period_month = $1::date',
    [start]
  );
  const map = new Map();
  for (const row of res.rows) map.set(String(row.user_id), Number(row.target));
  return map;
}

router.get('/dashboard/sales', requireRole('manager'), async (req, res, next) => {
  const { month, start, next: nextMonth } = monthRange(req.query.month);
  const prev = monthRange(addMonths(month, -1));
  const client = await getPool().connect();
  try {
    const [perUser, staffRes, targets, series, breakdown, recent, current, previous] = await Promise.all([
      client.query(
        `SELECT user_id,SUM(sales)::float8 AS sales,SUM(collected)::float8 AS collected,SUM(bookings)::int AS bookings
           FROM (
             SELECT b.user_id,SUM(b.total_price)::float8 AS sales,COUNT(*)::int AS bookings,COALESCE(SUM(pay.amount),0)::float8 AS collected
               FROM bookings b LEFT JOIN LATERAL (SELECT SUM(CASE WHEN p.kind='refund' THEN -p.amount ELSE p.amount END) AS amount FROM payments p WHERE p.booking_id=b.id) pay ON true
              WHERE b.created_at >= $1::date AND b.created_at < $2::date AND b.status <> ALL($3::text[]) AND b.booking_type <> 'ticket' GROUP BY b.user_id
             UNION ALL
             SELECT b.user_id,SUM(b.total_price)::float8,COUNT(*)::int,COALESCE(SUM(pay.amount),0)::float8
               FROM bookings b LEFT JOIN LATERAL (SELECT SUM(CASE WHEN p.kind='refund' THEN -p.amount ELSE p.amount END) AS amount FROM payments p WHERE p.booking_id=b.id) pay ON true
              WHERE b.created_at >= $1::date AND b.created_at < $2::date AND b.status <> ALL($3::text[]) AND b.booking_type='ticket' AND b.payment_status='paid' GROUP BY b.user_id
           ) streams GROUP BY user_id`,
        [start,nextMonth,EXCLUDED_STATUSES]
      ),
      client.query(
        `SELECT id, full_name, role FROM users
          WHERE is_active AND role IN ('staff', 'manager')
          ORDER BY role DESC, full_name`
      ),
      loadTargets(client, start),
      monthlySeries(client, month, null),
      statusBreakdown(client, start, nextMonth, null),
      recentBookings(client, start, nextMonth, null, 8),
      monthTotals(client, start, nextMonth, null),
      monthTotals(client, prev.start, prev.next, null)
    ]);

    const byUser = new Map();
    for (const row of perUser.rows) {
      byUser.set(String(row.user_id), {
        sales: round2(row.sales),
        collected: round2(row.collected),
        bookings: Number(row.bookings)
      });
    }

    const empty = { sales: 0, collected: 0, bookings: 0 };
    const staff = staffRes.rows
      .filter((u) => u.role === 'staff')
      .map((u) => {
        const nums = byUser.get(String(u.id)) || empty;
        const target = targets.get(String(u.id)) || 0;
        return {
          userId: String(u.id),
          name: u.full_name,
          sales: nums.sales,
          collected: nums.collected,
          outstanding: round2(nums.sales - nums.collected),
          bookings: nums.bookings,
          target,
          percent: pct(nums.sales, target)
        };
      })
      .sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name, 'ar'));

    const staffSales = round2(staff.reduce((sum, s) => sum + s.sales, 0));
    const targetSum = staff.reduce((sum, s) => sum + s.target, 0);


    res.json({
      month,
      currency: 'EGP',
      greeting: { name: (req.user && req.user.full_name) || '' },
      totals: {
        ...current,
        revenueBreakdown: current.revenueBreakdown,
        ticketRevenue: current.revenueBreakdown.tickets.sales,
        staffCount: staff.length,
        targetSum,
        targetPercent: pct(staffSales, targetSum),
        staffSales
      },
      changes: {
        sales: change(current.sales, previous.sales),
        collected: change(current.collected, previous.collected),
        bookings: change(current.bookings, previous.bookings),
        outstanding: change(current.outstanding, previous.outstanding)
      },
      ring: {
        target: targetSum,
        sales: staffSales,
        percent: pct(staffSales, targetSum)
      },
      breakdown,
      series,
      staff,
      recent,
      trend: series.slice(-6).map((s) => ({ month: s.month, sales: s.sales, bookings: 0 }))
    });
  } catch (err) {
    next(err);
  } finally {
    client.release();
  }
});

router.get('/dashboard/me', requireRole('staff', 'manager'), requireVisibility('staff', 'reports'), async (req, res, next) => {
  const { month, start, next: nextMonth } = monthRange(req.query.month);
  const prev = monthRange(addMonths(month, -1));
  const userId = req.user.id;
  const client = await getPool().connect();
  try {
    const [targets, series, breakdown, recent, current, previous, me, peers] = await Promise.all([
      loadTargets(client, start),
      monthlySeries(client, month, userId),
      statusBreakdown(client, start, nextMonth, userId),
      recentBookings(client, start, nextMonth, userId, 25),
      monthTotals(client, start, nextMonth, userId),
      monthTotals(client, prev.start, prev.next, userId),
      client.query('SELECT id, full_name, role FROM users WHERE id = $1::bigint', [userId]),
      client.query(
        `WITH streams AS (
           SELECT user_id,SUM(sales)::float8 AS sales FROM (
             SELECT user_id,SUM(total_price)::float8 AS sales FROM bookings WHERE created_at >= $1::date AND created_at < $2::date AND status <> ALL($3::text[]) AND booking_type <> 'ticket' GROUP BY user_id
             UNION ALL
             SELECT user_id,SUM(total_price)::float8 FROM bookings WHERE created_at >= $1::date AND created_at < $2::date AND status <> ALL($3::text[]) AND booking_type='ticket' AND payment_status='paid' GROUP BY user_id
           ) src GROUP BY user_id
         ) SELECT u.id,COALESCE(streams.sales,0)::float8 AS sales FROM users u LEFT JOIN streams ON streams.user_id=u.id WHERE u.is_active AND u.role='staff'`,
        [start,nextMonth,EXCLUDED_STATUSES]
      )
    ]);

    const target = targets.get(String(userId)) || 0;
    const ranked = peers.rows.map((p) => ({id:String(p.id),sales:Number(p.sales)})).sort((a,b)=>b.sales-a.sales||a.id.localeCompare(b.id));
    const rank = ranked.findIndex((p) => p.id === String(userId)) + 1;

    res.json({
      month,
      currency: 'EGP',
      greeting: { name: me.rows[0] ? me.rows[0].full_name : '' },
      me: {
        userId: String(userId),
        name: me.rows[0] ? me.rows[0].full_name : '',
        sales: current.sales,
        collected: current.collected,
        outstanding: current.outstanding,
        bookings: current.bookings,
        revenueBreakdown: current.revenueBreakdown,
        target,
        percent: pct(current.sales, target),
        rank: rank > 0 ? rank : null,
        staffCount: ranked.length
      },
      changes: {
        sales: change(current.sales, previous.sales),
        collected: change(current.collected, previous.collected),
        bookings: change(current.bookings, previous.bookings),
        outstanding: change(current.outstanding, previous.outstanding)
      },
      ring: { target, sales: current.sales, percent: pct(current.sales, target) },
      breakdown,
      series,
      trend: series.slice(-6).map((s) => ({ month: s.month, sales: s.sales, bookings: 0 })),
      bookings: recent.map((r) => ({
        code: r.code,
        title: r.title,
        client: r.client,
        date: r.date,
        status: r.status,
        total: r.total,
        collected: 0
      })),
      recent
    });
  } catch (err) {
    next(err);
  } finally {
    client.release();
  }
});

router.put('/staff-targets/:userId', requireRole('manager'), async (req, res, next) => {
  const userId = Number(req.params.userId);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'معرّف الموظف غير صحيح.' });
  }
  const { month, start } = monthRange(req.body && req.body.month);
  const raw = req.body && req.body.target;
  const target = Number(raw);
  if (!Number.isFinite(target) || target < 0 || target > 10000000) {
    return res.status(400).json({ error: 'اكتب تارجت صحيح (من 0 إلى 10,000,000 ج.م).' });
  }
  const client = await getPool().connect();
  try {
    const userRes = await client.query('SELECT id, role FROM users WHERE id = $1::bigint', [userId]);
    if (userRes.rowCount === 0) return res.status(404).json({ error: 'الموظف غير موجود.' });
    const saved = await client.query(
      `INSERT INTO staff_targets (user_id, period_month, target_amount, updated_by, updated_at)
       VALUES ($1::bigint, $2::date, $3::numeric, $4::bigint, now())
       ON CONFLICT (user_id, period_month)
       DO UPDATE SET target_amount = EXCLUDED.target_amount,
                     updated_by = EXCLUDED.updated_by,
                     updated_at = now()
       RETURNING user_id, period_month, target_amount::float8 AS target`,
      [userId, start, target, req.user.id]
    );
    res.json({
      userId: String(saved.rows[0].user_id),
      month,
      target: Number(saved.rows[0].target)
    });
  } catch (err) {
    next(err);
  } finally {
    client.release();
  }
});

// Export attendance sheet (guest passes) as Excel-compatible UTF-8 CSV
router.get('/dashboard/export/attendance', requireRole('manager', 'staff'), requireVisibility('staff', 'reports'), async (req, res, next) => {
  try {
    const eventId = Number(req.query.eventId);
    const offerId = Number(req.query.offerId);
    const params = [];
    const filters = [];
    if (Number.isInteger(eventId) && eventId > 0) {
      params.push(eventId);
      filters.push(`b.event_id = $${params.length}`);
    }
    if (Number.isInteger(offerId) && offerId > 0) {
      params.push(offerId);
      filters.push(`b.offer_id = $${params.length}`);
    }
    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const result = await getPool().query(
      `SELECT gp.id, gp.guest_name, gp.qr_token, gp.is_active, gp.scan_count,
              to_char(gp.first_scanned_at, 'YYYY-MM-DD HH24:MI') AS first_scanned_at,
              b.booking_code, b.client_name, b.client_phone, b.party_title, b.status AS booking_status
         FROM guest_passes gp
         JOIN bookings b ON b.id = gp.booking_id
         ${whereClause}
        ORDER BY gp.id DESC
        LIMIT 5000`,
      params
    );

    const headers = [
      'Ticket ID', 'Booking Code', 'Customer', 'Phone', 'Guest Name',
      'Party / Offer', 'Ticket Status', 'Scan Count', 'First Scan', 'QR Token'
    ];
    const rows = result.rows.map((r) => [
      r.id,
      r.booking_code || '',
      r.client_name || '',
      r.client_phone || '',
      r.guest_name || '',
      r.party_title || '',
      r.is_active ? (r.scan_count > 0 ? 'Checked In' : 'Active') : 'Cancelled',
      Number(r.scan_count || 0),
      r.first_scanned_at || '',
      r.qr_token || ''
    ]);

    const format = String(req.query.format || 'excel').trim().toLowerCase();
    if (format === 'pdf') {
      const pdfBuf = await buildTableReportPdf({
        title: 'Party & Ticket Attendance Report',
        subtitle: `Total Records: ${rows.length}`,
        headers,
        rows
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="attendance-report.pdf"');
      return res.send(pdfBuf);
    }
    if (format === 'csv') {
      const csv = toCsv(headers, rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="attendance-report.csv"');
      return res.send(csv);
    }
    const xlsxBuf = buildXlsxReport({
      title: 'Party & Ticket Attendance Report',
      headers,
      rows
    });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="attendance-report.xlsx"');
    return res.send(xlsxBuf);
  } catch (err) {
    return next(err);
  }
});

// Export monthly sales & payments report as Excel-compatible UTF-8 CSV
router.get('/dashboard/export/sales', requireRole('manager'), async (req, res, next) => {
  try {
    const { month, start, next: nextMonth } = monthRange(req.query.month);
    const result = await getPool().query(
      `SELECT b.booking_code, b.booking_type, b.client_name, b.client_phone,
              COALESCE(NULLIF(b.custom_venue, ''), b.party_title, '') AS venue_or_party,
              to_char(b.requested_date, 'YYYY-MM-DD') AS requested_date,
              b.status, b.payment_status, b.payment_method,
              b.total_price::float8 AS total_price,
              (COALESCE(b.discount_amount, 0) + COALESCE(b.loyalty_discount_amount, 0))::float8 AS discount_total,
              COALESCE((
                SELECT SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END)
                  FROM payments p
                 WHERE p.booking_id = b.id
              ), 0)::float8 AS paid_amount,
              to_char(b.created_at, 'YYYY-MM-DD HH24:MI') AS created_at
         FROM bookings b
        WHERE b.created_at >= $1::date AND b.created_at < $2::date
        ORDER BY b.created_at DESC
        LIMIT 5000`,
      [start, nextMonth]
    );

    const headers = [
      'Booking Code', 'Type', 'Customer', 'Phone', 'Party / Venue',
      'Event Date', 'Status', 'Payment Status', 'Method',
      'Total (EGP)', 'Discount (EGP)', 'Paid (EGP)', 'Remaining (EGP)', 'Created At'
    ];
    const rows = result.rows.map((r) => {
      const total = Number(r.total_price || 0);
      const paid = r.payment_status === 'paid'
        ? Math.max(total, Number(r.paid_amount || 0))
        : Number(r.paid_amount || 0);
      const remaining = Math.max(0, total - paid);
      return [
        r.booking_code || '',
        r.booking_type || '',
        r.client_name || '',
        r.client_phone || '',
        r.venue_or_party || '',
        r.requested_date || '',
        r.status || '',
        r.payment_status || '',
        r.payment_method || '',
        total,
        Number(r.discount_total || 0),
        paid,
        remaining,
        r.created_at || ''
      ];
    });

    const format = String(req.query.format || 'excel').trim().toLowerCase();
    if (format === 'pdf') {
      const pdfBuf = await buildTableReportPdf({
        title: `Sales & Payments Report (${month})`,
        subtitle: `Total Bookings: ${rows.length}`,
        headers,
        rows
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="sales-report-${month}.pdf"`);
      return res.send(pdfBuf);
    }
    if (format === 'csv') {
      const csv = toCsv(headers, rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="sales-report-${month}.csv"`);
      return res.send(csv);
    }
    const xlsxBuf = buildXlsxReport({
      title: `Sales & Payments Report (${month})`,
      headers,
      rows
    });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="sales-report-${month}.xlsx"`);
    return res.send(xlsxBuf);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
