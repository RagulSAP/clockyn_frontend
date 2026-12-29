'use strict';
/* GROWTH MOCK for e2e/console/growth.spec.js (admin console page pages/growth.html). Hooked into operator-mock.js with a few lines.
 * A faithful copy of the contract of the four attribution reports (operator only):
 *   GET /attribution/reports/daily?from=YYYY-MM-DD&to=YYYY-MM-DD        (India dates, max 366 days, default last 30 days)
 *     -> {success, from, to, days: [{day, registered, meta, google, other, organic, unknown, paying}], totals: {...same keys}}
 *        days ascending, zero filled; meta + google + other + organic + unknown == registered.
 *   GET /attribution/reports/ad-attribution?group_by=platform|campaign|adset|ad&platform=meta|google|other|organic&from=&to=&date_mode=registration|payment
 *     -> {success, group_by, date_mode, from, to, data: [row], totals: {<platform>: companies}, summary: row-figures, unattributed: row-figures,
 *         coverage: {companies, tracked, not_tracked, tracked_pct, revenue, revenue_not_tracked, revenue_tracked_pct}, retention_available}
 *        row = {platform, campaign_id?, adset_id?, ad_id?, companies, active, registered, trial_companies, paying_companies, trial_to_paid_pct, payments,
 *               revenue (net of GST), collected (with GST), first_order_revenue, revenue_per_registered, avg_days_to_first_payment,
 *               active_7, active_7_of, active_30, active_30_of, avg_staff, plan_mix: {plan: payments}}. In payment mode the registered-company
 *        figures (registered, trial_companies, trial_to_paid_pct, revenue_per_registered, avg_days_to_first_payment, active_*) are null and
 *        `companies` = the companies that paid in the period. The same raw sums and the same derivation as router/attribution.py.
 *   GET /attribution/reports/revenue-daily?from=&to=&date_mode=
 *     -> {success, date_mode, from, to, days: [{day, revenue, collected, first_order_revenue, payments, paying_companies, by_platform: {meta, google,
 *         other, organic, unknown}}], totals: {same}}   (days ascending, zero filled)
 *   GET /attribution/reports/meta-events?from=&to=
 *     -> {success, available, from, to, counts: {pending, sent, failed, skipped}, total, sent_value, events: [{event_name, pending, sent, failed, skipped}],
 *         last_error: {event_name, message, attempts, at} | null, last_sent_at, note}
 * Errors are real HTTP codes with {"detail": "..."}.
 * The numbers are a pure function of "days ago" (IST), so a spec can work out the expected values with dailyFor() and a few of them
 * are fixed on purpose: today = registered 7 (meta 2, google 1, other 1, organic 3, not tracked 0, paying 1).
 * Control (operator route): POST /gen-dashboard/__growth/state { reset: true, empty: bool, retention: bool (false = no clickstream table),
 *   meta: 'ok' | 'unavailable' | 'quiet' (no failure), fail: {daily?|campaigns?|revenue?|meta?: {status, detail}} }
 *   GET /gen-dashboard/__growth/log -> [{report: 'daily'|'campaigns'|'revenue'|'meta', query: {...}}] of every report call, in order. */
const IST = 330 * 60000;
const istToday = () => new Date(Date.now() + IST).toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const KEYS = ['registered', 'meta', 'google', 'other', 'organic', 'unknown', 'paying'];

/* the numbers of one day, k = how many days before today (IST) */
function dayRow(day, k) {
  const meta = k % 3 === 0 ? 2 : 0;
  const google = k % 2 === 0 ? 1 : 0;
  const other = k % 7 === 0 ? 1 : 0;
  const organic = k % 5 === 0 ? 3 : 0;
  const unknown = k % 4 === 1 ? 1 : 0;
  const registered = meta + google + other + organic + unknown;
  return { day, registered, meta, google, other, organic, unknown, paying: registered > 0 && k % 6 === 0 ? 1 : 0 };
}

