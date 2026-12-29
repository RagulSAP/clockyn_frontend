'use strict';
/* Admin web console: the Growth page (pages/growth.html): companies that registered per day and where they came from, what they paid (revenue,
 * collected, first orders, plan mix), the revenue-per-day chart, the campaign and ad table, the registration-date / payment-date switch, the
 * Meta event health card and the exports. Runs against e2e/console/operator-mock.js + growth-mock.js (the attribution reports, see growth-mock.js).
 *
 * The page loads SheetJS / jsPDF from a CDN. The suite blocks every outside request, so for the export tests:
 *   - Excel: the real SheetJS from node_modules is served for the CDN address and the downloaded .xlsx is read back;
 *   - PDF: a recording stand-in is served: the test checks WHAT is handed to the PDF (table rows, file name), not the drawing. */
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const XLSX = require('xlsx');
const { dailyFor, campaignsFor, revenueFor, istToday, addDays } = require('./growth-mock');

const API = 'http://127.0.0.1:' + (process.env.CONSOLE_API_PORT || 8891);
const XLSX_BROWSER = fs.readFileSync(path.join(path.dirname(require.resolve('xlsx/package.json')), 'dist', 'xlsx.full.min.js'), 'utf8');

const PDF_STUB = `
(function () {
  function Doc(opts) { this.calls = []; this.tables = []; this.opts = opts; this.internal = { pageSize: { getWidth: function () { return 842; }, getHeight: function () { return 595; } } }; }
  var rec = function (n) { return function () { this.calls.push([n].concat([].slice.call(arguments))); return this; }; };
  ['setFontSize', 'setTextColor', 'text', 'addPage', 'setPage'].forEach(function (n) { Doc.prototype[n] = rec(n); });
  Doc.prototype.autoTable = function (o) { this.tables.push({ head: o.head, body: o.body, startY: o.startY }); this.lastAutoTable = { finalY: (o.startY || 0) + 60 }; };
  Doc.prototype.save = function (name) { window.__pdf = { name: name, tables: this.tables, calls: this.calls, opts: this.opts }; };
  var jsPDF = function (o) { return new Doc(o); };
  window.jspdf = { jsPDF: jsPDF };
})();`;

const fmt = (v) => Number(v).toLocaleString('en-IN');
const inr = (v) => '\u20B9' + Number(v).toLocaleString('en-IN', { minimumFractionDigits: Math.round(v * 100) % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 });
const TODAY = () => istToday();
const FROM30 = () => addDays(istToday(), -29);

async function opState(request, body) { expect((await request.post(API + '/__op/state', { data: body })).ok()).toBeTruthy(); }
async function growthState(request, body) { expect((await request.post(API + '/gen-dashboard/__growth/state', { data: body })).ok()).toBeTruthy(); }
async function growthLog(request) { return (await request.get(API + '/gen-dashboard/__growth/log')).json(); }

