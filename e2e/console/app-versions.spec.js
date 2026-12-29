'use strict';
/* Admin web console: the App versions page (pages/app_versions.html): the current version of the app on Android and iPhone, the form that
 * records a new release, editing the current row, and the history of every release. Runs against e2e/console/operator-mock.js +
 * app-versions-mock.js (the three /app-versions routes, see app-versions-mock.js for the contract).
 *
 * The page loads SheetJS / jsPDF from a CDN. The suite blocks every outside request, so for the export tests:
 *   - Excel: the real SheetJS from node_modules is served for the CDN address and the downloaded .xlsx is read back;
 *   - PDF: a recording stand-in is served: the test checks WHAT is handed to the PDF (table rows, file name), not the drawing. */
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const XLSX = require('xlsx');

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

const istDay = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

async function opState(request, body) { expect((await request.post(API + '/__op/state', { data: body })).ok()).toBeTruthy(); }
async function avState(request, body) { expect((await request.post(API + '/gen-dashboard/__appversions/state', { data: body })).ok()).toBeTruthy(); }
async function avLog(request) { return (await request.get(API + '/gen-dashboard/__appversions/log')).json(); }
const posts = async (request) => (await avLog(request)).filter((c) => c.method === 'POST');
const patches = async (request) => (await avLog(request)).filter((c) => c.method === 'PATCH');