/* what the daily report answers for [from, to] when nothing is wrong */
function dailyFor(from, to, empty) {
  const today = istToday(), days = [], totals = {};
  KEYS.forEach((k) => { totals[k] = 0; });
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const row = empty ? { day: d, registered: 0, meta: 0, google: 0, other: 0, organic: 0, unknown: 0, paying: 0 } : dayRow(d, daysBetween(d, today));
    days.push(row);
    KEYS.forEach((k) => { totals[k] += row[k]; });
  }
  return { success: true, from, to, days, totals };
}

/* the raw sums of the grouped SQL per ad (registration mode); plans = paid invoices per plan */
const raw = (platform, campaign_id, adset_id, ad_id, r, plans) => Object.assign({ platform, campaign_id, adset_id, ad_id, plans }, r);
const CAMPAIGN_ROWS = [
  raw('google', '9001', '7001', '5001', { companies: 12, active: 9, trial_companies: 12, paying_companies: 4, trial_paying: 4, payments: 6, revenue: 8000, collected: 9440, first_order_revenue: 5000, days_sum: 20, days_n: 4, staff_sum: 36, due_7: 12, act_7: 7, due_30: 10, act_30: 4 }, { Core: 4, Prime: 2 }),
  raw('google', '9001', '7002', '5002', { companies: 8, active: 5, trial_companies: 8, paying_companies: 2, trial_paying: 2, payments: 2, revenue: 3000, collected: 3540, first_order_revenue: 3000, days_sum: 6, days_n: 2, staff_sum: 16, due_7: 8, act_7: 4, due_30: 6, act_30: 2 }, { Core: 2 }),
  raw('google', '9002', null, null, { companies: 11, active: 6, trial_companies: 11, paying_companies: 3, trial_paying: 3, payments: 4, revenue: 5500, collected: 6490, first_order_revenue: 4000, days_sum: 9, days_n: 3, staff_sum: 22, due_7: 11, act_7: 5, due_30: 9, act_30: 3 }, { Core: 2, Prime: 2 }),
  raw('meta', '6001', '6101', '6201', { companies: 14, active: 8, trial_companies: 14, paying_companies: 2, trial_paying: 2, payments: 2, revenue: 2400, collected: 2832, first_order_revenue: 2400, days_sum: 8, days_n: 2, staff_sum: 28, due_7: 14, act_7: 6, due_30: 12, act_30: 4 }, { Core: 2 }),
  raw('meta', '6001', '6102', '6202', { companies: 6, active: 4, trial_companies: 6, paying_companies: 0, trial_paying: 0, payments: 0, revenue: 0, collected: 0, first_order_revenue: 0, days_sum: 0, days_n: 0, staff_sum: 9, due_7: 6, act_7: 3, due_30: 5, act_30: 2 }, {}),
  raw('other', 'newsletter', null, null, { companies: 4, active: 2, trial_companies: 4, paying_companies: 1, trial_paying: 1, payments: 1, revenue: 1000, collected: 1180, first_order_revenue: 1000, days_sum: 2, days_n: 1, staff_sum: 5, due_7: 4, act_7: 2, due_30: 3, act_30: 1 }, { Core: 1 }),
  raw('organic', null, null, null, { companies: 30, active: 19, trial_companies: 28, paying_companies: 6, trial_paying: 6, payments: 9, revenue: 12000, collected: 14160, first_order_revenue: 7000, days_sum: 30, days_n: 6, staff_sum: 60, due_7: 30, act_7: 17, due_30: 26, act_30: 12 }, { Core: 5, Prime: 3, Elite: 1 }),
];
/* companies with no recorded source (iPhone, older builds) */
const UNATTRIBUTED = raw(null, null, null, null, { companies: 25, active: 15, trial_companies: 25, paying_companies: 5, trial_paying: 5, payments: 6, revenue: 9000, collected: 10620, first_order_revenue: 6000, days_sum: 15, days_n: 5, staff_sum: 44, due_7: 25, act_7: 12, due_30: 21, act_30: 8 }, { Core: 4, Prime: 2 });