async function blockOutside(page, { xlsx = false, pdf = false } = {}) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: '' }));
  if (xlsx) await page.route('https://cdn.sheetjs.com/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: XLSX_BROWSER }));
  if (pdf) {
    await page.route('https://cdnjs.cloudflare.com/ajax/libs/jspdf/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: PDF_STUB }));
    await page.route('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
  }
}
async function login(page) {
  await page.goto('/pages/login.html');
  await page.locator('#email').fill('admin@clockyn.test');
  await page.locator('#loginBtn').click();
  await expect(page.locator('#otpGroup')).toBeVisible();
  await page.locator('.otp-box').first().click();
  await page.keyboard.type('123456');
  await page.locator('#loginBtn').click();
  await page.waitForURL(/dashboard\.html$/);
}
/* signs in, opens Growth and waits for `ready` (the totals row by default); returns the list of page errors seen */
async function openGrowth(page, libs, ready = '#daily-total') {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await blockOutside(page, libs);
  await login(page);
  await page.goto('/pages/growth.html');
  await expect(page.locator(ready)).toBeVisible();
  return errors;
}
const kpi = (page, key) => page.locator('#kpi-' + key + ' .stat-val');
const rows = (page) => page.locator('#daily-body tr[data-day]');
const col = (page, day) => page.locator('.bar-col[data-day="' + day + '"]');
const rcol = (page, day) => page.locator('.rev-col[data-day="' + day + '"]');
const cells = async (row) => (await row.locator('td').allTextContents()).map((t) => t.trim());
const heads = async (page, sel) => (await page.locator(sel + ' th').allTextContents()).map((t) => t.trim());
const cssColor = (page, v) => page.evaluate((name) => {
  const d = document.createElement('div'); d.style.color = 'var(' + name + ')'; document.body.appendChild(d);
  const c = getComputedStyle(d).color; d.remove(); return c;
}, v);

test.beforeEach(async ({ request }) => { await opState(request, { reset: true }); });

/* ───────────────────────────── menu ───────────────────────────── */
test('Growth is in the menu right before Clickstream and is the highlighted item on its own page', async ({ page }) => {
  const errors = await openGrowth(page);
  const labels = (await page.locator('#app-sidebar .nav-label').allTextContents()).map((t) => t.trim());
  expect(labels).toContain('Growth');
  expect(labels.indexOf('Growth') + 1).toBe(labels.indexOf('Clickstream'));
  const active = page.locator('#app-sidebar .nav-item.active');
  await expect(active).toHaveCount(1);
  await expect(active).toHaveText(/Growth/);
  await expect(active).toHaveAttribute('href', 'growth.html');
  await expect(page.locator('.topbar-title')).toHaveText('Growth');
  await expect(page.locator('h1')).toHaveText('Growth');
  expect(errors).toEqual([]);
});

test('the note says these are registrations and not raw installs', async ({ page }) => {
  await openGrowth(page);
  const note = page.locator('#growth-note');
  await expect(note).toBeVisible();
  await expect(note).toContainText('This counts companies that registered, not raw installs.');
  await expect(note).toContainText('Google Play Console, App Store Connect and the ad dashboards');
  await expect(note).toContainText('iPhone installs and older app versions send no ad source, so they appear as Not tracked.');
});

/* ───────────────────────────── numbers ───────────────────────────── */
test('the result tiles and the source tiles show the numbers of the reports, with the change against the previous period', async ({ page }) => {
  const errors = await openGrowth(page);
  const t = TODAY(), cur = dailyFor(FROM30(), t).totals, prev = dailyFor(addDays(t, -59), addDays(t, -30)).totals;
  const sum = campaignsFor('platform', '', 'registration').summary;
  expect(cur.registered).toBeGreaterThan(0);
  await expect(page.locator('#kpis .stat-tile')).toHaveCount(8);
  await expect(page.locator('#src-kpis .stat-tile')).toHaveCount(4);
  const labels = (await page.locator('#kpis .stat-label').allTextContents()).map((x) => x.trim());
  expect(labels).toEqual(['Companies registered', 'Paying companies', 'Trial to paid', 'Days to first payment', 'Revenue', 'First-order revenue', 'Collected', 'Revenue per registered company']);
  const srcLabels = (await page.locator('#src-kpis .stat-label').allTextContents()).map((x) => x.trim());
  expect(srcLabels).toEqual(['From Meta ads', 'From Google ads', 'Organic (no ad)', 'Not tracked']);

  await expect(kpi(page, 'registered')).toHaveText(fmt(cur.registered));
  await expect(kpi(page, 'paying')).toHaveText(fmt(sum.paying_companies));
  await expect(kpi(page, 'conversion')).toHaveText('21.3%');
  await expect(kpi(page, 'days')).toHaveText('3.9');
  await expect(kpi(page, 'revenue')).toHaveText('\u20B940,900');
  await expect(kpi(page, 'first')).toHaveText('\u20B928,400');
  await expect(kpi(page, 'collected')).toHaveText('\u20B948,262');
  await expect(kpi(page, 'arpu')).toHaveText('\u20B9371.82');
  await expect(page.locator('#kpi-revenue .stat-sub')).toHaveText('net of GST');
  await expect(page.locator('#kpi-collected .stat-sub')).toHaveText('with GST');
  await expect(page.locator('#kpi-paying .stat-sub')).toHaveText('of the ' + fmt(sum.companies) + ' registered');
  await expect(page.locator('#kpi-conversion .stat-sub')).toHaveText('of ' + fmt(sum.trial_companies) + ' companies that had a trial');
  await expect(kpi(page, 'meta')).toHaveText(fmt(cur.meta));
  await expect(kpi(page, 'google')).toHaveText(fmt(cur.google));
  await expect(kpi(page, 'organic')).toHaveText(fmt(cur.organic));
  await expect(kpi(page, 'unknown')).toHaveText(fmt(cur.unknown));

  const pct = Math.round(100 * (cur.registered - prev.registered) / prev.registered);
  const delta = page.locator('#kpi-registered .stat-delta');
  if (pct === 0) await expect(delta).toContainText('same as before');
  else { await expect(delta).toContainText(Math.abs(pct) + '% vs previous'); await expect(delta).toContainText(pct > 0 ? '\u25B2' : '\u25BC'); }
  await expect(page.locator('#kpi-meta .stat-sub')).toHaveText(Math.round(100 * cur.meta / cur.registered) + '% of registered');
  await expect(page.locator('#kpi-unknown .stat-sub')).toHaveText('iPhone and older app versions');
  expect(errors).toEqual([]);
});

test('attribution coverage says how many companies and how much revenue have no recorded source', async ({ page }) => {
  await openGrowth(page);
  const cov = page.locator('#coverage');
  await expect(cov).toContainText('A source is recorded for 77.3% of the 110 companies that registered (85).');
  await expect(cov).toContainText('25 have no recorded source');
  await expect(page.locator('#cov-rev')).toHaveText('\u20B99,000');
  await expect(cov).toContainText('of the \u20B940,900 revenue');
  await expect(cov.locator('.cov-bar')).toHaveAttribute('aria-label', '77.3% of the companies have a recorded source');
});

test('the day table lists every day newest first with the right numbers and a totals row', async ({ page }) => {
  await openGrowth(page);
  const t = TODAY(), exp = dailyFor(FROM30(), t);
  await expect(rows(page)).toHaveCount(30);
  const days = await rows(page).evaluateAll((trs) => trs.map((tr) => tr.getAttribute('data-day')));
  expect(days[0]).toBe(t);
  expect(days[29]).toBe(FROM30());
  expect([...days].sort().reverse()).toEqual(days);
  expect(await heads(page, '#daily-table thead')).toEqual(['Date', 'Registered', 'Meta', 'Google', 'Other', 'Organic', 'Not tracked', 'Paying', 'Revenue']);

  /* today is fixed in the mock: 7 registered = Meta 2 + Google 1 + Other 1 + Organic 3 + Not tracked 0, 1 paying */
  const today = await cells(page.locator('#daily-body tr[data-day="' + t + '"]'));
  expect(today.slice(1)).toEqual(['7', '2', '1', '1', '3', '0', '1', '\u20B92,000']);              /* revenue of today: 2000 by registration day */
  const rowSums = await rows(page).evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td.num')].slice(0, 6).map((td) => Number(td.textContent.replace(/,/g, '')))));
  rowSums.forEach(([reg, a, b, c, d, e]) => expect(a + b + c + d + e).toBe(reg));
  rowSums.forEach((r, i) => expect(r[0]).toBe(exp.days[29 - i].registered));
  const total = await cells(page.locator('#daily-total'));
  expect(total[0]).toBe('Total');
  expect(total.slice(1)).toEqual(['registered', 'meta', 'google', 'other', 'organic', 'unknown', 'paying'].map((k) => fmt(exp.totals[k])).concat([inr(revenueFor(FROM30(), t, 'registration').totals.revenue)]));
});

test('the chart has one stacked bar per day, a legend, and a tooltip with the numbers of the day', async ({ page }) => {
  const errors = await openGrowth(page);
  const t = TODAY();
  await expect(page.locator('.bar-col')).toHaveCount(30);
  const order = await page.locator('.bar-col').evaluateAll((g) => g.map((x) => x.getAttribute('data-day')));
  expect(order[0]).toBe(FROM30());
  expect(order[29]).toBe(t);

  const today = col(page, t);
  await expect(today.locator('.seg')).toHaveCount(4);                        /* meta, google, other, organic (not tracked is 0 today) */
  await expect(today.locator('.s-unknown')).toHaveCount(0);
  const h = async (cls) => Number(await today.locator('.' + cls).getAttribute('height'));
  expect(await h('s-organic')).toBeGreaterThan(await h('s-meta'));           /* 3 against 2 */
  expect(await h('s-meta')).toBeGreaterThan(await h('s-google'));            /* 2 against 1 */
  expect(await today.locator('title').textContent()).toContain('7 registered');
  expect(await today.locator('title').textContent()).toContain('Meta 2, Google 1, Other ads 1, Organic (no ad) 3, Not tracked 0');
  await expect(page.locator('.legend').first().locator('li')).toHaveText(['Meta', 'Google', 'Other ads', 'Organic (no ad)', 'Not tracked']);
  await expect(page.locator('#gchart')).toHaveAttribute('role', 'img');
  expect(await page.locator('#gchart').getAttribute('aria-label')).toContain('table below');

  await expect(page.locator('#gchart-tip')).not.toHaveClass(/\bon\b/);
  await today.locator('.hit').hover({ position: { x: 4, y: 4 } });                 /* the empty space above the bar: the whole day column answers */
  const tip = page.locator('#gchart-tip');
  await expect(tip).toHaveClass(/\bon\b/);
  await expect(tip).toContainText('Registered: 7');
  await expect(tip).toContainText('Meta: 2');
  await expect(tip).toContainText('Organic (no ad): 3');
  await expect(tip).toContainText('Paying: 1');
  await page.mouse.move(2, 2);
  await expect(tip).not.toHaveClass(/\bon\b/);
  await today.locator('.s-organic').hover();                                     /* and so does the bar itself */
  await expect(tip).toHaveClass(/\bon\b/);
  await expect(tip).toContainText('Registered: 7');
  expect(errors).toEqual([]);
});

/* ───────────────────────────── period ───────────────────────────── */
test('the period select refetches the report and the one before it with the right India dates', async ({ page, request }) => {
  await openGrowth(page);
  const t = TODAY();
  await expect(page.locator('#f-days')).toHaveValue('30');
  expect(await page.locator('#f-days option').allTextContents()).toEqual(['Last 7 days', 'Last 30 days', 'Last 90 days', 'Last 180 days']);
  await growthState(request, { reset: true });
  await page.selectOption('#f-days', '7');
  await expect(rows(page)).toHaveCount(7);
  await expect(page.locator('.bar-col')).toHaveCount(7);
  const log = await growthLog(request);
  const daily = log.filter((e) => e.report === 'daily').map((e) => e.query);
  expect(daily).toContainEqual({ from: addDays(t, -6), to: t });                          /* this period */
  expect(daily).toContainEqual({ from: addDays(t, -13), to: addDays(t, -7) });            /* the 7 days before */
  expect(log.filter((e) => e.report === 'campaigns')[0].query).toEqual({ group_by: 'campaign', from: addDays(t, -6), to: t, date_mode: 'registration' });
  expect(log.filter((e) => e.report === 'revenue')[0].query).toEqual({ from: addDays(t, -6), to: t, date_mode: 'registration' });
  expect(log.filter((e) => e.report === 'meta')[0].query).toEqual({ from: addDays(t, -6), to: t });
  const e7 = dailyFor(addDays(t, -6), t).totals;
  await expect(kpi(page, 'registered')).toHaveText(fmt(e7.registered));

  await growthState(request, { reset: true });
  await page.selectOption('#f-days', '180');
  await expect(rows(page)).toHaveCount(180);
  await expect(page.locator('.bar-col')).toHaveCount(180);
  const daily180 = (await growthLog(request)).filter((e) => e.report === 'daily').map((e) => e.query);
  expect(daily180).toContainEqual({ from: addDays(t, -179), to: t });
  expect(daily180).toContainEqual({ from: addDays(t, -359), to: addDays(t, -180) });
  await expect(kpi(page, 'registered')).toHaveText(fmt(dailyFor(addDays(t, -179), t).totals.registered));

  await page.selectOption('#f-days', '90');
  await expect(rows(page)).toHaveCount(90);
  await expect(page.locator('#daily-body tr[data-day]').first()).toHaveAttribute('data-day', t);
});

test('Refresh reloads the numbers', async ({ page, request }) => {
  await openGrowth(page);
  await growthState(request, { reset: true });
  await page.locator('#refresh-btn').click();
  await expect.poll(async () => (await growthLog(request)).filter((e) => e.report === 'daily').length).toBe(2);   /* this period + the one before */
  await expect.poll(async () => (await growthLog(request)).filter((e) => e.report === 'campaigns').length).toBe(1);
  await expect.poll(async () => (await growthLog(request)).filter((e) => e.report === 'revenue').length).toBe(1);
  await expect.poll(async () => (await growthLog(request)).filter((e) => e.report === 'meta').length).toBe(1);
});

test('a slow answer for an older period never replaces the newer one', async ({ page }) => {
  const t = TODAY();
  await page.route(/\/attribution\/reports\/daily/, async (route) => {
    if (new URL(route.request().url()).searchParams.get('from') === addDays(t, -6)) await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await openGrowth(page);
  await page.selectOption('#f-days', '7');
  await page.selectOption('#f-days', '90');
  await expect(rows(page)).toHaveCount(90);
  await page.waitForTimeout(2200);                                             /* the 7-day answers have arrived by now */
  await expect(rows(page)).toHaveCount(90);
  await expect(page.locator('.bar-col')).toHaveCount(90);
  await expect(kpi(page, 'registered')).toHaveText(fmt(dailyFor(addDays(t, -89), t).totals.registered));
});

/* ───────────────────────────── campaigns and ads ───────────────────────────── */
const REG_STAT_HEADS = ['Companies', 'Trial', 'Paying', 'Trial to paid', 'Revenue', 'Collected', 'First-order revenue', 'Per company', 'Days to first payment', 'Active at 7 days', 'Active at 30 days', 'Plan mix', 'Avg staff', 'Still active'];
const PAY_STAT_HEADS = ['Paying companies', 'Payments', 'Revenue', 'Collected', 'First-order revenue', 'Plan mix', 'Avg staff', 'Still active'];

test('Campaigns and ads: columns follow the grouping, the platform filter narrows it, and the requests carry the right query', async ({ page, request }) => {
  await openGrowth(page);
  const t = TODAY();
  const body = page.locator('#camp-body tr');
  const totals = page.locator('#camp-totals');

  /* default: by campaign, biggest first like the server sorts */
  expect(await heads(page, '#camp-head')).toEqual(['Platform', 'Campaign id'].concat(REG_STAT_HEADS));
  await expect(body).toHaveCount(5);
  const first = await cells(body.nth(0));
  expect(first.slice(0, 2)).toEqual(['Organic', 'not recorded']);          /* an empty id is said plainly */
  expect(first.slice(2, 5)).toEqual(['30', '28', '6']);
  const g9001 = await cells(body.nth(1));
  expect(g9001).toEqual(['Google', '9001', '20', '20', '6', '30%', '\u20B911,000', '\u20B912,980', '\u20B98,000', '\u20B9550', '4.3', '11 of 20', '6 of 16', 'Core 6, Prime 2', '2.6', '14']);
  await expect(totals).toContainText('Google 31');
  await expect(totals).toContainText('Meta 20');
  await expect(totals).toContainText('Other 4');
  await expect(totals).toContainText('Organic 30');
  let log = (await growthLog(request)).filter((e) => e.report === 'campaigns');
  expect(log[log.length - 1].query).toEqual({ group_by: 'campaign', from: FROM30(), to: t, date_mode: 'registration' });

  /* the two lines under the rows: the companies with no recorded source, and everything */
  const unknown = await cells(page.locator('#camp-unknown'));
  expect(unknown[0]).toBe('Not tracked (no source recorded)');
  expect(unknown.slice(1, 6)).toEqual(['25', '25', '5', '20%', '\u20B99,000']);
  const all = await cells(page.locator('#camp-all'));
  expect(all[0]).toBe('All companies in this period');
  expect(all.slice(1, 7)).toEqual(['110', '108', '23', '21.3%', '\u20B940,900', '\u20B948,262']);

  /* by ad: every id column, the empty ones are "not recorded" */
  const dailyBefore = (await growthLog(request)).filter((e) => e.report === 'daily').length;
  await page.selectOption('#f-group', 'ad');
  await expect(page.locator('#camp-head th')).toHaveCount(4 + REG_STAT_HEADS.length);
  expect(await heads(page, '#camp-head')).toEqual(['Platform', 'Campaign id', 'Ad set or ad group id', 'Ad id'].concat(REG_STAT_HEADS));
  await expect(body).toHaveCount(7);
  const rowOrganic = await cells(body.nth(0));
  expect(rowOrganic.slice(0, 4)).toEqual(['Organic', 'not recorded', 'not recorded', 'not recorded']);
  expect((await growthLog(request)).filter((e) => e.report === 'campaigns').pop().query.group_by).toBe('ad');

  /* Google only, by ad set or ad group */
  await page.selectOption('#f-platform', 'google');
  await page.selectOption('#f-group', 'adset');
  await expect(page.locator('#camp-head th')).toHaveCount(3 + REG_STAT_HEADS.length);
  await expect(body).toHaveCount(3);
  for (const r of await body.all()) await expect(r.locator('.tag-plat')).toHaveText('Google');
  await expect(totals).toContainText('Google 31');
  await expect(totals).not.toContainText('Meta');
  log = (await growthLog(request)).filter((e) => e.report === 'campaigns');
  expect(log[log.length - 1].query).toEqual({ group_by: 'adset', platform: 'google', from: FROM30(), to: t, date_mode: 'registration' });
  await expect(page.locator('#camp-all')).toContainText('110');                   /* the lines under the rows ignore the platform filter */

  /* by platform */
  await page.selectOption('#f-platform', '');
  await page.selectOption('#f-group', 'platform');
  expect(await heads(page, '#camp-head')).toEqual(['Platform'].concat(REG_STAT_HEADS));
  await expect(body).toHaveCount(4);
  log = (await growthLog(request)).filter((e) => e.report === 'campaigns');
  expect(log[log.length - 1].query).toEqual({ group_by: 'platform', from: FROM30(), to: t, date_mode: 'registration' });

  /* the filters of this card never reload the per-day numbers */
  expect((await growthLog(request)).filter((e) => e.report === 'daily').length).toBe(dailyBefore);
});

test('the column help is on the headers and the active columns show "n of m" or a dash when no company is old enough', async ({ page }) => {
  await openGrowth(page);
  await expect(page.locator('#camp-head th', { hasText: 'Active at 7 days' })).toHaveAttribute('title', /7 or more days after registering/);
  await expect(page.locator('#camp-head th').filter({ hasText: /^Revenue$/ })).toHaveAttribute('title', /Net of GST/);
  await expect(page.locator('#camp-head th', { hasText: 'Collected' })).toHaveAttribute('title', 'With GST');
  await page.route(/\/attribution\/reports\/ad-attribution/, async (route) => {
    const body = campaignsFor('campaign', '', 'registration');
    body.data[0].active_7_of = 0; body.data[0].active_7 = 0; body.data[0].plan_mix = {};
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.selectOption('#f-group', 'platform');
  await page.selectOption('#f-group', 'campaign');
  const row = await cells(page.locator('#camp-body tr').nth(0));
  expect(row[11]).toBe('\u2013');                                                  /* Active at 7 days: nobody is old enough */
  expect(row[13]).toBe('\u2013');                                                  /* Plan mix: nothing paid */
});

test('ids from the server are shown as text, never as markup', async ({ page }) => {
  await page.route(/\/attribution\/reports\/ad-attribution/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ success: true, group_by: 'campaign', data: [{ platform: 'meta', campaign_id: '<img src=x onerror="window.__xss=1">', companies: 1, active: 1 }], totals: { meta: 1 } }),
  }));
  await openGrowth(page);
  await expect(page.locator('#camp-body tr')).toHaveCount(1);
  await expect(page.locator('#camp-body .id-cell')).toHaveText('<img src=x onerror="window.__xss=1">');
  await expect(page.locator('#camp-body img')).toHaveCount(0);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

/* ───────────────────────────── empty, errors, loading ───────────────────────────── */
test('empty period: every part says so plainly and no part looks broken', async ({ page, request }) => {
  await growthState(request, { empty: true });
  const errors = await openGrowth(page, undefined, '#kpi-registered');            /* no totals row when nothing registered */
  await expect(kpi(page, 'registered')).toHaveText('0');
  await expect(page.locator('#kpi-registered .stat-delta')).toHaveText('\u2013');
  await expect(page.locator('#chart-wrap')).toContainText('No companies registered in this period');
  await expect(page.locator('#daily-body')).toContainText('No companies registered in this period');
  await expect(page.locator('#daily-body tr[data-day]')).toHaveCount(0);
  await expect(page.locator('#camp-body')).toContainText('No companies in this selection');
  await expect(page.locator('.bar-col')).toHaveCount(0);
  await expect(page.locator('#banner')).toBeEmpty();
  expect(errors).toEqual([]);
});

test('a failing report shows the server message in a banner, hides nothing else, and Try again recovers', async ({ page, request }) => {
  await growthState(request, { fail: { daily: { status: 500, detail: 'Report failed' } } });
  const errors = await openGrowth(page, undefined, '#banner .empty');             /* there is no totals row while it fails */
  await expect(page.locator('#banner')).toContainText('Could not load the growth numbers');
  await expect(page.locator('#banner')).toContainText('Report failed');
  await expect(page.locator('#banner')).not.toContainText(/TypeError|undefined|\[object/);
  await expect(page.locator('#kpis .stat-tile')).toHaveCount(0);
  await expect(page.locator('#camp-body tr').first()).toBeVisible();              /* the campaign card is separate and still loads */
  await growthState(request, { fail: {} });
  await page.locator('#retry-btn').click();
  await expect(page.locator('#daily-total')).toBeVisible();
  await expect(page.locator('#banner')).toBeEmpty();
  await expect(page.locator('#kpis .stat-tile')).toHaveCount(8);
  expect(errors).toEqual([]);
});

test('a failing campaign report is explained inside its own card and the rest of the page keeps working', async ({ page, request }) => {
  await growthState(request, { fail: { campaigns: { status: 400, detail: 'from must not be after to' } } });
  await openGrowth(page);
  await expect(page.locator('#camp-body')).toContainText('Could not load the campaign numbers');
  await expect(page.locator('#camp-body')).toContainText('from must not be after to');
  await expect(page.locator('#kpis .stat-tile')).toHaveCount(8);
  await expect(kpi(page, 'registered')).toHaveText(fmt(dailyFor(FROM30(), TODAY()).totals.registered));     /* what comes from the daily report is intact */
  await expect(kpi(page, 'revenue')).toHaveText('\u2013');                          /* what comes from the campaign report says so, not zero */
  await expect(page.locator('#coverage')).toContainText('could not be loaded');
  await expect(rows(page)).toHaveCount(30);
  await expect(page.locator('#banner')).toBeEmpty();
});

test('an error without a JSON body shows a plain request failed message', async ({ page }) => {
  await page.route(/\/attribution\/reports\/daily/, (route) => route.fulfill({ status: 502, contentType: 'text/plain', body: 'Bad Gateway' }));
  await blockOutside(page);
  await login(page);
  await page.goto('/pages/growth.html');
  await expect(page.locator('#banner')).toContainText('Request failed (502)');
});

test('while the numbers load there are skeletons, then the real numbers replace them', async ({ page }) => {
  await page.route(/\/attribution\/reports\/daily/, async (route) => { await new Promise((r) => setTimeout(r, 1200)); await route.continue(); });
  await blockOutside(page);
  await login(page);
  await page.goto('/pages/growth.html');
  await expect(page.locator('#kpis .skeleton').first()).toBeVisible();
  await expect(page.locator('#chart-wrap .skeleton')).toBeVisible();
  await expect(page.locator('#daily-body .skeleton').first()).toBeVisible();
  await expect(page.locator('#daily-total')).toBeVisible();
  await expect(page.locator('#kpis .skeleton')).toHaveCount(0);
  await expect(page.locator('#chart-wrap .skeleton')).toHaveCount(0);
});

/* ───────────────────────────── export ───────────────────────────── */
test('Export opens a menu with Excel and PDF', async ({ page }) => {
  await openGrowth(page);
  const menu = page.locator('#g-export-menu');
  await expect(menu).not.toHaveClass(/\bopen\b/);
  await page.locator('#export-btn').click();
  await expect(menu).toHaveClass(/\bopen\b/);
  await expect(menu.getByRole('button')).toHaveText(['Export Excel', 'Export PDF']);
  await page.locator('h1').click();                                            /* a click elsewhere closes it */
  await expect(menu).not.toHaveClass(/\bopen\b/);
});

const DAY_HEAD = ['Date', 'Registered', 'Meta', 'Google', 'Other', 'Organic', 'Not tracked', 'Paying', 'Revenue (net of GST)'];

test('Export Excel: the day table with revenue and a totals row, then the campaign table, named after the period', async ({ page }) => {
  await openGrowth(page, { xlsx: true });
  const t = TODAY(), exp = dailyFor(FROM30(), t), rev = revenueFor(FROM30(), t, 'registration');
  await page.locator('#export-btn').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export Excel' }).click()]);
  expect(dl.suggestedFilename()).toBe('Clockyn_Growth_' + FROM30() + '_to_' + t + '.xlsx');
  const wb = XLSX.readFile(await dl.path());
  expect(wb.SheetNames).toEqual(['Day by day', 'Campaigns and ads']);
  const sheet = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
  expect(sheet[0]).toEqual(DAY_HEAD);
  expect(sheet.length).toBe(1 + 30 + 1);
  expect(sheet[1]).toEqual([t, 7, 2, 1, 1, 3, 0, 1, 2000]);                         /* revenue is a number in the file, not text */
  expect(sheet[30][0]).toBe(FROM30());
  const total = sheet[31];
  expect(total).toEqual(['Total', exp.totals.registered, exp.totals.meta, exp.totals.google, exp.totals.other, exp.totals.organic, exp.totals.unknown, exp.totals.paying, rev.totals.revenue]);

  const camp = XLSX.utils.sheet_to_json(wb.Sheets['Campaigns and ads'], { header: 1, defval: '' });
  expect(camp[0]).toEqual(['Platform', 'Campaign id'].concat(REG_STAT_HEADS));
  expect(camp.length).toBe(1 + 5 + 2);                                               /* 5 campaigns, not tracked, all */
  expect(camp[2]).toEqual(['Google', '9001', 20, 20, 6, 30, 11000, 12980, 8000, 550, 4.3, '11 of 20', '6 of 16', 'Core 6, Prime 2', 2.6, 14]);
  expect(camp[1].slice(0, 2)).toEqual(['Organic', 'not recorded']);
  expect(camp[6][0]).toBe('Not tracked (no source recorded)');
  expect(camp[7][0]).toBe('All companies');
  expect(camp[7].slice(0, 2)).toEqual(['All companies', '']);
  expect(camp[7].slice(2, 8)).toEqual([110, 108, 23, 21.3, 40900, 48262]);
});

test('Export PDF: the same rows and the same name are handed to the document, the campaign table under the day table', async ({ page }) => {
  await openGrowth(page, { pdf: true });
  const t = TODAY(), exp = dailyFor(FROM30(), t), rev = revenueFor(FROM30(), t, 'registration');
  await page.locator('#export-btn').click();
  await page.getByRole('button', { name: 'Export PDF' }).click();
  await page.waitForFunction(() => window.__pdf);
  const pdf = await page.evaluate(() => window.__pdf);
  expect(pdf.name).toBe('Clockyn_Growth_' + FROM30() + '_to_' + t + '.pdf');
  expect(pdf.opts).toMatchObject({ orientation: 'landscape', format: 'a4' });
  expect(pdf.tables).toHaveLength(2);
  expect(pdf.tables[0].head[0]).toEqual(DAY_HEAD);
  expect(pdf.tables[0].body).toHaveLength(31);
  expect(pdf.tables[0].body[0]).toEqual([t, '7', '2', '1', '1', '3', '0', '1', '\u20B92,000']);
  expect(pdf.tables[0].body[30]).toEqual(['Total', String(exp.totals.registered), String(exp.totals.meta), String(exp.totals.google), String(exp.totals.other), String(exp.totals.organic), String(exp.totals.unknown), String(exp.totals.paying), inr(rev.totals.revenue)]);
  expect(pdf.tables[1].head[0]).toEqual(['Platform', 'Campaign id'].concat(REG_STAT_HEADS));
  expect(pdf.tables[1].body).toHaveLength(7);
  expect(pdf.tables[1].body[1]).toEqual(['Google', '9001', '20', '20', '6', '30%', '\u20B911,000', '\u20B912,980', '\u20B98,000', '\u20B9550', '4.3', '11 of 20', '6 of 16', 'Core 6, Prime 2', '2.6', '14']);
  expect(pdf.tables[1].startY).toBeGreaterThan(pdf.tables[0].startY);
  expect(pdf.calls.some((c) => c[0] === 'text' && /Growth/.test(c[1]) && c[1].includes(FROM30()) && c[1].includes(t))).toBe(true);
  expect(pdf.calls.some((c) => c[0] === 'text' && c[1] === 'Campaigns and ads')).toBe(true);
});

test('the export follows the filters of the campaign card and the date switch', async ({ page }) => {
  await openGrowth(page, { xlsx: true });
  await page.selectOption('#f-platform', 'google');
  await page.selectOption('#f-group', 'platform');
  await expect(page.locator('#camp-body tr')).toHaveCount(1);
  await page.locator('#mode-payment').click();
  await expect(page.locator('#camp-head th').first()).toHaveText('Platform');
  await expect(page.locator('#camp-head th').nth(1)).toHaveText('Paying companies');
  await expect(page.locator('#camp-all td').nth(1)).toHaveText('23');                                   /* the payment-date answers have arrived */
  await expect(page.locator('#daily-total td').last()).toHaveText(inr(revenueFor(FROM30(), TODAY(), 'payment').totals.revenue));
  await page.locator('#export-btn').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export Excel' }).click()]);
  expect(dl.suggestedFilename()).toBe('Clockyn_Growth_' + FROM30() + '_to_' + TODAY() + '_by_payment_date.xlsx');
  const wb = XLSX.readFile(await dl.path());
  const camp = XLSX.utils.sheet_to_json(wb.Sheets['Campaigns and ads'], { header: 1, defval: '' });
  expect(camp[0]).toEqual(['Platform'].concat(PAY_STAT_HEADS));
  expect(camp[1].slice(0, 3)).toEqual(['Google', 9, 12]);
  const day = XLSX.utils.sheet_to_json(wb.Sheets['Day by day'], { header: 1, defval: '' });
  expect(day[1][8]).toBe(1500);                                                        /* today by payment day */
});

/* ───────────────────────────── session, layout, themes ───────────────────────────── */
test('with the server checking tokens, both reports go out with the operator token and succeed', async ({ page, request }) => {
  await opState(request, { enforce: true });
  const errors = await openGrowth(page);
  await expect(page.locator('#kpis .stat-tile')).toHaveCount(6);
  const calls = (await (await request.get(API + '/__op/requests')).json()).filter((r) => r.path.indexOf('/attribution/') === 0);
  expect(calls.length).toBeGreaterThanOrEqual(5);                                    /* this period, the one before, campaigns, revenue, Meta events */
  expect(calls.map((c) => c.auth)).toEqual(calls.map(() => 'bearer-valid'));
  expect(calls.map((c) => c.status)).toEqual(calls.map(() => 200));
  expect(errors).toEqual([]);
});

test('phone width: nothing makes the page scroll sideways, the cards sit two per row and wide tables scroll inside their card', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await openGrowth(page);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(1);
  const [a, b, c] = await Promise.all([0, 1, 2].map((i) => page.locator('#kpis .stat-tile').nth(i).boundingBox()));
  expect(Math.abs(a.y - b.y)).toBeLessThan(2);                                       /* first two share a row */
  expect(b.x).toBeGreaterThan(a.x + a.width - 2);
  expect(c.y).toBeGreaterThan(a.y + a.height - 2);                                   /* the third starts a new row */
  const svg = await page.locator('#gchart').boundingBox();
  expect(svg.width).toBeLessThanOrEqual(390);

  await page.selectOption('#f-days', '180');
  await expect(rows(page)).toHaveCount(180);
  await page.selectOption('#f-group', 'ad');
  await expect(page.locator('#camp-head th')).toHaveCount(4 + REG_STAT_HEADS.length);
  expect(await overflow()).toBeLessThanOrEqual(1);
  const wide = await page.locator('#camp-table').evaluate((t) => ({ table: t.scrollWidth, wrap: t.parentElement.clientWidth, scrolls: getComputedStyle(t.parentElement).overflowX }));
  expect(['auto', 'scroll']).toContain(wide.scrolls);
  await expect(page.locator('.page-header-actions .filter-select')).toBeVisible();
  await expect(page.locator('#export-btn')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the page follows the theme: colours come from the light and dark palettes and the cards turn dark', async ({ page }) => {
  await openGrowth(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const lightMeta = await page.locator('.s-meta').first().evaluate((e) => getComputedStyle(e).fill);
  expect(lightMeta).toBe(await cssColor(page, '--info'));
  const lightBg = await page.locator('.card').first().evaluate((e) => getComputedStyle(e).backgroundColor);

  await page.evaluate(() => window.ClockynTheme.set('dark', { animate: false }));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const darkMeta = await page.locator('.s-meta').first().evaluate((e) => getComputedStyle(e).fill);
  expect(darkMeta).toBe(await cssColor(page, '--info'));
  expect(darkMeta).not.toBe(lightMeta);
  const darkBg = await page.locator('.card').first().evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(darkBg).not.toBe(lightBg);
  const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  expect(lum(darkBg.match(/\d+/g).map(Number))).toBeLessThan(0.25);
  const txt = await page.locator('.stat-label').first().evaluate((e) => getComputedStyle(e).color);
  expect(lum(txt.match(/\d+/g).slice(0, 3).map(Number))).toBeGreaterThan(0.4);       /* readable on the dark card */
  for (const cls of ['s-meta', 's-google', 's-other', 's-organic', 's-unknown']) {
    const f = await page.locator('.' + cls).first().evaluate((e) => getComputedStyle(e).fill);
    expect(f).not.toBe('none');
    expect(f).not.toBe(darkBg);
  }
});

test('keyboard: the period and the two filters are reachable and work without a mouse', async ({ page, request }) => {
  await openGrowth(page);
  for (const id of ['f-days', 'f-platform', 'f-group', 'mode-registration', 'mode-payment']) await expect(page.locator('#' + id)).toBeEnabled();
  await expect(page.getByLabel('Period')).toHaveCount(1);
  await expect(page.getByLabel('Platform')).toHaveCount(1);
  await expect(page.getByLabel('Group by')).toHaveCount(1);
  await growthState(request, { reset: true });
  await page.locator('#f-days').focus();
  await page.keyboard.press('ArrowUp');                                             /* 30 -> 7 */
  await expect(rows(page)).toHaveCount(7);
  await page.locator('#export-btn').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#g-export-menu')).toHaveClass(/\bopen\b/);
});

/* ───────────────────────────── revenue per day ───────────────────────────── */
test('the revenue chart: one stacked bar per day by source, a legend, money in the tooltip, the numbers also in the day table', async ({ page }) => {
  const errors = await openGrowth(page);
  const t = TODAY(), exp = revenueFor(FROM30(), t, 'registration');
  await expect(page.locator('.rev-col')).toHaveCount(30);
  const order = await page.locator('.rev-col').evaluateAll((g) => g.map((x) => x.getAttribute('data-day')));
  expect(order[0]).toBe(FROM30());
  expect(order[29]).toBe(t);
  await expect(page.locator('#rev-sub')).toContainText('Everything the companies that registered each day have paid so far');
  await expect(page.locator('.legend').nth(1).locator('li')).toHaveText(['Meta', 'Google', 'Other ads', 'Organic (no ad)', 'Not tracked']);
  await expect(page.locator('#rchart')).toHaveAttribute('role', 'img');
  expect(await page.locator('#rchart').getAttribute('aria-label')).toContain('table below');

  const today = rcol(page, t);
  await expect(today.locator('.seg')).toHaveCount(4);                                 /* Meta 800, Google 600, Organic 400, Not tracked 200 (Other is 0) */
  await expect(today.locator('.s-other')).toHaveCount(0);
  const h = async (cls) => Number(await today.locator('.' + cls).getAttribute('height'));
  expect(await h('s-meta')).toBeGreaterThan(await h('s-google'));
  expect(await h('s-google')).toBeGreaterThan(await h('s-organic'));
  expect(await h('s-organic')).toBeGreaterThan(await h('s-unknown'));
  const label = await today.locator('title').textContent();
  expect(label).toContain('\u20B92,000 revenue');
  expect(label).toContain('Meta \u20B9800, Google \u20B9600, Other ads \u20B90, Organic (no ad) \u20B9400, Not tracked \u20B9200');
  await expect(page.locator('#rchart-tip')).not.toHaveClass(/\bon\b/);
  await today.locator('.hit').hover({ position: { x: 4, y: 4 } });
  const tip = page.locator('#rchart-tip');
  await expect(tip).toHaveClass(/\bon\b/);
  await expect(tip).toContainText('Revenue: \u20B92,000');
  await expect(tip).toContainText('Meta: \u20B9800');
  await expect(tip).toContainText('Collected: \u20B92,360');
  await expect(tip).toContainText('Payments: 1');
  const axis = (await page.locator('#rchart text.axis').allTextContents()).map((x) => x.trim());
  expect(axis.some((x) => /^\u20B9[\d.]+k$/.test(x))).toBe(true);                 /* the money axis is in rupees, short */
  const rowRev = await page.locator('#daily-body tr[data-day="' + t + '"] td.num').last().textContent();
  expect(rowRev.trim()).toBe(inr(2000));
  expect(exp.totals.revenue).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('the revenue numbers line up: the chart bars add up to the Revenue tile, and the table total is the same figure', async ({ page }) => {
  await openGrowth(page);
  const exp = revenueFor(FROM30(), TODAY(), 'registration');
  const totalCell = (await cells(page.locator('#daily-total'))).pop();
  expect(totalCell).toBe(inr(exp.totals.revenue));
  const titles = await page.locator('.rev-col title').allTextContents();
  const sum = titles.map((x) => Number((x.match(/: \u20B9([\d,.]+) revenue/) || [0, '0'])[1].replace(/,/g, ''))).reduce((a, b) => a + b, 0);
  expect(sum).toBe(exp.totals.revenue);
});

test('a failing revenue report is said inside its card and the rest keeps working', async ({ page, request }) => {
  await growthState(request, { fail: { revenue: { status: 500, detail: 'Report failed' } } });
  const errors = await openGrowth(page);
  await expect(page.locator('#rev-wrap')).toContainText('Could not load the revenue numbers');
  await expect(page.locator('#banner')).toBeEmpty();
  await expect(rows(page)).toHaveCount(30);
  expect((await cells(page.locator('#daily-body tr').first())).pop()).toBe('\u2013');
  await expect(kpi(page, 'revenue')).toHaveText('\u20B940,900');
  expect(errors).toEqual([]);
});

test('an empty period says there was no revenue and draws no bars', async ({ page, request }) => {
  await growthState(request, { empty: true });
  await openGrowth(page, undefined, '#kpi-registered');
  await expect(page.locator('#rev-wrap')).toContainText('No payments from the companies registered in this period');
  await expect(page.locator('.rev-col')).toHaveCount(0);
  await expect(kpi(page, 'revenue')).toHaveText('\u20B90');
  await expect(page.locator('#coverage')).toHaveText('No companies registered in this period.');
});

/* ───────────────────────────── by registration date or by payment date ───────────────────────────── */
test('the switch starts on registration date and tells what each choice means', async ({ page }) => {
  await openGrowth(page);
  await expect(page.locator('#mode-registration')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#mode-payment')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('group', { name: 'Count by' })).toBeVisible();
  await expect(page.locator('#mode-note')).toContainText('companies whose owner registered in this period, with everything they have ever paid');
  await page.locator('#mode-payment').click();
  await expect(page.locator('#mode-payment')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#mode-registration')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#mode-note')).toContainText('payments received in this period, whenever the company registered');
});

test('by payment date every report is asked for the payment date, and the figures that need a group of new companies say so', async ({ page, request }) => {
  await openGrowth(page);
  await growthState(request, { reset: true });
  await page.locator('#mode-payment').click();
  await expect(page.locator('#rev-sub')).toContainText('Payments received each day');
  await expect(page.locator('#kpi-paying .stat-sub')).toHaveText('paid in this period');
  const t = TODAY(), p = campaignsFor('platform', '', 'payment').summary;
  await expect(kpi(page, 'paying')).toHaveText(fmt(p.paying_companies));
  await expect(kpi(page, 'revenue')).toHaveText(inr(p.revenue));
  await expect(kpi(page, 'collected')).toHaveText(inr(p.collected));
  await expect(kpi(page, 'first')).toHaveText(inr(p.first_order_revenue));
  for (const k of ['conversion', 'days', 'arpu']) {
    await expect(kpi(page, k)).toHaveText('\u2013');
    await expect(page.locator('#kpi-' + k + ' .stat-sub')).toHaveText('only when counting by registration date');
  }
  await expect(kpi(page, 'registered')).toHaveText(fmt(dailyFor(FROM30(), t).totals.registered));     /* registrations stay registrations */
  await expect(page.locator('#coverage')).toContainText('of the 23 companies that paid');
  expect(await heads(page, '#camp-head')).toEqual(['Platform', 'Campaign id'].concat(PAY_STAT_HEADS));
  const top = await cells(page.locator('#camp-body tr').first());
  expect(top.slice(0, 2)).toEqual(['Organic', 'not recorded']);                         /* the biggest revenue first (6000) */
  const log = await growthLog(request);
  expect(log.filter((e) => e.report === 'campaigns').pop().query).toEqual({ group_by: 'campaign', from: FROM30(), to: t, date_mode: 'payment' });
  expect(log.filter((e) => e.report === 'revenue').pop().query).toEqual({ from: FROM30(), to: t, date_mode: 'payment' });
  const rev = revenueFor(FROM30(), t, 'payment');
  expect((await cells(page.locator('#daily-total'))).pop()).toBe(inr(rev.totals.revenue));
  await expect(rcol(page, t).locator('title')).toContainText('\u20B91,500 revenue');
  await page.locator('#mode-registration').click();
  await expect(page.locator('#kpi-paying .stat-sub')).toContainText('registered');
  expect(await heads(page, '#camp-head')).toEqual(['Platform', 'Campaign id'].concat(REG_STAT_HEADS));
});

test('the period and the platform filter keep their value when the switch is used', async ({ page }) => {
  await openGrowth(page);
  await page.selectOption('#f-days', '7');
  await expect(rows(page)).toHaveCount(7);
  await page.selectOption('#f-platform', 'meta');
  await page.locator('#mode-payment').click();
  await expect(page.locator('#f-days')).toHaveValue('7');
  await expect(page.locator('#f-platform')).toHaveValue('meta');
  await expect(rows(page)).toHaveCount(7);
  await expect(page.locator('#camp-body tr')).toHaveCount(1);
});

/* ───────────────────────────── when the clickstream is not installed ───────────────────────────── */
test('without the clickstream table the active columns are empty and a note says why', async ({ page, request }) => {
  await growthState(request, { retention: false });
  await openGrowth(page);
  await expect(page.locator('#camp-note')).toContainText('Active at 7 and 30 days needs the app clickstream');
  const row = await cells(page.locator('#camp-body tr').nth(1));
  expect(row[11]).toBe('\u2013');
  expect(row[12]).toBe('\u2013');
});

/* ───────────────────────────── Meta events ───────────────────────────── */
test('the Meta events card shows the counts, the value sent, the last failure and the last event sent', async ({ page, request }) => {
  const errors = await openGrowth(page);
  await expect(page.locator('#meta-card h3')).toHaveText('Meta events');
  await expect(page.locator('#ev-sent .v')).toHaveText('14');
  await expect(page.locator('#ev-sent .s')).toHaveText('\u20B916,520 reported');
  await expect(page.locator('#ev-pending .v')).toHaveText('2');
  await expect(page.locator('#ev-failed .v')).toHaveText('1');
  await expect(page.locator('#ev-failed .v')).toHaveClass(/bad/);
  await expect(page.locator('#ev-skipped .v')).toHaveText('3');
  await expect(page.locator('#ev-last-error')).toContainText('Last failure (Purchase, 3 tries)');
  await expect(page.locator('#ev-last-error .ev-err')).toHaveText('(#100) Invalid parameter');
  await expect(page.locator('#ev-last-sent')).toContainText('27 Dec 2026');
  await expect(page.locator('#ev-last-sent')).toContainText('IST');
  expect(errors).toEqual([]);
});

test('the Meta events card without failures, without the table, and when the report fails', async ({ page, request }) => {
  await growthState(request, { meta: 'quiet' });
  await openGrowth(page);
  await expect(page.locator('#ev-failed .v')).toHaveText('0');
  await expect(page.locator('#ev-failed .v')).not.toHaveClass(/bad/);
  await expect(page.locator('#ev-last-error')).toHaveText('No failures in this period.');

  await growthState(request, { meta: 'unavailable' });
  await page.locator('#refresh-btn').click();
  await expect(page.locator('#meta-body')).toContainText('Meta events are not set up yet');
  await expect(page.locator('#meta-body')).toContainText('does not exist yet');
  await expect(page.locator('#ev-sent')).toHaveCount(0);

  await growthState(request, { fail: { meta: { status: 500, detail: 'Report failed' } } });
  await page.locator('#refresh-btn').click();
  await expect(page.locator('#meta-body')).toContainText('Could not load the Meta event numbers');
  await expect(page.locator('#banner')).toBeEmpty();
  await expect(page.locator('#kpis .stat-tile')).toHaveCount(8);
});

/* ───────────────────────────── the placeholder and the guide ───────────────────────────── */
test('a labelled placeholder holds the place of Meta spend and reach, and the page explains how to read the numbers', async ({ page }) => {
  await openGrowth(page);
  const card = page.locator('#meta-spend-card');
  await expect(card.locator('h3')).toHaveText('Meta ad spend and reach');
  await expect(card).toContainText('Coming with the Meta Marketing API');
  await expect(card).toContainText('Meta Ads Manager');
  expect((await card.locator('.mini-stat .l').allTextContents()).map((x) => x.trim())).toEqual(['Spend', 'Impressions', 'Reach', 'Cost per paying company']);
  const how = page.locator('#howto');
  await expect(how.locator('summary')).toHaveText('How to read these numbers');
  await how.locator('summary').click();
  await expect(how).toContainText('net of GST');
  await expect(how).toContainText('Refunds are not tracked');
  await expect(how).toContainText('Meta Ads Manager');
});
