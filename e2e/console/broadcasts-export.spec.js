'use strict';
/* Admin web console: Export (Excel / PDF) of a sent broadcast: the message, the filters that were used, the result counts and every recipient
 * with the notification and read state. Runs against e2e/console/operator-mock.js + broadcasts-mock.js.
 *
 * The page loads SheetJS / jsPDF from a CDN. The suite blocks every outside request, so here:
 *   - Excel: the real SheetJS from node_modules is served for the CDN address, the downloaded .xlsx is opened and read back;
 *   - PDF: jsPDF is not installed in this repo, so a recording stand-in is served: the test checks WHAT is handed to the PDF
 *     (tables, rows, file name), not the drawing itself. */
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const XLSX = require('xlsx');

const API = 'http://127.0.0.1:' + (process.env.CONSOLE_API_PORT || 8891);
const BC = API + '/gen-dashboard/broadcasts';
const XLSX_BROWSER = fs.readFileSync(path.join(path.dirname(require.resolve('xlsx/package.json')), 'dist', 'xlsx.full.min.js'), 'utf8');

/* records every call the page makes to jsPDF / AutoTable, and publishes it on window.__pdf when save() is called */
const PDF_STUB = `
(function () {
  function Doc(opts) { this.calls = []; this.tables = []; this.opts = opts; this.pages = 1; this.internal = { pageSize: { getWidth: function () { return 842; }, getHeight: function () { return 595; } }, getNumberOfPages: function () { return 1; } }; }
  var rec = function (n) { return function () { this.calls.push([n].concat([].slice.call(arguments))); return this; }; };
  ['setFontSize', 'setTextColor', 'text', 'addPage', 'setPage'].forEach(function (n) { Doc.prototype[n] = rec(n); });
  Doc.prototype.splitTextToSize = function (s) { return [s]; };
  Doc.prototype.autoTable = function (o) { this.tables.push({ head: o.head, body: o.body, startY: o.startY }); this.lastAutoTable = { finalY: (o.startY || 0) + 60 }; };
  Doc.prototype.save = function (name) { window.__pdf = { name: name, tables: this.tables, calls: this.calls, opts: this.opts }; };
  var jsPDF = function (o) { return new Doc(o); };
  jsPDF.API = { autoTable: Doc.prototype.autoTable };
  window.jspdf = { jsPDF: jsPDF };
})();`;

async function opState(request, body) { expect((await request.post(API + '/__op/state', { data: body })).ok()).toBeTruthy(); }