/* the same companies seen by payment date: only those that paid in the period, with part of what they paid */
function asPayments(r) {
  const n = r.paying_companies;
  return Object.assign({}, r, {
    companies: n, active: Math.round(n * 0.8), trial_companies: 0, trial_paying: 0, payments: r.payments, revenue: Math.round(r.revenue * 0.5), collected: Math.round(r.collected * 0.5),
    first_order_revenue: Math.round(r.first_order_revenue * 0.3), days_sum: null, days_n: 0, staff_sum: n * 3, due_7: null, act_7: null, due_30: null, act_30: null,
  });
}

const SUM_KEYS = ['companies', 'active', 'trial_companies', 'paying_companies', 'trial_paying', 'payments', 'revenue', 'collected', 'first_order_revenue', 'days_sum', 'days_n', 'staff_sum', 'due_7', 'act_7', 'due_30', 'act_30'];
const money = (v) => Math.round((v || 0) * 100) / 100;
const pct = (a, b) => (b ? Math.round(1000 * a / b) / 10 : null);
function derive(r, mode, retention) {
  const reg = mode === 'registration', n = r.companies || 0, days = r.days_n || 0;
  const out = {
    companies: n, active: r.active || 0, registered: reg ? n : null, trial_companies: reg ? r.trial_companies : null, paying_companies: r.paying_companies,
    trial_to_paid_pct: reg ? pct(r.trial_paying, r.trial_companies) : null, payments: r.payments, revenue: money(r.revenue), collected: money(r.collected),
    first_order_revenue: money(r.first_order_revenue), revenue_per_registered: reg && n ? money(r.revenue / n) : null,
    avg_days_to_first_payment: reg && days ? Math.round(10 * r.days_sum / days) / 10 : null, avg_staff: n ? Math.round(10 * r.staff_sum / n) / 10 : null,
    plan_mix: Object.fromEntries(Object.entries(r.plans || {}).sort()),
  };
  [7, 30].forEach((d) => {
    out['active_' + d] = reg && retention ? r['act_' + d] : null;
    out['active_' + d + '_of'] = reg && retention ? r['due_' + d] : null;
  });
  return out;
}
function sumRows(rows) {
  const total = { plans: {} };
  SUM_KEYS.forEach((k) => { total[k] = 0; });
  rows.forEach((r) => {
    SUM_KEYS.forEach((k) => { total[k] += r[k] || 0; });
    Object.entries(r.plans || {}).forEach(([p, c]) => { total.plans[p] = (total.plans[p] || 0) + c; });
  });
  return total;
}

function campaignsFor(groupBy, platform, mode = 'registration', retention = true) {
  const reg = mode === 'registration';
  const leaves = CAMPAIGN_ROWS.map((r) => (reg ? r : asPayments(r))).filter((r) => reg || r.companies > 0);
  const lost = reg ? UNATTRIBUTED : asPayments(UNATTRIBUTED);
  const fields = { platform: [], campaign: ['campaign_id'], adset: ['campaign_id', 'adset_id'], ad: ['campaign_id', 'adset_id', 'ad_id'] }[groupBy];
  const merged = new Map();
  leaves.forEach((r) => {
    const key = [r.platform].concat(fields.map((f) => String(r[f]))).join('|');
    const item = merged.get(key) || { head: Object.assign({ platform: r.platform }, ...fields.map((f) => ({ [f]: r[f] }))), parts: [] };
    item.parts.push(r);
    merged.set(key, item);
  });
  let rows = Array.from(merged.values()).map((it) => Object.assign({}, it.head, derive(sumRows(it.parts), mode, retention)));
  if (platform) rows = rows.filter((r) => r.platform === platform);
  rows.sort((a, b) => (reg ? b.companies - a.companies : b.revenue - a.revenue) || String(a.platform).localeCompare(String(b.platform)));
  const totals = {};
  rows.forEach((r) => { totals[r.platform] = (totals[r.platform] || 0) + r.companies; });
  const all = sumRows(leaves.concat([lost]));
  const summary = derive(all, mode, retention), unattributed = derive(sumRows([lost]), mode, retention);
  const tracked = summary.companies - unattributed.companies;
  const coverage = {
    companies: summary.companies, tracked, not_tracked: unattributed.companies, tracked_pct: pct(tracked, summary.companies),
    revenue: summary.revenue, revenue_not_tracked: unattributed.revenue, revenue_tracked_pct: pct(summary.revenue - unattributed.revenue, summary.revenue),
  };
  return { success: true, group_by: groupBy, date_mode: mode, data: rows, totals, summary, unattributed, coverage, retention_available: retention };
}

