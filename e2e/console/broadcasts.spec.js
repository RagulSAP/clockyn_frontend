'use strict';
/* Admin web console: pages/broadcasts.html (marketing broadcasts: Compose + Sent & scheduled) against e2e/console/operator-mock.js + broadcasts-mock.js.
 * The mock really counts the audience from a small seed (15 organisations), so the numbers in these tests are real, not canned. */
const { test, expect } = require('@playwright/test');

const API = 'http://127.0.0.1:' + (process.env.CONSOLE_API_PORT || 8891);
const BC = API + '/gen-dashboard/broadcasts';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function opState(request, body) { expect((await request.post(API + '/__op/state', { data: body })).ok()).toBeTruthy(); }
async function ctl(request, body) { const r = await request.post(API + '/gen-dashboard/__broadcasts/state', { data: body }); expect(r.ok()).toBeTruthy(); return r.json(); }
const bcLog = async (request) => (await request.get(API + '/gen-dashboard/__broadcasts/log')).json();
const calls = async (request, method, tail) => (await bcLog(request)).filter((r) => r.method === method && r.path === '/gen-dashboard/broadcasts' + tail);
const previews = async (request) => (await calls(request, 'POST', '/audience-preview')).map((r) => r.body);
const lastPreview = async (request) => { const p = await previews(request); return p[p.length - 1]; };
const createCalls = async (request) => (await bcLog(request)).filter((r) => r.method === 'POST' && r.path === '/gen-dashboard/broadcasts');

test.beforeEach(async ({ page, request }) => {
  await opState(request, { reset: true });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: '' }));
});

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
async function openPage(page, hash = '') {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await page.goto('/pages/broadcasts.html' + hash);
  await expect(page.locator('#f-states')).toBeEnabled();                 /* filter-options loaded */
  await expect(page.locator('#pv-recipients, .bc-sum-empty').first()).toBeAttached();   /* first audience count */
  return errors;
}
/* helpers for the filter panel */
async function group(page, id) { const d = page.locator('#grp-' + id); if (!(await d.evaluate((el) => el.open))) await d.locator('> summary').click(); }
async function pick(page, key, ...labels) {
  const trig = page.locator('#f-' + key);
  await trig.click();
  const panel = page.locator('#ms-panel-' + key);
  await expect(panel).toBeVisible();
  for (const l of labels) await panel.locator('.ms-opt', { hasText: l }).locator('input').check();
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(panel).toBeHidden();
}
async function optionTexts(page, key) {
  await page.locator('#f-' + key).click();
  const t = await page.locator('#ms-panel-' + key + ' .ms-opt .lbl').allTextContents();
  await page.keyboard.press('Escape');
  return t;
}
const trigText = (page, key) => page.locator('#ms-val-' + key);
const recipients = (page) => page.locator('#pv-recipients');
const fillBasics = async (page, title = 'Happy New Year', body = 'Wishing you a great year ahead.') => { await page.locator('#bc-title').fill(title); await page.locator('#bc-body').fill(body); };

/* ───────────────────────────── sidebar ───────────────────────────── */
test('the sidebar has a Broadcasts link on other pages and highlights it on its own page', async ({ page }) => {
  await login(page);
  const link = page.locator('#app-sidebar a.nav-item[href="broadcasts.html"]');
  await expect(link).toContainText('Broadcasts');
  await expect(link).not.toHaveClass(/active/);
  await expect(link.locator('svg')).toHaveCount(1);
  await page.goto('/pages/referrals.html');
  await expect(page.locator('#app-sidebar a.nav-item[href="broadcasts.html"]')).toBeVisible();
  await page.locator('#app-sidebar a.nav-item[href="broadcasts.html"]').click();
  await page.waitForURL(/broadcasts\.html$/);
  await expect(page.locator('#app-sidebar a.nav-item.active')).toHaveText(/Broadcasts/);
  await expect(page.locator('#app-sidebar a.nav-item.active')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#app-sidebar a.nav-item.active')).toHaveCount(1);
});

/* ───────────────────────────── cascade ───────────────────────────── */
test('cascade: "All" in a parent forces the children to All, a parent change resets them, children only list what exists under the parent', async ({ page }) => {
  const errors = await openPage(page);

  /* nothing chosen: the children are locked on All */
  await expect(trigText(page, 'states')).toHaveText('All states');
  await expect(page.locator('#f-districts')).toBeDisabled();
  await expect(page.locator('#f-pincodes')).toBeDisabled();
  await expect(trigText(page, 'districts')).toHaveText('All districts');
  await expect(trigText(page, 'pincodes')).toHaveText('All pincodes');

  /* the state list: real spellings merged, with counts, plus "Not provided" */
  await page.locator('#f-states').click();
  const stateOpts = page.locator('#ms-panel-states .ms-opt');
  await expect(stateOpts.first()).toContainText('All states');
  await expect(stateOpts.filter({ hasText: 'Tamil Nadu' })).toHaveCount(1);                    /* "Tamil Nadu" + "Tamilnadu" are one entry */
  await expect(stateOpts.filter({ hasText: 'Tamil Nadu' }).locator('.cnt')).toHaveText('7');
  await expect(stateOpts.filter({ hasText: 'Karnataka' }).locator('.lbl')).toHaveText('Karnataka');   /* "KARNATAKA" + "Karnataka": most frequent spelling */
  await expect(stateOpts.last()).toContainText('Not provided');
  await page.keyboard.press('Escape');

  /* State = Tamil Nadu: only its districts */
  await pick(page, 'states', 'Tamil Nadu');
  await expect(page.locator('#f-districts')).toBeEnabled();
  await expect(page.locator('#f-pincodes')).toBeDisabled();
  expect(await optionTexts(page, 'districts')).toEqual(['All districts', 'Chennai', 'Coimbatore', 'Madurai', 'Not provided']);

  /* District = Chennai: only its pincodes */
  await pick(page, 'districts', 'Chennai');
  await expect(page.locator('#f-pincodes')).toBeEnabled();
  expect(await optionTexts(page, 'pincodes')).toEqual(['All pincodes', '600001', '600002', 'Not provided']);
  await pick(page, 'pincodes', '600001');
  await expect(trigText(page, 'pincodes')).toHaveText('600001');

  /* changing the parent (another state) resets both children to All and locks the pincode */
  await pick(page, 'states', 'Karnataka');
  await expect(trigText(page, 'states')).toHaveText('Tamil Nadu, Karnataka');
  await expect(trigText(page, 'districts')).toHaveText('All districts');
  await expect(trigText(page, 'pincodes')).toHaveText('All pincodes');
  await expect(page.locator('#f-pincodes')).toBeDisabled();
  expect(await optionTexts(page, 'districts')).toEqual(['All districts', 'Bengaluru Urban', 'Chennai', 'Coimbatore', 'Madurai', 'Not provided']);

  /* changing the district resets the pincode */
  await pick(page, 'districts', 'Madurai');
  await pick(page, 'pincodes', '625001');
  await pick(page, 'districts', 'Chennai');
  await expect(trigText(page, 'pincodes')).toHaveText('All pincodes');

  /* choosing "All" in the parent makes every child All and locks it */
  await page.locator('#f-states').click();
  await page.locator('#ms-panel-states .ms-opt', { hasText: 'All states' }).locator('input').check();
  await page.keyboard.press('Escape');
  await expect(trigText(page, 'states')).toHaveText('All states');
  await expect(trigText(page, 'districts')).toHaveText('All districts');
  await expect(trigText(page, 'pincodes')).toHaveText('All pincodes');
  await expect(page.locator('#f-districts')).toBeDisabled();
  await expect(page.locator('#f-pincodes')).toBeDisabled();
  await expect.poll(async () => (await lastPreview(page.request)).filters).toEqual({});

  /* District = All inside a chosen state makes the pincode All and locked */
  await pick(page, 'states', 'Maharashtra');
  await pick(page, 'districts', 'Pune');
  await expect(page.locator('#f-pincodes')).toBeEnabled();
  await page.locator('#f-districts').click();
  await page.locator('#ms-panel-districts .ms-opt', { hasText: 'All districts' }).locator('input').check();
  await page.keyboard.press('Escape');
  await expect(page.locator('#f-pincodes')).toBeDisabled();
  await expect(trigText(page, 'pincodes')).toHaveText('All pincodes');
  expect(errors).toEqual([]);
});

test('cascade: a district name that exists in two states is listed twice (state added to the label), "Not provided" works at every level, and the keyboard drives the dropdown', async ({ page, request }) => {
  await openPage(page);
  await pick(page, 'states', 'Maharashtra', 'Bihar');
  await page.locator('#f-districts').click();
  const aur = page.locator('#ms-panel-districts .ms-opt', { hasText: 'Aurangabad' });
  await expect(aur).toHaveCount(2);                                         /* keys are "state|district": one entry per state */
  const aurMh = page.locator('#ms-panel-districts .ms-opt', { hasText: 'Aurangabad (Maharashtra)' });
  await expect(page.locator('#ms-panel-districts .ms-opt', { hasText: 'Aurangabad (Bihar)' })).toHaveCount(1);
  await expect(aurMh.locator('.cnt')).toHaveText('1');                     /* one organisation in each state */
  await aurMh.locator('input').check();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await lastPreview(request)).filters).toEqual({ states: ['maharashtra', 'bihar'], districts: ['maharashtra|aurangabad'] });
  await page.keyboard.press('Escape');

  /* Not provided */
  await pick(page, 'states', 'Not provided');
  await expect.poll(async () => (await lastPreview(request)).filters).toEqual({ states: ['maharashtra', 'bihar', '__none__'] });
  await page.locator('#f-states').click();
  for (const l of ['Maharashtra', 'Bihar']) await page.locator('#ms-panel-states .ms-opt', { hasText: l }).locator('input').uncheck();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await lastPreview(request)).filters).toEqual({ states: ['__none__'] });
  await expect(recipients(page)).toHaveText('1');                         /* the one organisation without a state */
  await expect(page.locator('#bc-summary')).toContainText('No Location Co');

  /* keyboard: ArrowDown opens, ArrowDown moves, Space ticks, Escape closes and gives the focus back */
  await page.locator('#f-states').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#ms-panel-states')).toBeVisible();
  await expect(page.locator('#f-states')).toHaveAttribute('aria-expanded', 'true');
  const boxes = page.locator('#ms-panel-states .ms-cb');
  await expect(boxes.first()).toBeFocused();                              /* "All states" (the list is short: no search box) */
  await page.keyboard.press('ArrowDown');
  await expect(boxes.nth(1)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(boxes.nth(1)).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.locator('#ms-panel-states')).toBeHidden();
  await expect(page.locator('#f-states')).toBeFocused();
  await expect(page.locator('#f-states')).toHaveAttribute('aria-expanded', 'false');
});