async function withLibs(page, { xlsx = true, pdf = true } = {}) {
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
async function openSent(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await page.goto('/pages/broadcasts.html#sent');
  await expect(page.locator('.bc-item').first()).toBeVisible();
  return errors;
}
const card = (page, title) => page.locator('.bc-item', { hasText: title });
async function pickExport(page, title, label) {
  const c = card(page, title);
  await c.getByRole('button', { name: 'Export' }).click();
  await c.getByRole('menuitem', { name: label }).click();
}
async function downloadXlsx(page, title) {
  const [dl] = await Promise.all([page.waitForEvent('download'), pickExport(page, title, 'Excel (.xlsx)')]);
  const file = await dl.path();
  return { name: dl.suggestedFilename(), wb: XLSX.readFile(file) };
}
const sheetRows = (wb, name) => XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' });
const kv = (rows) => Object.fromEntries(rows.filter((r) => r.length >= 2 && r[0] !== '').map((r) => [r[0], r[1]]));
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

test.beforeEach(async ({ request }) => { await opState(request, { reset: true }); });

test('Excel: one file with the message, the filters used, the counts and every recipient (all, read, unread)', async ({ page }) => {
  await withLibs(page);
  const errors = await openSent(page);
  const { name, wb } = await downloadXlsx(page, 'Happy New Year from Clockyn');

  expect(name).toBe('Broadcast - Happy New Year from Clockyn - ' + today() + '.xlsx');
  expect(wb.SheetNames).toEqual(['Summary', 'All recipients', 'Read', 'Unread']);

  const summary = sheetRows(wb, 'Summary');
  const headings = summary.map((r) => r[0]);
  expect(headings).toContain('MESSAGE');
  expect(headings).toContain('RESULT');
  expect(headings).toContain('FILTERS USED');
  const k = kv(summary);
  expect(k['Title']).toBe('Happy New Year from Clockyn');
  expect(k['Message']).toBe('Wishing you a year of on-time shifts and happy teams.\nThank you for trusting Clockyn.');
  expect(k['Sent to']).toBe('Admins only');
  expect(k['Status']).toBe('Sent');
  expect(k['Created by']).toBe('admin@clockyn.test');
  expect(k['Recipients']).toBe(6);
  expect(k['Read']).toBe(2);
  expect(k['Unread']).toBe(4);
  expect(k['Read rate']).toBe('33%');
  expect(k['Failed']).toBe(1);
  expect(k['No device']).toBe(1);
  expect(k['Notification sent']).toBe(4);
  expect(k['Clients']).toBe('Active clients');
  expect(k['State']).toBe('Tamil Nadu');

  const cols = ['#', 'Company', 'Name', 'Role', 'Mobile', 'Email', 'Notification', 'Sent at (IST)', 'Read status', 'Read at (IST)'];
  const all = sheetRows(wb, 'All recipients'), read = sheetRows(wb, 'Read'), unread = sheetRows(wb, 'Unread');
  for (const rows of [all, read, unread]) expect(rows[0]).toEqual(cols);
  expect(all.length - 1).toBe(6);
  expect(read.length - 1).toBe(2);
  expect(unread.length - 1).toBe(4);
  expect(all.slice(1).map((r) => r[0])).toEqual([1, 2, 3, 4, 5, 6]);
  expect(read.slice(1).every((r) => r[8] === 'Read' && r[9] !== '')).toBe(true);
  expect(unread.slice(1).every((r) => r[8] === 'Unread' && r[9] === '')).toBe(true);
  expect(read.slice(1).map((r) => r[0])).toEqual([1, 2]);                      /* numbered again inside each sheet */
  expect(unread.slice(1).map((r) => r[0])).toEqual([1, 2, 3, 4]);
  expect(all.slice(1).every((r) => r[1] && r[2] && r[3] === 'Admin' && r[4] && r[5])).toBe(true);   /* company, name, role, mobile, e-mail */
  expect(all.slice(1).map((r) => r[6]).sort()).toEqual(['Failed', 'No device', 'Sent', 'Sent', 'Sent', 'Sent']);
  expect(errors).toEqual([]);
  await expect(page.locator('#toast')).toContainText('Excel file downloaded (6 recipients)');
});

test('PDF: the message, the counts, the filters and every recipient are handed to the document, with the right file name', async ({ page }) => {
  await withLibs(page);
  const errors = await openSent(page);
  await pickExport(page, 'Happy New Year from Clockyn', 'PDF');
  await page.waitForFunction(() => window.__pdf);
  const pdf = await page.evaluate(() => window.__pdf);

  expect(pdf.name).toBe('Broadcast - Happy New Year from Clockyn - ' + today() + '.pdf');
  expect(pdf.opts).toMatchObject({ orientation: 'landscape', format: 'a4' });
  expect(pdf.tables).toHaveLength(4);                                           /* message, counts, filters, recipients */
  const [message, counts, filters, recips] = pdf.tables;
  expect(message.head[0][0].content).toBe('Message');
  expect(message.body).toContainEqual(['Title', 'Happy New Year from Clockyn']);
  expect(message.body).toContainEqual(['Sent to', 'Admins only']);
  expect(counts.head[0]).toEqual(['Recipients', 'Read', 'Unread', 'Read rate', 'Notification sent', 'Failed', 'No device', 'Pending']);
  expect(counts.body[0]).toEqual(['6', '2', '4', '33%', '4', '1', '1', '0']);
  expect(filters.head[0][0].content).toBe('Filters used');
  expect(filters.body).toContainEqual(['State', 'Tamil Nadu']);
  expect(recips.head[0]).toHaveLength(10);
  expect(recips.body).toHaveLength(6);
  expect(recips.body.filter((r) => r[8] === 'Read')).toHaveLength(2);
  expect(recips.body.filter((r) => r[8] === 'Unread')).toHaveLength(4);
  expect(errors).toEqual([]);
  await expect(page.locator('#toast')).toContainText('PDF file downloaded (6 recipients)');
});

test('PDF: characters a PDF font cannot draw (emoji, Tamil) become "?" and the file says so; the rupee sign and smart quotes are kept readable', async ({ page, request }) => {
  await withLibs(page);
  const r = await request.post(BC, { data: { title: 'Pongal ₹500 off – “grab it” 🎉 வணக்கம்', body: 'Offer', audience_role: 'admins', filters: {}, send_mode: 'now' } });
  expect(r.ok()).toBeTruthy();
  await openSent(page);
  await pickExport(page, 'Pongal', 'PDF');
  await page.waitForFunction(() => window.__pdf);
  const pdf = await page.evaluate(() => window.__pdf);
  const title = pdf.tables[0].body.find((row) => row[0] === 'Title')[1];
  expect(title.startsWith('Pongal Rs.500 off - "grab it" ')).toBe(true);
  expect(title).toContain('?');
  expect(title).not.toMatch(/[஀-௿\uD83C]/);
  const footer = pdf.calls.filter((c) => c[0] === 'text').map((c) => String(c[1])).join('\n');
  expect(footer).toContain('cannot be shown in a PDF');
  /* the Excel file of the same message keeps the real text */
  const { wb } = await downloadXlsx(page, 'Pongal');
  expect(kv(sheetRows(wb, 'Summary'))['Title']).toContain('வணக்கம்');
});

test('Export is offered only where there are recipients; the menu opens, closes with Escape and an outside click, and gives the focus back', async ({ page }) => {
  await withLibs(page);
  await openSent(page);
  await expect(page.getByRole('button', { name: 'Export' })).toHaveCount(1);          /* only the sent one; scheduled / missed / cancelled have nobody */
  const c = card(page, 'Happy New Year from Clockyn');
  const toggle = c.getByRole('button', { name: 'Export' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(c.locator('[role="menuitem"]')).toHaveCount(2);            /* in the page, but not shown until the menu is open */
  await expect(c.locator('[role="menuitem"]').first()).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(c.getByRole('menuitem', { name: 'Excel (.xlsx)' })).toBeVisible();
  await expect(c.getByRole('menuitem', { name: 'PDF' })).toBeVisible();
  await expect(c.getByRole('menuitem', { name: 'Excel (.xlsx)' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(c.getByRole('menuitem', { name: 'PDF' })).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
  await toggle.click();
  await expect(c.getByRole('menuitem', { name: 'PDF' })).toBeVisible();
  await page.locator('.page-header, h1').first().click();
  await expect(c.getByRole('menuitem', { name: 'PDF' })).toBeHidden();
});

test('a long list is fetched page by page (500 at a time) and all of it is in the file', async ({ page }) => {
  await withLibs(page);
  const total = 1203, calls = [];
  await page.route(/\/gen-dashboard\/broadcasts\/[^/?]+\/recipients\?/, async (route) => {
    const u = new URL(route.request().url());
    const limit = Number(u.searchParams.get('limit')), offset = Number(u.searchParams.get('offset'));
    calls.push({ limit, offset, state: u.searchParams.get('state') });
    const items = [];
    for (let i = offset; i < Math.min(total, offset + limit); i++) {
      items.push({ user_id: 'u' + i, name: 'Person ' + i, role_id: 1, org_id: 'o' + i, org_name: 'Company ' + i, mobile_number: '98000' + String(i).padStart(5, '0'), email: 'p' + i + '@x.test',
        push_status: i % 7 === 0 ? 'failed' : 'sent', pushed_at: '2031-03-15T04:00:00Z', read_at: i % 3 === 0 ? '2031-03-15T05:00:00Z' : null });
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items, total }) });
  });
  await openSent(page);
  const { wb } = await downloadXlsx(page, 'Happy New Year from Clockyn');
  expect(calls).toEqual([{ limit: 500, offset: 0, state: 'all' }, { limit: 500, offset: 500, state: 'all' }, { limit: 500, offset: 1000, state: 'all' }]);
  expect(sheetRows(wb, 'All recipients').length - 1).toBe(total);
  const k = kv(sheetRows(wb, 'Summary'));
  expect(k['Recipients']).toBe(total);
  expect(k['Read']).toBe(Math.ceil(total / 3));                                 /* i % 3 === 0 */
  expect(sheetRows(wb, 'Read').length - 1 + sheetRows(wb, 'Unread').length - 1).toBe(total);
  expect(sheetRows(wb, 'All recipients')[total][0]).toBe(total);              /* last row number */
});

test('every filter that was used is listed in full (the on-screen summary shortens long lists)', async ({ page, request }) => {
  await withLibs(page);
  const opts = await (await request.get(BC + '/filter-options')).json();
  const states = opts.states.filter((s) => !/^__none__$/.test(String(s.key))).slice(0, 4);
  expect(states.length).toBeGreaterThanOrEqual(4);
  const filters = { org_status: 'all', states: states.map((s) => s.key), has_paid: 'yes', registered_within_days: 1000, staff_min: 1, has_gst: 'yes' };
  const r = await request.post(BC, { data: { title: 'Many filters', body: 'x', audience_role: 'admins_managers', filters, send_mode: 'now' } });
  expect(r.ok(), await r.text()).toBeTruthy();
  await openSent(page);
  const { wb } = await downloadXlsx(page, 'Many filters');
  const k = kv(sheetRows(wb, 'Summary'));
  expect(k['Sent to']).toBe('Admins + managers');
  expect(k['Clients']).toBe('All clients (active and inactive)');
  for (const s of states) expect(k['State']).toContain(String(s.label));          /* all four, not "a, b, c +1" */
  expect(k['State']).not.toMatch(/\+\d/);
  expect(k['Payments']).toBe('Has paid before');
  expect(k['Registered in the last']).toBe('1000 days');
  expect(k['Number of staff']).toBe('1 or more');
  expect(k['GST']).toBe('With GST number');
});

test('a broadcast without any filter says so', async ({ page, request }) => {
  await withLibs(page);
  await request.post(BC, { data: { title: 'To everyone', body: 'x', audience_role: 'admins', filters: {}, send_mode: 'now' } });
  await openSent(page);
  const { wb } = await downloadXlsx(page, 'To everyone');
  const k = kv(sheetRows(wb, 'Summary'));
  expect(k['Clients']).toBe('Active clients');
  expect(k['Other filters']).toBe('None: every active client matched');
});

test('when the export tool did not load, the page says so and nothing is downloaded', async ({ page }) => {
  await withLibs(page, { xlsx: false, pdf: false });
  await openSent(page);
  let downloaded = false;
  page.on('download', () => { downloaded = true; });
  await pickExport(page, 'Happy New Year from Clockyn', 'Excel (.xlsx)');
  await expect(page.locator('#toast')).toContainText('export tool could not be loaded');
  await pickExport(page, 'Happy New Year from Clockyn', 'PDF');
  await expect(page.locator('#toast')).toContainText('export tool could not be loaded');
  expect(downloaded).toBe(false);
  await expect(card(page, 'Happy New Year from Clockyn').getByRole('button', { name: 'Export' })).toBeEnabled();
});

test('a failing request ends with a clear message, no file, and the button is usable again', async ({ page }) => {
  await withLibs(page);
  await openSent(page);
  let downloaded = false;
  page.on('download', () => { downloaded = true; });
  let fail = true;
  await page.route(/\/gen-dashboard\/broadcasts\/[^/?]+\/recipients\?/, (route) => (fail ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'database is busy' }) }) : route.fallback()));
  await pickExport(page, 'Happy New Year from Clockyn', 'Excel (.xlsx)');
  await expect(page.locator('#toast')).toContainText('Could not create the file: database is busy');
  expect(downloaded).toBe(false);
  const toggle = card(page, 'Happy New Year from Clockyn').getByRole('button', { name: 'Export' });
  await expect(toggle).toBeEnabled();
  fail = false;
  const [dl] = await Promise.all([page.waitForEvent('download'), pickExport(page, 'Happy New Year from Clockyn', 'Excel (.xlsx)')]);
  expect(dl.suggestedFilename()).toMatch(/\.xlsx$/);
});

test('a message deleted meanwhile: "no longer exists" and the list refreshes', async ({ page, request }) => {
  await withLibs(page);
  await openSent(page);
  const id = (await (await request.get(BC + '?limit=50')).json()).items.find((b) => b.title === 'Happy New Year from Clockyn').broadcast_id;
  expect((await request.delete(BC + '/' + id)).ok()).toBeTruthy();
  await pickExport(page, 'Happy New Year from Clockyn', 'PDF');
  await expect(page.locator('#toast')).toContainText('no longer exists');
  await expect(card(page, 'Happy New Year from Clockyn')).toHaveCount(0);
});

test('phone width (390 px): the menu stays inside the screen, the page does not scroll sideways', async ({ page }) => {
  await withLibs(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await openSent(page);
  const c = card(page, 'Happy New Year from Clockyn');
  await c.getByRole('button', { name: 'Export' }).click();
  const box = await c.getByRole('menuitem', { name: 'PDF' }).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