/* revenue per day: a pure function of "days ago" like the registrations. Today is fixed: by registration day 2000 net (Meta 800, Google 600,
 * Other 0, Organic 400, Not tracked 200), by payment day 1500 net (Meta 600, Google 450, Organic 300, Not tracked 150). */
const BLANK_PLATFORMS = () => ({ meta: 0, google: 0, other: 0, organic: 0, unknown: 0 });
function revenueDay(day, k, mode, empty) {
  const row = { day, revenue: 0, collected: 0, first_order_revenue: 0, payments: 0, paying_companies: 0, by_platform: BLANK_PLATFORMS() };
  if (empty || k % 3 !== 0) return row;
  const base = (mode === 'payment' ? 1500 : 2000) + (k % 5) * 250;
  const meta = Math.round(base * 0.4), google = Math.round(base * 0.3), organic = Math.round(base * 0.2), unknown = base - meta - google - organic;
  return Object.assign(row, { revenue: base, collected: money(base * 1.18), first_order_revenue: Math.round(base * 0.5), payments: (k % 2) + 1, paying_companies: (k % 2) + 1,
    by_platform: { meta, google, other: 0, organic, unknown } });
}
function revenueFor(from, to, mode = 'registration', empty = false) {
  const today = istToday(), days = [];
  const totals = { revenue: 0, collected: 0, first_order_revenue: 0, payments: 0, paying_companies: 0, by_platform: BLANK_PLATFORMS() };
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const row = revenueDay(d, daysBetween(d, today), mode, empty);
    days.push(row);
    ['revenue', 'collected', 'first_order_revenue', 'payments', 'paying_companies'].forEach((k) => { totals[k] += row[k]; });
    Object.keys(totals.by_platform).forEach((k) => { totals.by_platform[k] += row.by_platform[k]; });
  }
  totals.collected = money(totals.collected);
  return { success: true, date_mode: mode, from, to, days, totals };
}

function metaEventsFor(from, to, kind) {
  const base = { success: true, available: true, from, to, note: null };
  if (kind === 'unavailable') {
    return Object.assign(base, { available: false, counts: { pending: 0, sent: 0, failed: 0, skipped: 0 }, total: 0, sent_value: 0, events: [], last_error: null, last_sent_at: null,
      note: 'The Meta event log does not exist yet. Apply the database migration for it; until then nothing is sent.' });
  }
  const failed = kind === 'quiet' ? 0 : 1;
  return Object.assign(base, {
    counts: { pending: 2, sent: 14, failed, skipped: 3 }, total: 2 + 14 + failed + 3, sent_value: 16520,
    events: [{ event_name: 'Purchase', pending: 2, sent: 14, failed, skipped: 3 }],
    last_error: failed ? { event_name: 'Purchase', message: '(#100) Invalid parameter', attempts: 3, at: '2026-12-26T09:30:00+00:00' } : null,
    last_sent_at: '2026-12-27T11:45:00+00:00',
  });
}