async function blockOutside(page, { xlsx = false, pdf = false } = {}) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: '' }));
  if (xlsx) await page.route('https://cdn.sheetjs.com/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: XLSX_BROWSER }));
  if (pdf) {
    await page.route('https://cdnjs.cloudflare.com/ajax/libs/jspdf/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: PDF_STUB }));
    await page.route('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/**', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
  }
}
async function login(page, email = 'admin@clockyn.test') {
  await page.goto('/pages/login.html');
  await page.locator('#email').fill(email);
  await page.locator('#loginBtn').click();
  await expect(page.locator('#otpGroup')).toBeVisible();
  await page.locator('.otp-box').first().click();
  await page.keyboard.type('123456');
  await page.locator('#loginBtn').click();
  await page.waitForURL(/dashboard\.html$/);
}
/* signs in, opens App versions and waits for `ready` (the history rows by default); returns the list of page errors seen */
async function openPage(page, { email = 'admin@clockyn.test', libs = {}, ready = '#hist-body tr[data-id]', before } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await blockOutside(page, libs);
  await login(page, email);
  if (before) await before();
  await page.goto('/pages/app_versions.html');
  if (ready) await expect(page.locator(ready).first()).toBeVisible();
  return errors;
}
const card = (page, p) => page.locator('#cur-' + p);
const histRows = (page) => page.locator('#hist-body tr[data-id]');
const cells = async (row) => (await row.locator('td').allTextContents()).map((t) => t.trim());
const confirmOpen = (page) => page.locator('#confirm-modal.open');

async function fillAdd(page, { version, min, force, message, android = true, ios = true } = {}) {
  if (version != null) await page.locator('#a-version').fill(version);
  if (min != null) await page.locator('#a-min').fill(min);
  if (message != null) await page.locator('#a-message').fill(message);
  await page.locator('#a-android').setChecked(android);
  await page.locator('#a-ios').setChecked(ios);
  if (force != null) await page.locator('#a-force').setChecked(force);
}
/* fills the form, presses Add version and confirms */
async function addVersion(page, opts) {
  await fillAdd(page, opts);
  await page.locator('#a-submit').click();
  await expect(confirmOpen(page)).toBeVisible();
  await page.locator('#confirm-ok').click();
}

test.beforeEach(async ({ request }) => { await opState(request, { reset: true }); });

/* ───────────────────────────── menu ───────────────────────────── */
test('App versions is in the menu right after Clickstream and is the highlighted item on its own page', async ({ page }) => {
  const errors = await openPage(page);
  const labels = (await page.locator('#app-sidebar .nav-label').allTextContents()).map((t) => t.trim());
  expect(labels).toContain('App versions');
  expect(labels.indexOf('App versions')).toBe(labels.indexOf('Clickstream') + 1);
  const active = page.locator('#app-sidebar .nav-item.active');
  await expect(active).toHaveCount(1);
  await expect(active).toHaveText(/App versions/);
  await expect(active).toHaveAttribute('href', 'app_versions.html');
  await expect(page.locator('.topbar-title')).toHaveText('App versions');
  await expect(page.locator('h1')).toHaveText('App versions');
  expect(errors).toEqual([]);
});

/* ───────────────────────────── current cards ───────────────────────────── */
test('both current version cards show the version, the minimum, the forced badge, the message and who set it', async ({ page, request }) => {
  const errors = await openPage(page);
  const android = card(page, 'android'), ios = card(page, 'ios');
  await expect(android.locator('.cur-plat')).toHaveText('Android');
  await expect(android.locator('[data-field=version]')).toHaveText('1.0.2');
  await expect(android.locator('[data-field=min]')).toHaveText('1.0.0');
  await expect(android.locator('.badge-orange')).toHaveText('Forced update');
  await expect(android.locator('[data-field=message]')).toHaveText('Please update for the latest fixes');
  await expect(android.locator('[data-field=by]')).toHaveText('Set by admin@clockyn.test on 10 Dec 2026 14:00');
  await expect(ios.locator('.cur-plat')).toHaveText('iPhone');
  await expect(ios.locator('[data-field=version]')).toHaveText('1.0.1');
  await expect(ios.locator('.badge-orange')).toHaveCount(0);
  await expect(ios.locator('[data-field=message]')).toHaveCount(0);
  await expect(ios.locator('[data-field=by]')).toHaveText('Set by admin@clockyn.test on 11 Dec 2026 14:00');
  // the list is asked for without any app id: the server knows it
  const gets = (await avLog(request)).filter((c) => c.method === 'GET');
  expect(gets.length).toBeGreaterThan(0);
  expect(gets[0].query).toEqual({});
  expect(errors).toEqual([]);
});

test('with nothing recorded the cards and the history show an empty state, and the form is still there', async ({ page, request }) => {
  await openPage(page, { ready: null, before: () => avState(request, { empty: true }) });
  await expect(card(page, 'android')).toContainText('No version recorded');
  await expect(card(page, 'ios')).toContainText('No version recorded');
  await expect(page.locator('#hist-body')).toContainText('No versions recorded yet');
  await expect(page.locator('[data-edit]')).toHaveCount(0);
  await expect(page.locator('#add-form')).toBeVisible();
  // the first version can be added from here
  await addVersion(page, { version: '1.0.0' });
  await expect(page.locator('#toast')).toContainText('Version 1.0.0 added for Android and iPhone');
  await expect(histRows(page)).toHaveCount(2);
  await expect(card(page, 'android').locator('[data-field=version]')).toHaveText('1.0.0');
});

/* ───────────────────────────── store links and app id ───────────────────────────── */
test('the store links and the app id are read only server settings', async ({ page }) => {
  await openPage(page);
  await expect(page.locator('#store-note')).toContainText('APP_ID, ANDROID_STORE_URL and IOS_STORE_URL');
  await expect(page.locator('#store-note')).toContainText('The Console does not edit them.');
  // the Play Store link is 61 characters, one more than the page shows in full: it is shortened and the full link is in the tooltip
  await expect(page.locator('#store-android .url')).toHaveText('https://play.google.com/store/apps/details?id=com.clockyn...');
  await expect(page.locator('#store-android .url')).toHaveAttribute('title', 'https://play.google.com/store/apps/details?id=com.clockyn.app');
  await expect(page.locator('#store-ios .url')).toHaveText('https://apps.apple.com/app/id6840534744');
  await expect(page.locator('#app-id')).toHaveText('App id: com.clockyn.app');
  await expect(page.locator('.warn')).toHaveCount(0);
  // nothing on the page edits them
  await expect(page.locator('#store-card input, #store-card textarea, #store-card button')).toHaveCount(0);
});

test('a missing store link shows a warning and a long one is shortened', async ({ page, request }) => {
  const long = 'https://apps.apple.com/in/app/clockyn-attendance-and-payroll/id6840534744?utm_source=console&utm_medium=test&utm_campaign=long-link';
  await openPage(page, { before: () => avState(request, { storeUrls: { android: null, ios: long } }) });
  await expect(page.locator('#store-android .warn')).toHaveText('Not set: the Update now button will do nothing');
  await expect(page.locator('#store-android .url')).toHaveCount(0);
  const url = page.locator('#store-ios .url');
  await expect(url).toContainText('...');
  expect((await url.textContent()).length).toBeLessThanOrEqual(60);
  await expect(url).toHaveAttribute('title', long);
  await expect(page.locator('#store-ios .warn')).toHaveCount(0);
});

/* ───────────────────────────── history ───────────────────────────── */
test('the history lists every release newest first with its status, minimum, forced flag, message, author and India time', async ({ page }) => {
  await openPage(page);
  await expect(histRows(page)).toHaveCount(4);
  expect(await histRows(page).evaluateAll((r) => r.map((x) => x.dataset.id))).toEqual(['4', '3', '2', '1']);
  expect(await cells(histRows(page).nth(0))).toEqual(['1.0.1', 'iPhone', 'Current', '1.0.0', 'No', 'none', 'admin@clockyn.test', '11 Dec 2026 14:00']);
  expect(await cells(histRows(page).nth(1))).toEqual(['1.0.2', 'Android', 'Current', '1.0.0', 'Forced', 'Please update for the latest fixes', 'admin@clockyn.test', '10 Dec 2026 14:00']);
  expect(await cells(histRows(page).nth(2))).toEqual(['1.0.0', 'iPhone', 'Replaced', '1.0.0', 'No', 'none', 'admin@clockyn.test', '01 Dec 2026 14:00']);
  expect(await cells(histRows(page).nth(3))).toEqual(['1.0.0', 'Android', 'Replaced', '1.0.0', 'No', 'none', 'admin@clockyn.test', '01 Dec 2026 14:00']);
});

test('the platform filter narrows the history', async ({ page }) => {
  await openPage(page);
  await page.locator('#f-platform').selectOption('ios');
  expect(await histRows(page).evaluateAll((r) => r.map((x) => x.dataset.id))).toEqual(['4', '2']);
  await page.locator('#f-platform').selectOption('android');
  expect(await histRows(page).evaluateAll((r) => r.map((x) => x.dataset.id))).toEqual(['3', '1']);
  await page.locator('#f-platform').selectOption('');
  await expect(histRows(page)).toHaveCount(4);
});

/* ───────────────────────────── add a version ───────────────────────────── */
test('adding a version for both platforms asks once, sends the right body and moves the old rows to Replaced', async ({ page, request }) => {
  const errors = await openPage(page);
  await expect(page.locator('#a-android')).toBeChecked();
  await expect(page.locator('#a-ios')).toBeChecked();
  await expect(page.locator('#a-min')).toHaveAttribute('placeholder', 'keep current');
  await fillAdd(page, { version: '1.0.5' });
  await page.locator('#a-submit').click();
  await expect(confirmOpen(page)).toBeVisible();
  await expect(page.locator('#confirm-title')).toHaveText('Add version 1.0.5 for Android and iPhone?');
  await expect(page.locator('#confirm-body')).toContainText('This will show the update message to users on versions below 1.0.5.');
  await expect(page.locator('#confirm-body')).not.toContainText('blocked');
  expect((await posts(request)).length).toBe(0);
  await page.locator('#confirm-ok').click();
  await expect(page.locator('#toast')).toContainText('Version 1.0.5 added for Android and iPhone');
  await expect(histRows(page)).toHaveCount(6);
  expect(await histRows(page).evaluateAll((r) => r.map((x) => x.dataset.id))).toEqual(['6', '5', '4', '3', '2', '1']);
  const statusOf = async (id) => (await cells(page.locator('#hist-body tr[data-id="' + id + '"]')))[2];
  expect(await statusOf(6)).toBe('Current');
  expect(await statusOf(5)).toBe('Current');
  expect(await statusOf(4)).toBe('Replaced');
  expect(await statusOf(3)).toBe('Replaced');
  await expect(card(page, 'android').locator('[data-field=version]')).toHaveText('1.0.5');
  await expect(card(page, 'ios').locator('[data-field=version]')).toHaveText('1.0.5');
  await expect(card(page, 'android').locator('[data-field=by]')).toContainText('Set by admin@clockyn.test');
  // the minimum was kept from the current row, the form is empty again
  await expect(card(page, 'android').locator('[data-field=min]')).toHaveText('1.0.0');
  await expect(page.locator('#a-version')).toHaveValue('');
  const sent = await posts(request);
  expect(sent.length).toBe(1);
  expect(sent[0].body).toEqual({ platforms: ['android', 'ios'], version: '1.0.5', min_supported: null, force_update: false, message: null, allow_lower: false });
  expect(Object.keys(sent[0].body)).not.toContain('app_id');
  expect(errors).toEqual([]);
});

test('one platform only, with a minimum and a message', async ({ page, request }) => {
  await openPage(page);
  await fillAdd(page, { version: '1.0.4', min: '1.0.1', message: '  Better battery life  ', ios: false });
  await page.locator('#a-submit').click();
  await expect(confirmOpen(page)).toBeVisible();
  await expect(page.locator('#confirm-title')).toHaveText('Add version 1.0.4 for Android?');
  await expect(page.locator('#confirm-body')).toContainText('Minimum supported 1.0.1: every user on a version below 1.0.1 is blocked until they update the app.');
  await page.locator('#confirm-ok').click();
  await expect(page.locator('#toast')).toContainText('Version 1.0.4 added for Android');
  const sent = (await posts(request))[0].body;
  expect(sent).toEqual({ platforms: ['android'], version: '1.0.4', min_supported: '1.0.1', force_update: false, message: 'Better battery life', allow_lower: false });
  await expect(card(page, 'android').locator('[data-field=version]')).toHaveText('1.0.4');
  await expect(card(page, 'android').locator('[data-field=min]')).toHaveText('1.0.1');
  await expect(card(page, 'android').locator('[data-field=message]')).toHaveText('Better battery life');
  await expect(card(page, 'ios').locator('[data-field=version]')).toHaveText('1.0.1');   // the other platform is untouched
  await expect(histRows(page)).toHaveCount(5);
});

test('a minimum equal to the current one is not treated as a change', async ({ page }) => {
  await openPage(page);
  await fillAdd(page, { version: '1.0.7', min: '1.0.0' });
  await page.locator('#a-submit').click();
  await expect(confirmOpen(page)).toBeVisible();
  await expect(page.locator('#confirm-body')).not.toContainText('Minimum supported');
  await expect(page.locator('#confirm-body')).toContainText('This will show the update message');
});

test('a forced update asks with plain words about who gets blocked, and Cancel sends nothing', async ({ page, request }) => {
  await openPage(page);
  await fillAdd(page, { version: '1.0.6', force: true });
  await page.locator('#a-submit').click();
  await expect(confirmOpen(page)).toBeVisible();
  await expect(page.locator('#confirm-body')).toContainText('Forced update: every user on a version below 1.0.6 is blocked until they update the app.');
  await expect(page.locator('#confirm-ok')).toHaveText('Add and block old versions');
  await expect(page.locator('#confirm-ok')).toHaveClass(/btn-danger/);
  await page.locator('#confirm-cancel').click();
  await expect(confirmOpen(page)).toHaveCount(0);
  expect((await posts(request)).length).toBe(0);
  await expect(histRows(page)).toHaveCount(4);
  await expect(page.locator('#a-version')).toHaveValue('1.0.6');   // what was typed is kept
  // Escape and the X also mean no (a click outside the dialog does not close it)
  await page.locator('#a-submit').click();
  await expect(confirmOpen(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirmOpen(page)).toHaveCount(0);
  await page.locator('#a-submit').click();
  await expect(confirmOpen(page)).toBeVisible();
  await page.locator('#confirm-x').click();
  await expect(confirmOpen(page)).toHaveCount(0);
  expect((await posts(request)).length).toBe(0);
  // and a yes sends force_update: true
  await page.locator('#a-submit').click();
  await page.locator('#confirm-ok').click();
  await expect(page.locator('#toast')).toContainText('Version 1.0.6 added');
  expect((await posts(request))[0].body.force_update).toBe(true);
  await expect(card(page, 'android').locator('.badge-orange')).toHaveText('Forced update');
  await expect(card(page, 'ios').locator('.badge-orange')).toHaveText('Forced update');
});

/* ───────────────────────────── add: checks ───────────────────────────── */
test('the form checks the values like the server does and sends nothing when they are wrong', async ({ page, request }) => {
  await openPage(page);
  const err = page.locator('#a-error');
  await fillAdd(page, { version: 'abc' });
  await page.locator('#a-submit').click();
  await expect(err).toHaveText('Version must be a number like 1.0.3.');
  await fillAdd(page, { version: '' });
  await page.locator('#a-submit').click();
  await expect(err).toHaveText('Version must be a number like 1.0.3.');
  await fillAdd(page, { version: '1.0.5', android: false, ios: false });
  await page.locator('#a-submit').click();
  await expect(err).toHaveText('Choose Android, iPhone or both.');
  await fillAdd(page, { version: '1.0.5', min: '1.x', android: true, ios: true });
  await page.locator('#a-submit').click();
  await expect(err).toHaveText('Minimum supported version must be a number like 1.0.0.');
  await fillAdd(page, { version: '1.0.5', min: '1.1.0' });
  await page.locator('#a-submit').click();
  await expect(err).toHaveText('The minimum supported version must not be higher than the version.');
  await fillAdd(page, { version: '1.0.5', min: '' });
  await page.locator('#a-message').fill('x'.repeat(501));
  await expect(page.locator('#a-count')).toHaveText('501 / 500');
  await expect(page.locator('#a-count')).toHaveClass(/over/);
  await page.locator('#a-submit').click();
  await expect(err).toHaveText('The message is too long (500 characters at most).');
  await page.locator('#a-message').fill('x'.repeat(500));
  await expect(page.locator('#a-count')).toHaveText('500 / 500');
  await expect(page.locator('#a-count')).not.toHaveClass(/over/);
  await expect(confirmOpen(page)).toHaveCount(0);
  expect((await posts(request)).length).toBe(0);
});

/* ───────────────────────────── add: what the server says ───────────────────────────── */
test('a server 409 (already the current version) is shown and nothing changes', async ({ page, request }) => {
  await openPage(page);
  await fillAdd(page, { version: '1.0.1', android: false });
  await page.locator('#a-submit').click();
  await page.locator('#confirm-ok').click();
  await expect(page.locator('#a-error')).toHaveText('version 1.0.1 is already the current version for ios');
  await expect(page.locator('#a-version')).toHaveValue('1.0.1');   // the form keeps its values
  await expect(page.locator('#a-submit')).toBeEnabled();
  await expect(histRows(page)).toHaveCount(4);
  expect((await posts(request)).length).toBe(1);
});

test('a server 400 and a server 500 are shown with the server text', async ({ page, request }) => {
  await openPage(page);
  await avState(request, { fail: { post: { status: 400, detail: 'min_supported must not be higher than the version' } } });
  await addVersion(page, { version: '1.0.5' });
  await expect(page.locator('#a-error')).toHaveText('min_supported must not be higher than the version');
  await avState(request, { fail: { post: { status: 500, detail: 'The version could not be saved' } } });
  await page.locator('#a-submit').click();
  await page.locator('#confirm-ok').click();
  await expect(page.locator('#a-error')).toHaveText('The version could not be saved');
  await expect(histRows(page)).toHaveCount(4);
  await expect(page.locator('#a-submit')).toBeEnabled();
});

test('a lower version is refused by the server; ticking Allow a lower version rolls back', async ({ page, request }) => {
  await openPage(page);
  await expect(page.locator('#a-lower-wrap')).toBeHidden();
  await fillAdd(page, { version: '1.0.1', ios: false });
  await page.locator('#a-submit').click();
  await page.locator('#confirm-ok').click();
  await expect(page.locator('#a-error')).toHaveText('version 1.0.1 is lower than the current 1.0.2 for android; tick allow_lower to roll back');
  await expect(page.locator('#a-lower-wrap')).toBeVisible();
  await expect(page.locator('#a-lower')).not.toBeChecked();
  await expect(histRows(page)).toHaveCount(4);
  await page.locator('#a-lower').check();
  await page.locator('#a-submit').click();
  await expect(confirmOpen(page)).toBeVisible();
  await expect(page.locator('#confirm-body')).toContainText('You are adding a lower version than the current one (a roll back).');
  await page.locator('#confirm-ok').click();
  await expect(page.locator('#toast')).toContainText('Version 1.0.1 added for Android');
  await expect(card(page, 'android').locator('[data-field=version]')).toHaveText('1.0.1');
  await expect(page.locator('#a-lower-wrap')).toBeHidden();
  const sent = await posts(request);
  expect(sent.length).toBe(2);
  expect(sent[1].body.allow_lower).toBe(true);
  // the old current row (1.0.2) is now Replaced, the new row is Current
  expect(await cells(histRows(page).first())).toEqual(['1.0.1', 'Android', 'Current', '1.0.0', 'No', 'none', 'admin@clockyn.test', (await cells(histRows(page).first()))[7]]);
  expect((await cells(page.locator('#hist-body tr[data-id="3"]')))[2]).toBe('Replaced');
});

test('an atomic failure for one platform saves nothing for the other', async ({ page, request }) => {
  await openPage(page);
  // android is at 1.0.2 and iPhone at 1.0.1: 1.0.1 is a lower version on Android and the current one on iPhone, so the server refuses the whole request
  await fillAdd(page, { version: '1.0.1' });
  await page.locator('#a-submit').click();
  await page.locator('#confirm-ok').click();
  await expect(page.locator('#a-error')).toContainText('lower than the current 1.0.2 for android');
  await expect(histRows(page)).toHaveCount(4);
  await page.locator('#refresh-btn').click();
  await expect(card(page, 'ios').locator('[data-field=version]')).toHaveText('1.0.1');
  await expect(histRows(page)).toHaveCount(4);
});

/* ───────────────────────────── edit current ───────────────────────────── */
test('Edit current opens with the current values and refuses an empty change', async ({ page }) => {
  await openPage(page);
  await card(page, 'android').locator('[data-edit=android]').click();
  await expect(page.locator('#edit-modal.open')).toBeVisible();
  await expect(page.locator('#edit-title')).toHaveText('Edit Android 1.0.2');
  await expect(page.locator('#e-min')).toHaveValue('1.0.0');
  await expect(page.locator('#e-force')).toBeChecked();
  await expect(page.locator('#e-message')).toHaveValue('Please update for the latest fixes');
  await page.locator('#edit-save').click();
  await expect(page.locator('#edit-error')).toHaveText('Nothing to change.');
  await page.locator('#e-min').fill('2.0.0');
  await page.locator('#edit-save').click();
  await expect(page.locator('#edit-error')).toHaveText('The minimum supported version must not be higher than the version.');
  await page.locator('#e-min').fill('1.x');
  await page.locator('#edit-save').click();
  await expect(page.locator('#edit-error')).toHaveText('Minimum supported version must be a number like 1.0.0.');
  await page.keyboard.press('Escape');
  await expect(page.locator('#edit-modal.open')).toHaveCount(0);
});

test('changing only the message saves without a question', async ({ page, request }) => {
  await openPage(page);
  await card(page, 'android').locator('[data-edit=android]').click();
  await page.locator('#e-message').fill('A new text');
  await expect(page.locator('#e-count')).toHaveText('10 / 500');
  await page.locator('#edit-save').click();
  await expect(page.locator('#edit-modal.open')).toHaveCount(0);
  await expect(page.locator('#toast')).toContainText('Android 1.0.2 updated');
  await expect(card(page, 'android').locator('[data-field=message]')).toHaveText('A new text');
  expect((await patches(request))[0].body).toEqual({ message: 'A new text' });
  expect((await patches(request))[0].path).toBe('/app-versions/3');
  // an empty message is sent as null and the message block disappears
  await card(page, 'android').locator('[data-edit=android]').click();
  await page.locator('#e-message').fill('');
  await page.locator('#edit-save').click();
  await expect(card(page, 'android').locator('[data-field=message]')).toHaveCount(0);
  expect((await patches(request))[1].body).toEqual({ message: null });
  await expect(histRows(page)).toHaveCount(4);   // an edit never adds a history row
});

test('forcing the update or raising the minimum asks first, and the confirmed change is saved', async ({ page, request }) => {
  await openPage(page);
  await card(page, 'ios').locator('[data-edit=ios]').click();
  await expect(page.locator('#edit-title')).toHaveText('Edit iPhone 1.0.1');
  await expect(page.locator('#e-force')).not.toBeChecked();
  await page.locator('#e-force').check();
  await page.locator('#e-min').fill('1.0.1');
  await page.locator('#edit-save').click();
  await expect(confirmOpen(page)).toBeVisible();
  await expect(page.locator('#confirm-title')).toHaveText('Change iPhone 1.0.1?');
  await expect(page.locator('#confirm-body')).toContainText('Forced update: every user on a version below 1.0.1 is blocked until they update the app.');
  await expect(page.locator('#confirm-body')).toContainText('Minimum supported 1.0.1: every user on a version below 1.0.1 is blocked until they update the app.');
  // No keeps the modal open and sends nothing
  await page.locator('#confirm-cancel').click();
  await expect(page.locator('#edit-modal.open')).toBeVisible();
  expect((await patches(request)).length).toBe(0);
  await page.locator('#edit-save').click();
  await page.locator('#confirm-ok').click();
  await expect(page.locator('#edit-modal.open')).toHaveCount(0);
  expect((await patches(request))[0].body).toEqual({ min_supported: '1.0.1', force_update: true });
  await expect(card(page, 'ios').locator('.badge-orange')).toHaveText('Forced update');
  await expect(card(page, 'ios').locator('[data-field=min]')).toHaveText('1.0.1');
  expect(await cells(histRows(page).first())).toEqual(['1.0.1', 'iPhone', 'Current', '1.0.1', 'Forced', 'none', 'admin@clockyn.test', (await cells(histRows(page).first()))[7]]);
});

test('turning the force off does not ask, and a server error stays inside the open modal', async ({ page, request }) => {
  await openPage(page);
  await card(page, 'android').locator('[data-edit=android]').click();
  await page.locator('#e-force').uncheck();
  await page.locator('#edit-save').click();
  await expect(confirmOpen(page)).toHaveCount(0);
  await expect(card(page, 'android').locator('.badge-orange')).toHaveCount(0);
  expect((await patches(request))[0].body).toEqual({ force_update: false });
  await avState(request, { fail: { patch: { status: 409, detail: 'Only the current version can be edited' } } });
  await card(page, 'android').locator('[data-edit=android]').click();
  await page.locator('#e-message').fill('Another text');
  await page.locator('#edit-save').click();
  await expect(page.locator('#edit-error')).toHaveText('Only the current version can be edited');
  await expect(page.locator('#edit-modal.open')).toBeVisible();
  await expect(page.locator('#edit-save')).toBeEnabled();
});

/* ───────────────────────────── who may change things ───────────────────────────── */
test('a Staff operator sees the page read only: a note, no form, no Edit button, and the server refuses a direct call', async ({ page, request }) => {
  const errors = await openPage(page, { email: 'staff@clockyn.test' });
  await expect(page.locator('#add-readonly')).toHaveText('Only the main admin can add versions.');
  await expect(page.locator('#add-form')).toHaveCount(0);
  await expect(page.locator('[data-edit]')).toHaveCount(0);
  await expect(card(page, 'android').locator('[data-field=version]')).toHaveText('1.0.2');
  await expect(histRows(page)).toHaveCount(4);
  await expect(page.locator('#store-android .url')).toBeVisible();
  const post = await request.post(API + '/app-versions', { data: { platforms: ['android'], version: '3.0.0' }, headers: { 'x-admin-id': 'staff@clockyn.test' } });
  expect(post.status()).toBe(403);
  expect((await post.json()).detail).toBe('Only role_id=1 admins can perform this action');
  const patch = await request.patch(API + '/app-versions/3', { data: { force_update: false }, headers: { 'x-admin-id': 'staff@clockyn.test' } });
  expect(patch.status()).toBe(403);
  expect(errors).toEqual([]);
});

/* ───────────────────────────── loading, errors, ordering ───────────────────────────── */
test('while the list loads there are placeholders, then the real values', async ({ page, request }) => {
  await openPage(page, { ready: null, before: () => avState(request, { delayMs: 900 }) });
  await expect(card(page, 'android').locator('.skeleton').first()).toBeVisible();
  await expect(page.locator('#hist-body .sk-row').first()).toBeVisible();
  await expect(histRows(page).first()).toBeVisible();
  await expect(card(page, 'android').locator('.skeleton')).toHaveCount(0);
  await expect(card(page, 'android').locator('[data-field=version]')).toHaveText('1.0.2');
  // the form is usable even while the list is still loading
});

test('a failed load shows the server message with Try again, keeps the form, and recovers', async ({ page, request }) => {
  await openPage(page, { ready: '#banner .empty', before: () => avState(request, { fail: { get: { status: 500, detail: 'Database unavailable' } } }) });
  await expect(page.locator('#banner')).toContainText('Could not load the app versions');
  await expect(page.locator('#banner')).toContainText('Database unavailable');
  await expect(page.locator('#add-form')).toBeVisible();
  await expect(card(page, 'android')).toContainText('No version to show');
  await avState(request, { fail: {} });
  await page.locator('#retry-btn').click();
  await expect(card(page, 'android').locator('[data-field=version]')).toHaveText('1.0.2');
  await expect(page.locator('#banner .empty')).toHaveCount(0);
});

test('an older, slower answer never replaces a newer one', async ({ page, request }) => {
  await openPage(page, { ready: null, before: () => avState(request, { delayGetOnceMs: 1500 }) });
  await expect.poll(async () => (await avLog(request)).filter((c) => c.method === 'GET').length).toBe(1);   // the slow request has been sent
  await avState(request, { addRow: { platform: 'android', version: '1.0.3' } });                              // the data changes after it was read
  await page.locator('#refresh-btn').click();
  await expect(card(page, 'android').locator('[data-field=version]')).toHaveText('1.0.3');
  await page.waitForTimeout(1900);                                                                           // the slow (stale) answer arrives now
  await expect(card(page, 'android').locator('[data-field=version]')).toHaveText('1.0.3');
  await expect(histRows(page)).toHaveCount(5);
});

/* ───────────────────────────── export ───────────────────────────── */
test('Export Excel downloads the history that is on screen', async ({ page }) => {
  await openPage(page, { libs: { xlsx: true } });
  await page.locator('#f-platform').selectOption('android');
  await page.locator('#export-btn').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#av-export-menu button', { hasText: 'Export Excel' }).click()]);
  expect(download.suggestedFilename()).toBe('Clockyn_App_versions_' + istDay() + '.xlsx');
  const wb = XLSX.readFile(await download.path());
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
  expect(rows[0]).toEqual(['Version', 'Platform', 'Status', 'Minimum supported', 'Forced update', 'Message', 'Added by', 'Date (India time)']);
  expect(rows.length).toBe(3);
  expect(rows[1]).toEqual(['1.0.2', 'Android', 'Current', '1.0.0', 'Yes', 'Please update for the latest fixes', 'admin@clockyn.test', '10 Dec 2026 14:00']);
  expect(rows[2].slice(0, 3)).toEqual(['1.0.0', 'Android', 'Replaced']);
});

test('Export PDF hands the history rows and a file name to the PDF helper', async ({ page }) => {
  await openPage(page, { libs: { pdf: true } });
  await page.locator('#export-btn').click();
  await page.locator('#av-export-menu button', { hasText: 'Export PDF' }).click();
  const pdf = await page.evaluate(() => window.__pdf);
  expect(pdf.name).toBe('Clockyn_App_versions_' + istDay() + '.pdf');
  expect(pdf.tables[0].head[0]).toEqual(['Version', 'Platform', 'Status', 'Minimum supported', 'Forced update', 'Message', 'Added by', 'Date (India time)']);
  expect(pdf.tables[0].body.length).toBe(4);
  expect(pdf.tables[0].body[0].slice(0, 3)).toEqual(['1.0.1', 'iPhone', 'Current']);
  expect(JSON.stringify(pdf.calls)).toContain('App versions');
});

/* ───────────────────────────── escaping ───────────────────────────── */
test('text from the server is shown as text, never as HTML', async ({ page, request }) => {
  const dialogs = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  const errors = await openPage(page, { before: () => avState(request, { hostile: true }) });
  await expect(card(page, 'android').locator('[data-field=version]')).toHaveText('9.9.9');
  await expect(card(page, 'android').locator('[data-field=message]')).toContainText('<img src=x onerror="window.__pwned=1">');
  await expect(card(page, 'android').locator('[data-field=message]')).toContainText('"quoted" & <b>bold</b>');
  await expect(card(page, 'android').locator('[data-field=by]')).toContainText('<img src=x onerror="window.__pwned=1">@x.test');
  await expect(page.locator('#store-ios .url')).toContainText('<script>window.__pwned=2</script>');
  await expect(page.locator('#store-ios .url')).toHaveAttribute('title', 'https://x.test/?b="x"<script>window.__pwned=2</script>');
  await expect(histRows(page).first().locator('td.msg')).toContainText('<img src=x');
  expect(await page.locator('img[src="x"]').count()).toBe(0);
  expect(await page.locator('#cur-android b, #hist-body b').count()).toBe(0);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  expect(dialogs).toEqual([]);
  expect(errors).toEqual([]);
});

/* ───────────────────────────── phone width ───────────────────────────── */
test('at 390 px the cards stack, the form is usable and nothing runs off the screen', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  const a = await card(page, 'android').boundingBox(), i = await card(page, 'ios').boundingBox();
  expect(Math.abs(a.x - i.x)).toBeLessThan(2);     // same column
  expect(i.y).toBeGreaterThan(a.y + a.height - 2);  // iPhone under Android
  expect(a.width).toBeGreaterThan(300);
  await page.locator('#a-submit').scrollIntoViewIfNeeded();
  const btn = await page.locator('#a-submit').boundingBox();
  expect(btn.x).toBeGreaterThanOrEqual(0);
  expect(btn.x + btn.width).toBeLessThanOrEqual(391);
  // the whole add flow works at this width
  await addVersion(page, { version: '1.0.8' });
  await expect(page.locator('#toast')).toContainText('Version 1.0.8 added');
  expect((await posts(request)).length).toBe(1);
  // the confirm box fits too
  await fillAdd(page, { version: '1.0.9', force: true });
  await page.locator('#a-submit').click();
  const box = await page.locator('#confirm-modal .modal-box').boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(391);
  await page.locator('#confirm-cancel').click();
});