/* ───────────────────────────── filters reach the request ───────────────────────────── */
test('every filter key of the contract reaches the request body exactly; unset keys are omitted; Clear all resets', async ({ page, request }) => {
  const errors = await openPage(page);
  expect((await lastPreview(request))).toEqual({ audience_role: 'admins', filters: {} });

  /* Location */
  await pick(page, 'states', 'Tamil Nadu');
  await pick(page, 'districts', 'Chennai');
  await pick(page, 'pincodes', '600001');
  /* Plan & billing */
  await page.locator('input[name="f-org_status"][value="inactive"]').check();
  await page.locator('input[name="f-plan_states"][value="trial_active"]').check();
  await page.locator('input[name="f-plan_states"][value="paid_expired"]').check();
  await page.locator('input[name="f-plan_ids"][value="2"]').check();
  await page.locator('input[name="f-plan_ids"][value="3"]').check();
  await page.locator('input[name="f-has_paid"][value="yes"]').check();
  await page.locator('#f-ends_within_days').fill('30');
  await page.locator('#f-expired_within_days').fill('15');
  /* Activity */
  await group(page, 'activity');
  await page.locator('#f-registered_within_days').fill('90');
  await page.locator('#f-registered_from').fill('2025-01-01');
  await page.locator('#f-registered_to').fill('2026-12-31');
  await page.locator('#f-active_within_days').fill('14');
  await page.locator('#f-inactive_for_days').fill('60');
  /* Company profile */
  await group(page, 'company');
  await page.locator('#f-staff_min').fill('2');
  await page.locator('#f-staff_max').fill('50');
  await page.locator('#f-branches_min').fill('1');
  await pick(page, 'business_categories', 'Retail');
  await page.locator('input[name="f-has_gst"][value="yes"]').check();
  await page.locator('input[name="f-referral"][value="referred"]').check();
  await page.locator('input[name="f-field_staff"][value="no"]').check();
  /* Device & app */
  await group(page, 'device');
  await page.locator('input[name="f-platforms"][value="android"]').check();
  await page.locator('input[name="f-platforms"][value="ios"]').check();
  await page.locator('#f-only_with_device').check();
  await pick(page, 'app_versions', '2.4.0');
  await pick(page, 'install_sources', 'play_store');
  /* Advanced */
  await group(page, 'advanced');
  await page.locator('#f-include_org_ids').fill('o01, o02\no01');
  await page.locator('#f-exclude_org_ids').fill('o09');
  await page.locator('input[name="bc-role"][value="everyone"]').check();

  const expected = {
    org_status: 'inactive', states: ['tamilnadu'], districts: ['tamilnadu|chennai'], pincodes: ['600001'],
    plan_states: ['trial_active', 'paid_expired'], plan_ids: [2, 3], ends_within_days: 30, expired_within_days: 15, has_paid: 'yes',
    registered_from: '2025-01-01', registered_to: '2026-12-31', registered_within_days: 90, active_within_days: 14, inactive_for_days: 60,
    staff_min: 2, staff_max: 50, branches_min: 1, business_categories: ['retail'], has_gst: 'yes', referral: 'referred', field_staff: 'no',
    platforms: ['android', 'ios'], only_with_device: true, app_versions: ['2.4.0'], install_sources: ['playstore'],
    include_org_ids: ['o01', 'o02'], exclude_org_ids: ['o09'],
  };
  await expect.poll(async () => await lastPreview(request), { timeout: 8000 }).toEqual({ audience_role: 'everyone', filters: expected });
  /* the 27 keys of the contract section 2, all present: org_status ... exclude_org_ids */
  expect(Object.keys(expected).length).toBe(27);

  /* the summary and the group counters describe what is set */
  await expect(page.locator('#bc-fsummary')).toContainText('Inactive clients');
  await expect(page.locator('#bc-fsummary')).toContainText('Tamil Nadu');
  await expect(page.locator('#gc-location')).toHaveText('3');
  await expect(page.locator('#gc-plan')).toHaveText('6');
  await expect(page.locator('#gc-activity')).toHaveText('5');
  await expect(page.locator('#gc-company')).toHaveText('7');
  await expect(page.locator('#gc-device')).toHaveText('4');
  await expect(page.locator('#gc-advanced')).toHaveText('2');

  /* Clear all filters: every control back to its default, keys omitted again */
  await page.locator('#bc-clear-filters').click();
  await expect.poll(async () => (await lastPreview(request)).filters).toEqual({});
  await expect(trigText(page, 'states')).toHaveText('All states');
  await expect(page.locator('#f-ends_within_days')).toHaveValue('');
  await expect(page.locator('input[name="f-org_status"][value="active"]')).toBeChecked();
  await expect(page.locator('input[name="f-plan_states"][value="trial_active"]')).not.toBeChecked();
  await expect(page.locator('#f-only_with_device')).not.toBeChecked();
  await expect(page.locator('#f-include_org_ids')).toHaveValue('');
  await expect(page.locator('#bc-fsummary')).toContainText('No filters');
  await expect(page.locator('#bc-clear-filters')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('the active-filter summary reads like a sentence and the filter values are validated', async ({ page, request }) => {
  await openPage(page);
  await expect(page.locator('#bc-fsummary')).toHaveText('No filters: every active client in the audience above.');
  await pick(page, 'states', 'Tamil Nadu');
  await page.locator('input[name="f-plan_states"][value="trial_active"]').check();
  await group(page, 'activity');
  await page.locator('#f-registered_within_days').fill('30');
  await expect(page.locator('#bc-fsummary')).toHaveText('Tamil Nadu · Trial active · registered in last 30 days');
  await expect.poll(async () => (await lastPreview(request)).filters).toEqual({ states: ['tamilnadu'], plan_states: ['trial_active'], registered_within_days: 30 });

  /* invalid numbers are flagged, never sent, and the audience says why */
  const before = (await previews(request)).length;
  await group(page, 'company');
  await page.locator('#f-staff_min').fill('-5');
  await expect(page.locator('#f-staff_min-err')).toContainText('whole number');
  await expect(page.locator('#bc-summary')).toContainText('Fix the highlighted filter values');
  await page.locator('#f-staff_min').fill('10');
  await page.locator('#f-staff_max').fill('5');
  await expect(page.locator('#f-staff_max-err')).toContainText('not be below the minimum');
  await expect(page.locator('#bc-send')).toBeDisabled();
  expect((await previews(request)).filter((p) => p.filters.staff_min !== undefined).length).toBe(0);
  await page.locator('#f-staff_max').fill('50');
  await expect(page.locator('#f-staff_max-err')).toHaveText('');
  await expect.poll(async () => (await lastPreview(request)).filters.staff_max).toBe(50);
  expect((await previews(request)).length).toBeGreaterThan(before);
});

test('if the dropdown lists cannot be loaded the page says so, keeps the other filters usable and can retry', async ({ page, request }) => {
  await opState(request, { force: { path: '/gen-dashboard/broadcasts/filter-options', status: 500, body: { detail: 'Lists are down' }, times: 1 } });
  await login(page);
  await page.goto('/pages/broadcasts.html');
  await expect(page.locator('#bc-opt-error')).toBeVisible();
  await expect(page.locator('#bc-opt-error')).toContainText('Lists are down');
  await expect(page.locator('#f-states')).toBeDisabled();
  await page.locator('input[name="f-org_status"][value="all"]').check();           /* the rest of the panel still works */
  await expect.poll(async () => (await lastPreview(request)).filters).toEqual({ org_status: 'all' });
  await page.locator('#bc-opt-retry').click();
  await expect(page.locator('#bc-opt-error')).toBeHidden();
  await expect(page.locator('#f-states')).toBeEnabled();
});

/* ───────────────────────────── audience summary ───────────────────────────── */
test('the audience summary is counted live from the filters, with the 0 state and an error state', async ({ page, request }) => {
  await openPage(page);
  await expect(recipients(page)).toHaveText('14');                         /* 14 active organisations, one admin each */
  await expect(page.locator('#pv-orgs')).toHaveText('14');
  await expect(page.locator('#pv-with')).toHaveText('12');
  await expect(page.locator('#pv-without')).toHaveText('2');
  await expect(page.locator('#bc-summary')).toContainText('Android 9 · iOS 4');
  await expect(page.locator('#bc-summary')).toContainText('Admins 14');
  await expect(page.locator('#bc-summary')).toContainText('For example');

  await page.locator('input[name="bc-role"][value="everyone"]').check();
  await expect(recipients(page)).toHaveText('24');                         /* 14 admins + 7 managers + 3 staff of the active organisations */
  await expect(page.locator('#bc-summary')).toContainText('Managers');
  await expect(page.locator('#bc-summary')).toContainText('Staff');

  await pick(page, 'states', 'Karnataka');
  await expect(page.locator('#pv-orgs')).toHaveText('2');
  expect((await lastPreview(request)).audience_role).toBe('everyone');

  /* 0 recipients: a clear message and Send is disabled */
  await page.locator('input[name="f-plan_states"][value="no_plan"]').check();
  await expect(page.locator('#bc-summary')).toContainText('Nobody matches these filters');
  await expect(page.locator('#pv-recipients')).toHaveCount(0);
  await expect(page.locator('#bc-send')).toBeDisabled();
  await fillBasics(page);
  await page.locator('#bc-send').click({ force: true });
  expect((await createCalls(request)).length).toBe(0);
  await page.locator('input[name="f-plan_states"][value="no_plan"]').uncheck();
  await expect(recipients(page)).toHaveText('4');
  await expect(page.locator('#bc-send')).toBeEnabled();

  /* a failing count shows the server's text and can be retried */
  await opState(request, { force: { path: '/gen-dashboard/broadcasts/audience-preview', status: 500, body: { detail: 'Count failed' }, times: 1 } });
  await group(page, 'company');
  await page.locator('input[name="f-has_gst"][value="yes"]').check();
  await expect(page.locator('#bc-summary')).toContainText('Count failed');
  await page.locator('#bc-pv-retry').click();
  await expect(page.locator('#pv-recipients')).toBeVisible();
});

test('typing in the filters is debounced: one count for a burst of changes', async ({ page, request }) => {
  await openPage(page);
  await group(page, 'activity');
  const before = (await previews(request)).length;
  await page.locator('#f-registered_within_days').pressSequentially('45', { delay: 20 });
  await page.locator('#f-active_within_days').pressSequentially('7', { delay: 20 });
  await expect.poll(async () => (await lastPreview(request)).filters).toEqual({ registered_within_days: 45, active_within_days: 7 });
  expect((await previews(request)).length - before).toBe(1);
});

/* ───────────────────────────── compose ───────────────────────────── */
test('compose validation: title, message, link and button text; counters; nothing is sent while invalid', async ({ page, request }) => {
  const errors = await openPage(page);
  await page.locator('#bc-send').click();
  await expect(page.locator('#bc-title-err')).toHaveText('Enter a title.');
  await expect(page.locator('#bc-body-err')).toHaveText('Enter the message.');
  await expect(page.locator('#bc-title')).toBeFocused();
  expect((await createCalls(request)).length).toBe(0);
  await expect(page.locator('#cf-modal')).not.toHaveClass(/open/);

  await page.locator('#bc-title').fill('x'.repeat(95));
  await expect(page.locator('#bc-title-count')).toHaveText('95 / 100');
  await expect(page.locator('#bc-title-count')).toHaveClass(/warn/);
  await page.locator('#bc-title').fill('x'.repeat(130));
  await expect(page.locator('#bc-title')).toHaveValue('x'.repeat(100));     /* maxlength */
  await expect(page.locator('#bc-title-count')).toHaveText('100 / 100');
  await page.locator('#bc-body').fill('y'.repeat(1000));
  await expect(page.locator('#bc-body-count')).toHaveText('1000 / 1000');
  await expect(page.locator('#bc-title-err')).toHaveText('');                // the error clears when the field is edited

  await page.locator('#bc-title').fill('Hello');
  await page.locator('#bc-body').fill('World');
  await page.locator('#bc-link').fill('http://example.com');
  await page.locator('#bc-send').click();
  await expect(page.locator('#bc-link-err')).toContainText('https://');
  await page.locator('#bc-link').fill('');
  await page.locator('#bc-link-label').fill('Join us');
  await page.locator('#bc-send').click();
  await expect(page.locator('#bc-link-err')).toContainText('Add a link for the button');
  await page.locator('#bc-link').fill('not a url');
  await page.locator('#bc-send').click();
  await expect(page.locator('#bc-link-err')).toContainText('https://');
  expect((await createCalls(request)).length).toBe(0);

  await page.locator('#bc-link').fill('https://instagram.com/clockyn');
  await page.locator('#bc-send').click();
  await expect(page.locator('#cf-modal')).toHaveClass(/open/);
  expect(errors).toEqual([]);
});

test('phone preview follows the title, message (180 characters in the push), picture and link; both views', async ({ page }) => {
  await openPage(page);
  await expect(page.locator('#bc-screen .bc-notif-title')).toHaveText('Your title appears here');
  await page.locator('#bc-title').fill('Big offer today');
  await page.locator('#bc-body').fill('z'.repeat(200));
  await expect(page.locator('#bc-screen .bc-notif-title')).toHaveText('Big offer today');
  await expect(page.locator('#bc-screen .bc-notif-body')).toHaveText('z'.repeat(180) + '…');
  await expect(page.locator('#bc-prev-note')).toContainText('first 180 characters');
  await page.locator('#bc-link').fill('https://example.com/offer');
  await page.locator('#bc-link-label').fill('See the offer');
  await page.locator('input[name="bc-prev"][value="app"]').check();
  await expect(page.locator('#bc-screen .bc-app-title')).toHaveText('Big offer today');
  await expect(page.locator('#bc-screen .bc-app-body')).toHaveText('z'.repeat(200));
  await expect(page.locator('#bc-screen .bc-app-link')).toHaveText('See the offer');
  await page.locator('#bc-link').fill('');
  await expect(page.locator('#bc-screen .bc-app-link')).toHaveCount(0);
});

test('picture: upload shows a preview, goes into the request, can be removed; wrong type and too big are refused in the page', async ({ page, request }) => {
  await openPage(page);
  const input = page.locator('#bc-image-input');
  await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.locator('#bc-image-err')).toContainText('Only PNG, JPEG, WebP or GIF');
  await input.setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(5 * 1024 * 1024 + 10) });
  await expect(page.locator('#bc-image-err')).toContainText('larger than 5 MB');
  expect((await calls(request, 'POST', '/image')).length).toBe(0);

  await input.setInputFiles({ name: 'offer.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('#bc-thumb')).toBeVisible();
  await expect(page.locator('#bc-thumb')).toHaveAttribute('src', /__broadcasts\/img\/img1\.png/);
  await expect(page.locator('#bc-image-err')).toHaveText('');
  await expect(page.locator('#bc-filebtn-text')).toHaveText('Replace picture');
  await expect(page.locator('#bc-screen img.pic')).toHaveCount(1);
  const up = await calls(request, 'POST', '/image');
  expect(up.length).toBe(1);
  expect(up[0].body.file).toMatchObject({ name: 'offer.png', type: 'image/png' });

  await page.locator('#bc-image-remove').click();
  await expect(page.locator('#bc-thumb')).toBeHidden();
  await expect(page.locator('#bc-screen img.pic')).toHaveCount(0);
  await expect(page.locator('#bc-image-remove')).toBeHidden();

  await input.setInputFiles({ name: 'offer2.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('#bc-thumb')).toBeVisible();
  await fillBasics(page);
  await page.locator('#bc-send').click();
  await page.locator('#cf-ok').click();
  await expect(page.locator('#pane-sent')).toBeVisible();
  const created = await createCalls(request);
  expect(created.length).toBe(1);
  expect(created[0].body.image_key).toBe('img2');
});

test('a server error on the picture shows the server text', async ({ page, request }) => {
  await openPage(page);
  await opState(request, { force: { path: '/gen-dashboard/broadcasts/image', status: 415, body: { detail: 'Only png, jpeg, webp or gif pictures are allowed' }, times: 1 } });
  await page.locator('#bc-image-input').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('#bc-image-err')).toContainText('Only png, jpeg, webp or gif');
  await expect(page.locator('#bc-thumb')).toBeHidden();
});

/* ───────────────────────────── send now / confirm ───────────────────────────── */
test('send now: a confirm dialog repeats the audience numbers, the request has the exact shape, double clicks send once', async ({ page, request }) => {
  const errors = await openPage(page);
  await fillBasics(page, 'Karnataka offer', 'Special price for you.');
  await page.locator('#bc-link').fill('https://example.com/o');
  await page.locator('#bc-link-label').fill('Open');
  await pick(page, 'states', 'Karnataka');
  await expect(page.locator('#pv-orgs')).toHaveText('2');
  const shown = await recipients(page).textContent();
  await expect(page.locator('#bc-send-text')).toHaveText('Send now');

  await page.locator('#bc-send').click();
  const dlg = page.locator('#cf-modal');
  await expect(dlg).toHaveClass(/open/);
  await expect(page.locator('#cf-title')).toHaveText('Send this broadcast now?');
  await expect(page.locator('#cf-recipients')).toHaveText(shown);
  await expect(dlg).toContainText('Karnataka offer');
  await expect(dlg).toContainText('Admins only');
  await expect(dlg).toContainText('Karnataka');
  await expect(page.locator('#cf-cancel')).toBeFocused();                  /* safe default */
  expect((await createCalls(request)).length).toBe(0);

  /* Cancel and Escape do not send */
  await page.locator('#cf-cancel').click();
  await expect(dlg).not.toHaveClass(/open/);
  await expect(page.locator('#bc-send')).toBeFocused();
  await page.locator('#bc-send').click();
  await expect(dlg).toHaveClass(/open/);
  await page.keyboard.press('Escape');
  await expect(dlg).not.toHaveClass(/open/);
  expect((await createCalls(request)).length).toBe(0);

  await page.locator('#bc-send').click();
  await page.locator('#cf-ok').dblclick();
  await expect(page.locator('#pane-sent')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('Sent to');
  const created = await createCalls(request);
  expect(created.length).toBe(1);
  expect(created[0].body).toEqual({
    title: 'Karnataka offer', body: 'Special price for you.', link_url: 'https://example.com/o', link_label: 'Open',
    audience_role: 'admins', filters: { states: ['karnataka'] }, send_mode: 'now',
  });
  const item = page.locator('.bc-item', { hasText: 'Karnataka offer' });
  await expect(item).toContainText('Sent');
  await expect(item.locator('.bc-nums')).toContainText(shown);
  await expect(item.locator('.bc-aud')).toContainText('Admins only');
  await expect(item.locator('.bc-aud')).toContainText('Karnataka');
  /* the composer is empty again */
  await page.locator('#tab-compose').click();
  await expect(page.locator('#bc-title')).toHaveValue('');
  expect(errors).toEqual([]);
});

test('the server error text is shown in the dialog, which stays open for another try', async ({ page, request }) => {
  await openPage(page);
  await fillBasics(page);
  await opState(request, { force: { path: '/gen-dashboard/broadcasts', status: 400, body: { detail: 'No recipients match these filters' }, times: 1 } });
  await page.locator('#bc-send').click();
  await page.locator('#cf-ok').click();
  await expect(page.locator('#cf-err')).toHaveText('No recipients match these filters');
  await expect(page.locator('#cf-modal')).toHaveClass(/open/);
  await expect(page.locator('#cf-ok')).toBeEnabled();
  await page.locator('#cf-ok').click();
  await expect(page.locator('#pane-sent')).toBeVisible();
  expect((await createCalls(request)).length).toBe(1);                   /* the refused call never reached the mock's own log */
});

test('if the audience cannot be counted at send time, nothing is sent and the reason is shown', async ({ page, request }) => {
  await openPage(page);
  await fillBasics(page);
  await opState(request, { force: { path: '/gen-dashboard/broadcasts/audience-preview', status: 500, body: { detail: 'Database busy' }, times: 1 } });
  await page.locator('#bc-send').click();
  await expect(page.locator('#bc-send-err')).toContainText('Could not check the audience: Database busy');
  await expect(page.locator('#cf-modal')).not.toHaveClass(/open/);
  expect((await createCalls(request)).length).toBe(0);
});

/* ───────────────────────────── schedule (IST -> UTC) ───────────────────────────── */
test('schedule: Indian time is converted to UTC with a Z, the echo and the dialog show IST, past times are refused', async ({ page, request }) => {
  await openPage(page);
  await fillBasics(page, 'Diwali wishes', 'Happy Diwali!');
  await expect(page.locator('#bc-schedule')).toBeHidden();
  await page.locator('input[name="bc-mode"][value="schedule"]').check();
  await expect(page.locator('#bc-schedule')).toBeVisible();
  await expect(page.locator('#bc-send-text')).toHaveText('Schedule');
  await expect(page.locator('#bc-time')).toHaveValue('09:00');             /* sensible default: tomorrow 09:00 IST */

  /* past: refused in the page, nothing sent */
  await page.locator('#bc-date').fill('2020-01-01');
  await page.locator('#bc-time').fill('10:00');
  await page.locator('#bc-send').click();
  await expect(page.locator('#bc-when-err')).toContainText('already passed');
  expect((await createCalls(request)).length).toBe(0);
  await expect(page.locator('#cf-modal')).not.toHaveClass(/open/);

  /* IST 09:30 = UTC 04:00 the same day */
  await page.locator('#bc-date').fill('2031-03-15');
  await page.locator('#bc-time').fill('09:30');
  await expect(page.locator('#bc-when-echo')).toContainText('15 Mar 2031');
  await expect(page.locator('#bc-when-echo')).toContainText('IST');
  await expect(page.locator('#bc-when-echo')).toContainText('04:00 UTC');
  await expect(page.locator('#bc-when-err')).toHaveText('');
  await page.locator('#bc-send').click();
  await expect(page.locator('#cf-title')).toHaveText('Schedule this broadcast?');
  await expect(page.locator('#cf-modal')).toContainText('15 Mar 2031');
  await expect(page.locator('#cf-modal')).toContainText('IST');
  await page.locator('#cf-ok').click();
  await expect(page.locator('#pane-sent')).toBeVisible();
  let created = await createCalls(request);
  expect(created.length).toBe(1);
  expect(created[0].body).toMatchObject({ send_mode: 'schedule', scheduled_at: '2031-03-15T04:00:00Z', title: 'Diwali wishes' });
  const item = page.locator('.bc-item', { hasText: 'Diwali wishes' });
  await expect(item).toContainText('Scheduled');
  await expect(item).toContainText('15 Mar 2031');

  /* across midnight: IST 02:00 on 1 Jan = UTC 20:30 on 31 Dec */
  await page.locator('#tab-compose').click();
  await fillBasics(page, 'New year', 'Happy new year');
  await page.locator('input[name="bc-mode"][value="schedule"]').check();
  await page.locator('#bc-date').fill('2031-01-01');
  await page.locator('#bc-time').fill('02:00');
  await page.locator('#bc-send').click();
  await page.locator('#cf-ok').click();
  await expect(page.locator('#pane-sent')).toBeVisible();
  created = await createCalls(request);
  expect(created[1].body.scheduled_at).toBe('2030-12-31T20:30:00Z');
});

/* ───────────────────────────── list ───────────────────────────── */
test('sent & scheduled: statuses, audience, recipients, read / unread with a read-rate bar, push problems; status filter and search', async ({ page, request }) => {
  const errors = await openPage(page, '#sent');
  await expect(page.locator('#tab-sent')).toHaveAttribute('aria-selected', 'true');
  const items = page.locator('.bc-item');
  await expect(items).toHaveCount(4);
  await expect(page.locator('#sent-count')).toHaveText('4');

  const sent = items.filter({ hasText: 'Happy New Year from Clockyn' });
  await expect(sent.locator('.badge')).toHaveText('Sent');
  await expect(sent.locator('.bc-aud')).toContainText('Admins only');
  await expect(sent.locator('.bc-aud')).toContainText('Tamil Nadu');
  await expect(sent.locator('.bc-nums .n').nth(0)).toHaveText('6');         /* recipients: the 6 active Tamil Nadu admins */
  await expect(sent.locator('.bc-nums .read .n')).toHaveText('2');
  await expect(sent.locator('.bc-nums .n').nth(2)).toHaveText('4');
  await expect(sent.locator('.bc-bar')).toHaveAttribute('aria-valuenow', '33');
  await expect(sent.locator('.bc-bar i')).toHaveCSS('width', /px/);
  await expect(sent).toContainText('33% read');
  await expect(sent).toContainText('1 push failed');
  await expect(sent).toContainText('1 no device');

  await expect(items.filter({ hasText: 'New offers on Prime plans' }).locator('.badge')).toHaveText('Scheduled');
  await expect(items.filter({ hasText: 'New offers on Prime plans' }).locator('.bc-aud')).toContainText('Admins + managers');
  await expect(items.filter({ hasText: 'New offers on Prime plans' }).locator('.bc-aud')).toContainText('Trial active / Trial expired');
  await expect(items.filter({ hasText: 'We are now on Instagram' }).locator('.badge')).toHaveText('Missed');
  await expect(items.filter({ hasText: 'We are now on Instagram' }).locator('.bc-aud')).toContainText('All clients');
  await expect(items.filter({ hasText: 'Cancelled promo' }).locator('.badge')).toHaveText('Cancelled');
  await expect(items.filter({ hasText: 'Cancelled promo' }).locator('.bc-aud')).toContainText('never paid');

  /* actions depend on the status */
  await expect(items.filter({ hasText: 'New offers on Prime plans' }).getByRole('button', { name: 'Cancel schedule' })).toBeVisible();
  await expect(sent.getByRole('button', { name: 'Cancel schedule' })).toHaveCount(0);
  await expect(sent.getByRole('button', { name: 'View recipients' })).toBeVisible();
  await expect(items.filter({ hasText: 'Cancelled promo' }).getByRole('button', { name: 'View recipients' })).toHaveCount(0);

  /* status filter and search go to the server */
  await page.locator('#sent-status').selectOption('missed');
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText('We are now on Instagram');
  expect((await calls(request, 'GET', '')).some((r) => r.query.status === 'missed')).toBe(true);
  await page.locator('#sent-status').selectOption('all');
  await expect(items).toHaveCount(4);
  await page.locator('#sent-search').fill('prime');
  await expect(items).toHaveCount(1);
  await page.locator('#sent-search').fill('zzzz');
  await expect(page.locator('#sent-body')).toContainText('No matching broadcasts');
  await page.locator('#sent-search').fill('');
  await expect(items).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('the list is empty-state friendly and shows the server text when it cannot load', async ({ page, request }) => {
  await ctl(request, { reset: true, noSeed: true });
  await login(page);
  await page.goto('/pages/broadcasts.html#sent');
  await expect(page.locator('#sent-body')).toContainText('No broadcasts yet');
  await opState(request, { force: { path: '/gen-dashboard/broadcasts', status: 500, body: { detail: 'List is broken' }, times: 1 } });
  await page.locator('#sent-refresh').click();
  await expect(page.locator('#sent-body')).toContainText('List is broken');
  await page.locator('#sent-retry').click();
  await expect(page.locator('#sent-body')).toContainText('No broadcasts yet');
});

test('a broadcast that is sending updates by itself until it is sent', async ({ page, request }) => {
  await openPage(page);
  await ctl(request, { hold: true });
  await fillBasics(page, 'Held broadcast', 'Still going out');
  await page.locator('#bc-send').click();
  await page.locator('#cf-ok').click();
  const item = page.locator('.bc-item', { hasText: 'Held broadcast' });
  await expect(item.locator('.badge')).toHaveText('Sending');
  await expect(page.locator('#sent-live')).toBeVisible();
  await expect(item.getByRole('button', { name: 'Edit' })).toBeDisabled();       /* the server answers 409 while sending */
  await ctl(request, { finish: true });
  await expect(item.locator('.badge')).toHaveText('Sent', { timeout: 9000 });
  await expect(page.locator('#sent-live')).toBeHidden();
  await expect(item.getByRole('button', { name: 'Edit' })).toBeEnabled();
});

/* ───────────────────────────── edit ───────────────────────────── */
test('editing a SENT message warns that it is sent again to the same people, locks the audience and sends PUT', async ({ page, request }) => {
  const errors = await openPage(page, '#sent');
  const item = page.locator('.bc-item', { hasText: 'Happy New Year from Clockyn' });
  await expect(item.locator('.bc-nums .read .n')).toHaveText('2');
  await item.getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('#tab-compose')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#bc-title')).toHaveValue('Happy New Year from Clockyn');
  await expect(page.locator('#bc-body')).toHaveValue(/Thank you for trusting Clockyn/);
  const banner = page.locator('#edit-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Saving will send the notification again to the same 6 people and mark it unread');
  /* audience is read-only: the selected state is visible, nothing can be changed */
  await expect(page.locator('#bc-aud-fs')).toHaveAttribute('disabled', '');          /* the whole audience block is one disabled fieldset */
  await expect(page.locator('#f-states')).toBeDisabled();
  await expect(trigText(page, 'states')).toHaveText('Tamil Nadu');
  await expect(page.locator('input[name="bc-role"][value="admins"]')).toBeChecked();
  await expect(page.locator('input[name="bc-role"][value="everyone"]')).toBeDisabled();
  await expect(page.locator('#bc-clear-filters')).toBeDisabled();
  await expect(page.locator('#bc-when-box')).toBeHidden();
  await expect(page.locator('#bc-summary')).toContainText('cannot change');
  await expect(page.locator('#bc-sum-live')).toHaveText('Same people as before');
  await expect(page.locator('#bc-send-text')).toHaveText('Save and send again');
  const pvCount = (await previews(request)).length;

  await page.locator('#bc-title').fill('Happy New Year 2031');
  await page.locator('#bc-send').click();
  await expect(page.locator('#cf-title')).toHaveText('Send this message again?');
  await expect(page.locator('#cf-modal')).toContainText('same 6 people');
  await expect(page.locator('#cf-modal')).toContainText('unread');
  expect((await previews(request)).length).toBe(pvCount);                   /* no audience count for a sent message: same people */
  await page.locator('#cf-ok').click();
  await expect(page.locator('#pane-sent')).toBeVisible();

  const puts = (await bcLog(request)).filter((r) => r.method === 'PUT');
  expect(puts.length).toBe(1);
  expect(puts[0].body).toEqual({ title: 'Happy New Year 2031', body: 'Wishing you a year of on-time shifts and happy teams.\nThank you for trusting Clockyn.', image_key: null, link_url: null, link_label: null, resend: true });
  const after = page.locator('.bc-item', { hasText: 'Happy New Year 2031' });
  await expect(after.locator('.bc-nums .read .n')).toHaveText('0');         /* they are unread again */
  await expect(after.locator('.bc-nums .n').nth(2)).toHaveText('6');
  await expect(after).toContainText('Sent 2 times');
  expect(errors).toEqual([]);
});

test('editing a scheduled message keeps its audience editable, schedule pre-filled in IST, and can send it now', async ({ page, request }) => {
  await openPage(page, '#sent');
  const item = page.locator('.bc-item', { hasText: 'New offers on Prime plans' });
  await item.getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('#edit-banner')).toContainText('It is scheduled');
  await expect(page.locator('#edit-banner')).not.toContainText('send the notification again');
  await expect(page.locator('input[name="bc-role"][value="admins_managers"]')).toBeChecked();
  await expect(page.locator('input[name="f-plan_states"][value="trial_active"]')).toBeChecked();
  await expect(page.locator('input[name="f-plan_states"][value="trial_expired"]')).toBeChecked();
  await expect(page.locator('input[name="f-plan_states"][value="paid_active"]')).not.toBeChecked();
  await expect(page.locator('#bc-aud-fs')).toBeEnabled();
  await expect(page.locator('input[name="bc-mode"][value="schedule"]')).toBeChecked();
  await expect(page.locator('#bc-date')).not.toHaveValue('');
  await expect(page.locator('#bc-time')).not.toHaveValue('');
  await expect(page.locator('#bc-send-text')).toHaveText('Save and schedule');
  await expect.poll(async () => (await lastPreview(request))).toEqual({ audience_role: 'admins_managers', filters: { plan_states: ['trial_active', 'trial_expired'] } });

  await page.locator('input[name="bc-mode"][value="now"]').check();
  await page.locator('#bc-title').fill('Prime offer: starts today');
  await expect(page.locator('#bc-send-text')).toHaveText('Save and send now');
  await page.locator('#bc-send').click();
  await page.locator('#cf-ok').click();
  await expect(page.locator('#pane-sent')).toBeVisible();
  const put = (await bcLog(request)).filter((r) => r.method === 'PUT')[0];
  expect(put.body).toMatchObject({ title: 'Prime offer: starts today', audience_role: 'admins_managers', filters: { plan_states: ['trial_active', 'trial_expired'] }, send_mode: 'now' });
  expect(put.body.scheduled_at).toBeUndefined();
  const after = page.locator('.bc-item', { hasText: 'Prime offer: starts today' });
  await expect(after.locator('.badge')).toHaveText('Sent');
});

test('a missed message can be edited and rescheduled; "Cancel editing" leaves the message alone', async ({ page, request }) => {
  await openPage(page, '#sent');
  const item = page.locator('.bc-item', { hasText: 'We are now on Instagram' });
  await item.getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('#edit-banner')).toContainText('never sent');
  await expect(page.locator('#bc-link')).toHaveValue('https://instagram.com/clockyn');
  await expect(page.locator('#bc-link-label')).toHaveValue('Join us');
  await expect(page.locator('input[name="bc-mode"][value="now"]')).toBeChecked();
  await page.locator('#bc-reset').click();
  await expect(page.locator('#pane-sent')).toBeVisible();
  expect((await bcLog(request)).filter((r) => r.method === 'PUT').length).toBe(0);
  await item.getByRole('button', { name: 'Edit' }).click();
  await page.locator('input[name="bc-mode"][value="schedule"]').check();
  await page.locator('#bc-date').fill('2031-05-01');
  await page.locator('#bc-time').fill('18:15');
  await page.locator('#bc-send').click();
  await page.locator('#cf-ok').click();
  await expect(page.locator('.bc-item', { hasText: 'We are now on Instagram' }).locator('.badge')).toHaveText('Scheduled');
  const put = (await bcLog(request)).filter((r) => r.method === 'PUT')[0];
  expect(put.body).toMatchObject({ send_mode: 'schedule', scheduled_at: '2031-05-01T12:45:00Z', link_url: 'https://instagram.com/clockyn', link_label: 'Join us', audience_role: 'everyone', filters: { org_status: 'all' } });
});

/* ───────────────────────────── cancel / delete ───────────────────────────── */
test('cancel a scheduled broadcast (confirm first)', async ({ page, request }) => {
  await openPage(page, '#sent');
  const item = page.locator('.bc-item', { hasText: 'New offers on Prime plans' });
  await item.getByRole('button', { name: 'Cancel schedule' }).click();
  await expect(page.locator('#cf-title')).toHaveText('Cancel this scheduled broadcast?');
  await page.locator('#cf-cancel').click();                                   /* "Keep it" */
  expect((await bcLog(request)).filter((r) => /\/cancel$/.test(r.path)).length).toBe(0);
  await item.getByRole('button', { name: 'Cancel schedule' }).click();
  await page.locator('#cf-ok').click();
  await expect(page.locator('#cf-modal')).not.toHaveClass(/open/);
  await expect(page.locator('.bc-item', { hasText: 'New offers on Prime plans' }).locator('.badge')).toHaveText('Cancelled');
  expect((await bcLog(request)).filter((r) => r.method === 'POST' && /\/cancel$/.test(r.path)).length).toBe(1);
  await expect(page.locator('.bc-item', { hasText: 'New offers on Prime plans' }).getByRole('button', { name: 'Cancel schedule' })).toHaveCount(0);
});

test('delete: explains that a delivered notification cannot be recalled, then removes it; the server text shows when it fails', async ({ page, request }) => {
  const ids = (await ctl(request, {})).ids;
  await openPage(page, '#sent');
  const item = page.locator('.bc-item', { hasText: 'Happy New Year from Clockyn' });
  await item.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('#cf-title')).toHaveText('Delete this broadcast?');
  await expect(page.locator('#cf-modal')).toContainText('cannot be recalled');
  await expect(page.locator('#cf-modal')).toContainText('disappears from the app inbox');
  await expect(page.locator('#cf-cancel')).toBeFocused();

  await opState(request, { force: { path: '/gen-dashboard/broadcasts/' + ids[0], status: 409, body: { detail: 'Another operator is editing it' }, times: 1 } });
  await page.locator('#cf-ok').click();
  await expect(page.locator('#cf-err')).toHaveText('Another operator is editing it');
  await expect(page.locator('#cf-modal')).toHaveClass(/open/);
  await page.locator('#cf-ok').click();
  await expect(page.locator('#cf-modal')).not.toHaveClass(/open/);
  await expect(page.locator('.bc-item', { hasText: 'Happy New Year from Clockyn' })).toHaveCount(0);
  await expect(page.locator('.bc-item')).toHaveCount(3);
  expect((await bcLog(request)).filter((r) => r.method === 'DELETE').length).toBe(1);   /* the refused one is answered by the forced error before the mock */

  /* a scheduled one: no recall warning, because nothing was sent */
  await page.locator('.bc-item', { hasText: 'Cancelled promo' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('#cf-modal')).not.toContainText('cannot be recalled');
  await page.keyboard.press('Escape');
});

/* ───────────────────────────── recipients ───────────────────────────── */
test('recipients dialog: tabs All / Read / Unread / Failed / No device with counts, search, Escape returns the focus', async ({ page, request }) => {
  await openPage(page, '#sent');
  const item = page.locator('.bc-item', { hasText: 'Happy New Year from Clockyn' });
  const opener = item.getByRole('button', { name: 'View recipients' });
  await opener.click();
  const dlg = page.locator('#rc-modal');
  await expect(dlg).toHaveClass(/open/);
  await expect(page.locator('#rc-title')).toContainText('Happy New Year from Clockyn');
  await expect(page.locator('#rc-search')).toBeFocused();
  await expect(dlg.locator('#rc-tab-all .tab-n')).toHaveText('6');
  await expect(dlg.locator('#rc-tab-read .tab-n')).toHaveText('2');
  await expect(dlg.locator('#rc-tab-unread .tab-n')).toHaveText('4');
  await expect(dlg.locator('#rc-tab-failed .tab-n')).toHaveText('1');
  await expect(dlg.locator('#rc-tab-no_device .tab-n')).toHaveText('1');
  const rows = dlg.locator('#rc-panel tbody tr');
  await expect(rows).toHaveCount(6);
  await expect(rows.first()).toContainText('Anita Sharma');
  await expect(rows.first()).toContainText('Sharma Traders');
  await expect(rows.first()).toContainText('Admin');

  await dlg.locator('#rc-tab-read').click();
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Read');
  await dlg.locator('#rc-tab-unread').click();
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText('Unread');
  await dlg.locator('#rc-tab-failed').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Failed');
  await dlg.locator('#rc-tab-no_device').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('No device');
  const gets = (await bcLog(request)).filter((r) => /\/recipients$/.test(r.path));
  expect(gets.map((g) => g.query.state)).toEqual(['all', 'read', 'unread', 'failed', 'no_device']);

  await dlg.locator('#rc-tab-all').click();
  await page.locator('#rc-search').fill('green');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Gita Green');
  await page.locator('#rc-search').fill('nobody-here');
  await expect(page.locator('#rc-panel')).toContainText('No matching recipients');
  await page.locator('#rc-search').fill('');

  /* arrow keys move between the tabs */
  await page.locator('#rc-tab-all').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#rc-tab-read')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#rc-tab-read')).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dlg).not.toHaveClass(/open/);
  await expect(opener).toBeFocused();
});

test('recipients dialog pages through a long list', async ({ page, request }) => {
  await openPage(page);
  const r = await request.post(BC, { data: { title: 'Everybody', body: 'to all', audience_role: 'everyone', filters: { org_status: 'all' }, send_mode: 'now' } });
  expect(r.ok()).toBeTruthy();
  await page.locator('#tab-sent').click();
  const item = page.locator('.bc-item', { hasText: 'Everybody' });
  await item.getByRole('button', { name: 'View recipients' }).click();
  const rows = page.locator('#rc-panel tbody tr');
  await expect(rows).toHaveCount(20);
  await expect(page.locator('#rc-panel')).toContainText('Showing 1–20 of 25');
  await expect(page.locator('#rc-prev')).toBeDisabled();
  await page.locator('#rc-next').click();
  await expect(rows).toHaveCount(5);
  await expect(page.locator('#rc-panel')).toContainText('Showing 21–25 of 25');
  await expect(page.locator('#rc-next')).toBeDisabled();
  await page.locator('#rc-prev').click();
  await expect(rows).toHaveCount(20);
});

/* ───────────────────────────── safety ───────────────────────────── */
test('XSS: titles, messages, organisation and user names, state names are shown as text everywhere', async ({ page, request }) => {
  await ctl(request, { evil: true });
  const errors = await openPage(page);
  const evilTitle = '<img src=x onerror="window.__xss=1">Title <b>bold</b>';
  const evilBody = '<script>window.__xss=2</script>Body & "quotes" <i>x</i>';
  await page.locator('#bc-title').fill(evilTitle);
  await page.locator('#bc-body').fill(evilBody);
  await page.locator('#bc-link').fill('https://example.com/?a=1&b=<x>');
  await page.locator('#bc-link-label').fill('<u>Open</u>');
  /* the phone preview, both views */
  await expect(page.locator('#bc-screen .bc-notif-title')).toHaveText(evilTitle);
  await page.locator('input[name="bc-prev"][value="app"]').check();
  await expect(page.locator('#bc-screen .bc-app-title')).toHaveText(evilTitle);
  await expect(page.locator('#bc-screen .bc-app-link')).toHaveText('<u>Open</u>');
  await expect(page.locator('#bc-screen img[src="x"], #bc-screen b, #bc-screen u, #bc-screen i, #bc-screen script')).toHaveCount(0);
  /* the state list (a state whose name is HTML) */
  await page.locator('#f-states').click();
  await expect(page.locator('#ms-panel-states .lbl', { hasText: '<b>Tamil Nadu</b>' })).toHaveCount(1);
  await expect(page.locator('#ms-panel-states b')).toHaveCount(0);
  await page.keyboard.press('Escape');
  /* send it to the evil organisation only */
  await group(page, 'advanced');
  await page.locator('#f-include_org_ids').fill('o99');
  await expect(recipients(page)).toHaveText('1');
  await expect(page.locator('#bc-summary')).toContainText('<img src=x onerror="window.__xss=1">Evil & Co "Ltd"');
  await page.locator('#bc-send').click();
  await expect(page.locator('#cf-modal')).toContainText(evilTitle);
  await expect(page.locator('#cf-modal img, #cf-modal b.x, #cf-modal script')).toHaveCount(0);
  await page.locator('#cf-ok').click();
  const item = page.locator('.bc-item', { hasText: 'Title' });
  await expect(item.locator('.bc-title')).toHaveText(evilTitle);
  await expect(item.locator('.bc-snippet')).toHaveText(evilBody);
  await item.getByRole('button', { name: 'View recipients' }).click();
  await expect(page.locator('#rc-panel')).toContainText('<script>window.__xss=2</script>Mallory');
  await expect(page.locator('#rc-panel')).toContainText('<img src=x onerror="window.__xss=1">Evil & Co "Ltd"');
  await page.keyboard.press('Escape');
  /* the edit form puts the text back verbatim */
  await item.getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('#bc-title')).toHaveValue(evilTitle);
  await expect(page.locator('#edit-banner')).toContainText(evilTitle);
  await expect(page.locator('#edit-banner img, #edit-banner b b')).toHaveCount(0);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  expect(await page.locator('img[src="x"]').count()).toBe(0);
  expect(errors).toEqual([]);
});

test('an expired operator session ends like on the other pages (redirect to login with the notice)', async ({ page, request }) => {
  await opState(request, { mode: 'token', enforce: true });
  await login(page);
  await page.goto('/pages/broadcasts.html');
  await expect(page.locator('#f-states')).toBeEnabled();
  await opState(request, { revoke: true });
  await page.locator('input[name="f-org_status"][value="all"]').check();            /* the next count is answered 401 */
  await page.waitForURL(/login\.html$/);
  await expect(page.locator('body')).toContainText('Your session expired');
});

/* ───────────────────────────── keyboard / dialogs ───────────────────────────── */
test('tabs work from the keyboard; dialogs trap the focus and give it back', async ({ page }) => {
  await openPage(page);
  await page.locator('#tab-compose').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#tab-sent')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#pane-sent')).toBeVisible();
  await expect(page.locator('#pane-compose')).toBeHidden();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#tab-compose')).toHaveAttribute('aria-selected', 'true');

  await fillBasics(page);
  await page.locator('#bc-send').click();
  await expect(page.locator('#cf-modal')).toHaveClass(/open/);
  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement.closest('#cf-modal'))).toBe(true);
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => !!document.activeElement.closest('#cf-modal'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#bc-send')).toBeFocused();
});

/* ───────────────────────────── narrow screens ───────────────────────────── */
async function noHScroll(page) {
  return page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
}
test('phone width (390 px): no sideways scroll on Compose with every filter group and a dropdown open, on the list and in the dialogs', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await openPage(page);
  const fits = async (what) => { const m = await noHScroll(page); expect(m.sw, what + ' scrollWidth').toBeLessThanOrEqual(m.iw); expect(m.bw, what + ' body').toBeLessThanOrEqual(m.iw); };
  await expect(page.locator('.hamburger-btn')).toBeVisible();
  await fillBasics(page, 'A fairly long title for a narrow phone screen to wrap nicely', 'Body '.repeat(60));
  await fits('compose');
  for (const g of ['plan', 'activity', 'company', 'device', 'advanced']) await group(page, g);
  await fits('all groups open');
  await page.locator('#f-states').click();
  await fits('states dropdown');
  const box = await page.locator('#ms-panel-states').boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await pick(page, 'states', 'Tamil Nadu');
  await page.locator('#f-districts').click();
  const box2 = await page.locator('#ms-panel-districts').boundingBox();
  expect(box2.x + box2.width).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await page.locator('input[name="bc-mode"][value="schedule"]').check();
  await fits('schedule fields');
  await page.locator('#bc-send').scrollIntoViewIfNeeded();
  await expect(page.locator('#bc-send')).toBeVisible();

  await page.locator('#tab-sent').click();
  await expect(page.locator('.bc-item').first()).toBeVisible();
  await fits('list');
  await page.locator('.bc-item', { hasText: 'Happy New Year from Clockyn' }).getByRole('button', { name: 'View recipients' }).click();
  await expect(page.locator('#rc-panel tbody tr').first()).toBeVisible();
  await fits('recipients dialog');
  const dbox = await page.locator('#rc-modal .modal-box').boundingBox();
  expect(dbox.x + dbox.width).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await page.locator('.bc-item', { hasText: 'Happy New Year from Clockyn' }).getByRole('button', { name: 'Delete' }).click();
  await fits('confirm dialog');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('dark theme: the page renders with the theme variables (no light-only colours)', async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const bg = await page.locator('.bc-card').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).not.toBe('rgb(255, 255, 255)');
});