function createGrowthMock() {
  const st = { empty: false, fail: {}, log: [], retention: true, meta: 'ok' };
  const reset = () => { st.empty = false; st.fail = {}; st.log = []; st.retention = true; st.meta = 'ok'; };

  function handle(method, path, params) {
    if (path === '/gen-dashboard/__growth/log') return [200, st.log];
    if (method !== 'GET') return null;
    const q = Object.fromEntries(params.entries());

    if (path === '/attribution/reports/daily') {
      st.log.push({ report: 'daily', query: q });
      if (st.fail.daily) return [st.fail.daily.status || 500, { detail: st.fail.daily.detail || 'Report failed' }];
      const to = q.to || istToday(), from = q.from || addDays(to, -29);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return [400, { detail: 'from and to must be dates like 2026-12-24' }];
      if (from > to) return [400, { detail: 'from must not be after to' }];
      if (daysBetween(from, to) + 1 > 366) return [400, { detail: 'The period can be at most 366 days' }];
      return [200, dailyFor(from, to, st.empty)];
    }
    if (path === '/attribution/reports/ad-attribution') {
      st.log.push({ report: 'campaigns', query: q });
      if (st.fail.campaigns) return [st.fail.campaigns.status || 500, { detail: st.fail.campaigns.detail || 'Report failed' }];
      const group = q.group_by || 'platform', mode = q.date_mode || 'registration';
      if (!['platform', 'campaign', 'adset', 'ad'].includes(group)) return [422, { detail: 'group_by must be platform, campaign, adset or ad' }];
      if (q.platform && !['meta', 'google', 'other', 'organic'].includes(q.platform)) return [422, { detail: 'platform must be meta, google, other or organic' }];
      if (!['registration', 'payment'].includes(mode)) return [400, { detail: 'date_mode must be registration or payment' }];
      if (st.empty) {
        const none = { companies: 0, active: 0, registered: mode === 'registration' ? 0 : null, trial_companies: mode === 'registration' ? 0 : null, paying_companies: 0, trial_to_paid_pct: null, payments: 0, revenue: 0, collected: 0,
          first_order_revenue: 0, revenue_per_registered: null, avg_days_to_first_payment: null, avg_staff: null, plan_mix: {}, active_7: null, active_7_of: null, active_30: null, active_30_of: null };
        return [200, { success: true, group_by: group, date_mode: mode, data: [], totals: {}, summary: none, unattributed: none, retention_available: st.retention,
          coverage: { companies: 0, tracked: 0, not_tracked: 0, tracked_pct: null, revenue: 0, revenue_not_tracked: 0, revenue_tracked_pct: null } }];
      }
      return [200, campaignsFor(group, q.platform || '', mode, st.retention)];
    }
    if (path === '/attribution/reports/revenue-daily') {
      st.log.push({ report: 'revenue', query: q });
      if (st.fail.revenue) return [st.fail.revenue.status || 500, { detail: st.fail.revenue.detail || 'Report failed' }];
      const to = q.to || istToday(), from = q.from || addDays(to, -29), mode = q.date_mode || 'registration';
      if (!['registration', 'payment'].includes(mode)) return [400, { detail: 'date_mode must be registration or payment' }];
      if (from > to) return [400, { detail: 'to must not be before from' }];
      return [200, revenueFor(from, to, mode, st.empty)];
    }
    if (path === '/attribution/reports/meta-events') {
      st.log.push({ report: 'meta', query: q });
      if (st.fail.meta) return [st.fail.meta.status || 500, { detail: st.fail.meta.detail || 'Report failed' }];
      const to = q.to || istToday(), from = q.from || addDays(to, -29);
      return [200, metaEventsFor(from, to, st.meta)];
    }
    return null;
  }

  /* POST /gen-dashboard/__growth/state: the operator mock reads the body and calls this */
  function control(body) {
    if (body && body.reset) reset();
    if (body && typeof body.empty === 'boolean') st.empty = body.empty;
    if (body && typeof body.retention === 'boolean') st.retention = body.retention;
    if (body && typeof body.meta === 'string') st.meta = body.meta;
    if (body && 'fail' in body) st.fail = body.fail || {};
    return [200, { ok: true }];
  }

  return { handle, control, reset };
}

module.exports = { createGrowthMock, dailyFor, campaignsFor, revenueFor, metaEventsFor, istToday, addDays, daysBetween };
