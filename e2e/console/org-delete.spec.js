'use strict';
/* Console > Organizations: Delete asks "Soft delete or Hard delete", the Deleted tab lists soft-deleted organizations, Restore brings one back.
 * Runs against e2e/console/server.js (ClockynConsole + operator mock). Data comes from e2e/console/org-delete-mock.js, switched on per test. */
const { test, expect } = require('@playwright/test');

const API = 'http://127.0.0.1:' + (process.env.CONSOLE_API_PORT || 8891);

async function post(request, url, data) {
  const r = await request.post(API + url, { data });
  expect(r.ok()).toBeTruthy();
}
const state = (request, body) => post(request, '/gen-dashboard/__orgdel/state', body);
async function calls(request) {
  const r = await request.get(API + '/gen-dashboard/__orgdel/calls');
  expect(r.ok()).toBeTruthy();
  return r.json();
}

test.beforeEach(async ({ page, request }) => {
  await post(request, '/__op/state', { reset: true });
  await state(request, { on: true });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: '' }));
});
test.afterEach(async ({ request }) => {
  await state(request, { reset: true });                 // leave nothing switched on for the other specs
});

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
async function openOrgs(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await page.goto('/pages/organizations.html');
  await expect(page.locator('#orgs-tbody')).toContainText('Acme Traders');
  return errors;
}
const rowOf = (page, name) => page.locator('#orgs-tbody tr', { hasText: name });

test('Delete offers Soft delete (the default) and Hard delete, and a soft delete moves the organization to the Deleted tab', async ({ page, request }) => {
  const errors = await openOrgs(page);
  await expect(page.locator('#tab-deleted-n')).toHaveText('1');
  await rowOf(page, 'Acme Traders').getByRole('button', { name: 'Delete organization' }).click();
  const modal = page.locator('#delete-org-modal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('input[value="soft"]')).toBeChecked();
  await expect(page.locator('#btn-confirm-delete')).toHaveText('Soft delete');
  await expect(page.locator('#btn-confirm-delete')).toBeDisabled();
  await modal.locator('input[value="hard"]').check();
  await expect(page.locator('#btn-confirm-delete')).toHaveText('Hard delete');
  await modal.locator('input[value="soft"]').check();
  await page.locator('#del-confirm-input').fill('Acme Traders');
  await page.locator('#btn-confirm-delete').click();
  await expect(modal).toBeHidden();
  await expect(page.locator('#orgs-tbody')).not.toContainText('Acme Traders');
  await expect(page.locator('#tab-deleted-n')).toHaveText('2');
  const made = (await calls(request)).filter((c) => c.method === 'DELETE');
  expect(made).toHaveLength(1);
  expect(made[0].body.mode).toBe('soft');
  await page.locator('#tab-deleted').click();
  await expect(page.locator('#deleted-tbody')).toContainText('Acme Traders');
  expect(errors).toEqual([]);
});

test('the Deleted tab shows the organization details, who deleted it and when', async ({ page }) => {
  await openOrgs(page);
  await page.locator('#tab-deleted').click();
  await expect(page.locator('#pane-deleted')).toBeVisible();
  await expect(page.locator('#pane-active')).toBeHidden();
  const row = page.locator('#deleted-tbody tr', { hasText: 'Old Madurai Co' });
  await expect(row).toContainText('Madurai');
  await expect(row).toContainText('₹11,800');
  await expect(row).toContainText('2 payments');
  await expect(row).toContainText('30 Dec 2026');
  await expect(row).toContainText('by 9000000009');
  await expect(row.getByRole('button', { name: 'Restore organization' })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Delete organization permanently' })).toBeVisible();
});

test('Restore brings an organization back to the main list', async ({ page, request }) => {
  await openOrgs(page);
  await page.locator('#tab-deleted').click();
  await page.locator('#deleted-tbody tr', { hasText: 'Old Madurai Co' }).getByRole('button', { name: 'Restore organization' }).click();
  await expect(page.locator('#status-modal')).toBeVisible();
  await expect(page.locator('#status-title')).toHaveText('Restore organization');
  await page.locator('#btn-confirm-status').click();
  await expect(page.locator('#status-modal')).toBeHidden();
  await expect(page.locator('#tab-deleted-n')).toHaveText('0');
  await page.locator('#tab-active').click();
  await expect(page.locator('#orgs-tbody')).toContainText('Old Madurai Co');
  expect((await calls(request)).some((c) => c.method === 'POST' && /\/organizations\/d1\/restore$/.test(c.path))).toBe(true);
});

test('Delete permanently from the Deleted tab sends a hard delete and hides the soft/hard choice', async ({ page, request }) => {
  await openOrgs(page);
  await page.locator('#tab-deleted').click();
  await page.locator('#deleted-tbody tr', { hasText: 'Old Madurai Co' }).getByRole('button', { name: 'Delete organization permanently' }).click();
  const modal = page.locator('#delete-org-modal');
  await expect(modal).toBeVisible();
  await expect(page.locator('#del-options')).toBeHidden();
  await expect(page.locator('#btn-confirm-delete')).toHaveText('Delete permanently');
  await page.locator('#del-confirm-input').fill('Old Madurai Co');
  await page.locator('#btn-confirm-delete').click();
  await expect(modal).toBeHidden();
  await expect(page.locator('#tab-deleted-n')).toHaveText('0');
  const made = (await calls(request)).filter((c) => c.method === 'DELETE');
  expect(made).toHaveLength(1);
  expect(made[0].body.mode).toBe('hard');
});

test('the delete dialog does not close on an outside click and needs the exact name', async ({ page }) => {
  await openOrgs(page);
  await rowOf(page, 'Beta Works').getByRole('button', { name: 'Delete organization' }).click();
  const modal = page.locator('#delete-org-modal');
  await expect(modal).toBeVisible();
  await page.mouse.click(5, 5);                           // on the dimmed overlay, outside the box
  await expect(modal).toBeVisible();
  await page.locator('#del-confirm-input').fill('beta works');
  await expect(page.locator('#btn-confirm-delete')).toBeDisabled();
  await page.locator('#del-confirm-input').fill('Beta Works');
  await expect(page.locator('#btn-confirm-delete')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
});
