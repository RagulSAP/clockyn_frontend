'use strict';
/* GROWTH MOCK for e2e/console/growth.spec.js (admin console page pages/growth.html). Hooked into operator-mock.js with a few lines.
 * A faithful copy of the contract of the two attribution reports (operator only):
 *   GET /attribution/reports/daily?from=YYYY-MM-DD&to=YYYY-MM-DD        (India dates, max 366 days, default last 30 days)
 *     -> {success, from, to, days: [{day, registered, meta, google, other, organic, unknown, paying}], totals: {...same keys}}
 *        days ascending, zero filled; meta + google + other + organic + unknown == registered.
 *   GET /attribution/reports/ad-attribution?group_by=platform|campaign|adset|ad&platform=meta|google|other|organic&from=&to=
 *     -> {success, group_by, data: [{platform, campaign_id?, adset_id?, ad_id?, companies, active}], totals: {<platform>: companies}}
 * Errors are real HTTP codes with {"detail": "..."}.
 * The numbers are a pure function of "days ago" (IST), so a spec can work out the expected values with dailyFor() and a few of them
 * are fixed on purpose: today = registered 7 (meta 2, google 1, other 1, organic 3, not tracked 0, paying 1).
 * Control (operator route): POST /gen-dashboard/__growth/state { reset: true, empty: bool, fail: {daily?: {status, detail}, campaigns?: {status, detail}} }
 *   GET /gen-dashboard/__growth/log -> [{report: 'daily'|'campaigns', query: {...}}] of every report call, in order. */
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

const CAMPAIGN_ROWS = [
  { platform: 'google', campaign_id: '9001', adset_id: '7001', ad_id: '5001', companies: 12, active: 9 },
  { platform: 'google', campaign_id: '9001', adset_id: '7002', ad_id: '5002', companies: 8, active: 5 },
  { platform: 'google', campaign_id: '9002', adset_id: null, ad_id: null, companies: 11, active: 6 },
  { platform: 'meta', campaign_id: '6001', adset_id: '6101', ad_id: '6201', companies: 14, active: 8 },
  { platform: 'meta', campaign_id: '6001', adset_id: '6102', ad_id: '6202', companies: 6, active: 4 },
  { platform: 'other', campaign_id: 'newsletter', adset_id: null, ad_id: null, companies: 4, active: 2 },
  { platform: 'organic', campaign_id: null, adset_id: null, ad_id: null, companies: 30, active: 19 },
];

function campaignsFor(groupBy, platform) {
  const rows = CAMPAIGN_ROWS.filter((r) => !platform || r.platform === platform);
  const fields = { platform: [], campaign: ['campaign_id'], adset: ['campaign_id', 'adset_id'], ad: ['campaign_id', 'adset_id', 'ad_id'] }[groupBy];
  const merged = new Map();
  rows.forEach((r) => {
    const keyParts = [r.platform].concat(fields.map((f) => String(r[f])));
    const key = keyParts.join('|');
    const item = merged.get(key) || Object.assign({ platform: r.platform }, ...fields.map((f) => ({ [f]: r[f] })), { companies: 0, active: 0 });
    item.companies += r.companies; item.active += r.active;
    merged.set(key, item);
  });
  const data = Array.from(merged.values());
  const totals = {};
  data.forEach((r) => { totals[r.platform] = (totals[r.platform] || 0) + r.companies; });
  return { success: true, group_by: groupBy, data, totals };
}

function createGrowthMock() {
  const st = { empty: false, fail: {}, log: [] };
  const reset = () => { st.empty = false; st.fail = {}; st.log = []; };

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
      const group = q.group_by || 'platform';
      if (!['platform', 'campaign', 'adset', 'ad'].includes(group)) return [422, { detail: 'group_by must be platform, campaign, adset or ad' }];
      if (q.platform && !['meta', 'google', 'other', 'organic'].includes(q.platform)) return [422, { detail: 'platform must be meta, google, other or organic' }];
      if (st.empty) return [200, { success: true, group_by: group, data: [], totals: {} }];
      return [200, campaignsFor(group, q.platform || '')];
    }
    return null;
  }

  /* POST /gen-dashboard/__growth/state: the operator mock reads the body and calls this */
  function control(body) {
    if (body && body.reset) reset();
    if (body && typeof body.empty === 'boolean') st.empty = body.empty;
    if (body && 'fail' in body) st.fail = body.fail || {};
    return [200, { ok: true }];
  }

  return { handle, control, reset };
}

module.exports = { createGrowthMock, dailyFor, campaignsFor, istToday, addDays, daysBetween };
