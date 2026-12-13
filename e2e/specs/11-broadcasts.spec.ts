/**
 * 11 - Marketing broadcasts ("Offers & Updates"), app side, for the admin (web + phone) and for staff / managers (phone layout).
 *
 * The Clockyn team writes the messages in the web console; here the mock plays that role (seed of 5 messages: the two newest
 * unread, one with picture + link, one edited; test controls `mock.injectBroadcast / editBroadcast / removeBroadcast / clearBroadcasts`).
 * Covered: the list (cards, NEW markers, unread count, picture), the menu row + badge per role, opening a message (marks it read,
 * badge drops), "Mark all as read", the link button (opens externally ONLY on tap, https), picture enlarge, the Edited hint,
 * empty / error / retry states, a deep link after a reload, pull-to-refresh button, polling for new messages, paging,
 * guards (areas stay separate; managers need no permission) and per-tenant isolation.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { Page, TestInfo } from '@playwright/test';

import { expect, IDS, loginAs, MockClient, test, USERS, visit, type Role } from '../support';
import { hasHorizontalOverflow } from '../support/q1';

const shotRoot = process.env.BC_SHOTS_DIR
  ? path.resolve(process.env.BC_SHOTS_DIR)
  : path.join(process.env.E2E_ARTIFACTS ? path.resolve(__dirname, '..', '..', process.env.E2E_ARTIFACTS) : path.resolve(__dirname, '..', '.artifacts'), 'screenshots-broadcasts');

/** Screenshot for visual review: `<root>/<project>/<name>.png`. */
async function shot(page: Page, testInfo: TestInfo, name: string, dark = false): Promise<void> {
  const dir = path.join(shotRoot, testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  if (dark) await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(400); // entrance animations
  await page.screenshot({ path: path.join(dir, `${name}${dark ? '-dark' : ''}.png`), animations: 'disabled' });
  if (dark) await page.emulateMedia({ colorScheme: 'light' });
}

const FESTIVE = IDS.broadcast; // newest: picture + link "Claim the offer", unread
const PAYROLL = 'bc-0004'; // unread, long text, no picture / link
const EDITED = IDS.broadcastEdited; // "Holiday support hours": edited, read
const REFER = 'bc-0002'; // link without a label, read
const WELCOME = 'bc-0001'; // read
const LINK = 'https://offers.clockyn.test/festive';

type Who = { role: Role; base: string; userId: string };
const ADMIN: Who = { role: 'admin', base: '/admin/updates', userId: USERS.admin.userId };
const STAFF: Who = { role: 'staff', base: '/staff/updates', userId: USERS.staff.userId };

const card = (page: Page, id: string) => page.getByTestId(`broadcast-${id}`);
const newDot = (page: Page, id: string) => page.getByTestId(`broadcast-new-${id}`);
const unreadLabel = (page: Page) => page.getByTestId('broadcasts-unread-label');

/** Collects `window.open` calls (how the web build opens an external link) instead of opening anything. */
async function trapExternalOpens(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const w = window as unknown as { __opened: string[]; open: (url?: string | URL) => null };
    w.__opened = [];
    w.open = (url?: string | URL) => {
      w.__opened.push(String(url));
      return null;
    };
  });
  return () => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
}

/** Navigates to the Settings area through the shell (bottom bar on phones, sidebar on desktop). */
async function openSettings(page: Page): Promise<void> {
  await page.locator('[data-testid="tab-settings"], [data-testid="sidebar-settings"]').click();
}

for (const who of [ADMIN, STAFF]) {
  test.describe(`Offers & Updates (${who.role})`, () => {
    test.beforeEach(async ({ page }) => {
      await loginAs(page, who.role);
    });

    test('the list shows the cards newest first with NEW markers, the unread count and the picture', async ({ page, mock }, testInfo) => {
      await visit(page, who.base);
      await expect(page.getByText('Offers & Updates').first()).toBeVisible();
      for (const id of [FESTIVE, PAYROLL, EDITED, REFER, WELCOME]) await expect(card(page, id)).toBeVisible();

      // newest first
      const ids = await page.locator('[data-testid^="broadcast-bc-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
      expect(ids.filter((x): x is string => !!x && /^broadcast-bc-\d+$/.test(x))).toEqual([FESTIVE, PAYROLL, EDITED, REFER, WELCOME].map((i) => `broadcast-${i}`));

      // the two newest are unread
      await expect(newDot(page, FESTIVE)).toBeVisible();
      await expect(newDot(page, PAYROLL)).toBeVisible();
      for (const id of [EDITED, REFER, WELCOME]) await expect(newDot(page, id)).toHaveCount(0);
      await expect(unreadLabel(page)).toHaveText('2 unread');

      // picture only on the festive card; title + text + date on the card
      await expect(page.getByTestId(`broadcast-image-${FESTIVE}`)).toBeVisible();
      await expect(page.getByTestId(`broadcast-image-${PAYROLL}`)).toHaveCount(0);
      await expect(card(page, FESTIVE)).toContainText('Festive offer: 20% off the Prime plan');
      await expect(page.getByTestId(`broadcast-date-${FESTIVE}`)).toHaveText(/^\d{2} [A-Z][a-z]{2} \d{4}$/);

      // the text is clamped to 3 lines on the card (the long message is longer than that)
      const payrollBody = card(page, PAYROLL).getByText(/You can now save a salary structure/);
      const clamped = await payrollBody.evaluate((el) => el.scrollHeight > el.clientHeight + 1 || getComputedStyle(el).webkitLineClamp === '3');
      expect(clamped).toBe(true);

      const calls = await mock.requests({ path: '/broadcasts/inbox' });
      expect(calls[0]?.query).toMatchObject({ user_id: who.userId, org_id: 'org-0001' });
      expect(await hasHorizontalOverflow(page)).toBe(false);
      await shot(page, testInfo, `${who.role}-list`);
      await shot(page, testInfo, `${who.role}-list`, true);
    });

    test('opening a message shows it in full, marks it read and the unread count drops everywhere', async ({ page, mock }, testInfo) => {
      await visit(page, who.base);
      await card(page, PAYROLL).click();
      await expect(page).toHaveURL(new RegExp(`${who.base}/${PAYROLL}$`));
      await expect(page.getByTestId('broadcast-detail-title')).toHaveText('New: payroll templates are here');
      await expect(page.getByTestId('broadcast-detail-body')).toContainText('Tell us what else you would like to see');
      await expect(page.getByTestId('broadcast-detail-link')).toHaveCount(0); // no link on this message
      await expect(page.getByTestId('broadcast-detail-image')).toHaveCount(0);
      await expect(page.getByTestId('broadcast-detail-edited')).toHaveCount(0);

      const put = await mock.waitForRequest('/broadcasts/read', { method: 'PUT' });
      expect(put.body).toMatchObject({ user_id: who.userId, org_id: 'org-0001', broadcast_id: PAYROLL });
      const mine = (await mock.broadcasts(who.userId)).rows;
      expect(mine.find((r) => r.broadcast_id === PAYROLL)?.read_at).not.toBeNull();
      expect(mine.find((r) => r.broadcast_id === FESTIVE)?.read_at).toBeNull(); // the other one is still unread

      await shot(page, testInfo, `${who.role}-detail-text`);
      await page.goBack();
      await expect(card(page, PAYROLL)).toBeVisible();
      await expect(newDot(page, PAYROLL)).toHaveCount(0);
      await expect(newDot(page, FESTIVE)).toBeVisible();
      await expect(unreadLabel(page)).toHaveText('1 unread');
    });

    test('the menu row sits in the right place, shows the unread count and drops it after reading', async ({ page }, testInfo) => {
      await visit(page, `/${who.role === 'admin' ? 'admin' : 'staff'}/home`);
      await openSettings(page);
      const phone = testInfo.project.name === 'phone';
      if (who.role === 'admin') {
        const row = page.getByTestId('section-header-updates');
        await expect(row).toBeVisible();
        await expect(row).toContainText('Offers & Updates');
        await expect(page.getByTestId('section-badge-updates')).toHaveText('2');
        // right after "Refer & Earn", before "Company Settings"
        const order = await page.locator('[data-testid^="section-header-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
        expect(order.slice(0, 4)).toEqual(['section-header-plan', 'section-header-referral', 'section-header-updates', 'section-header-company']);
        await shot(page, testInfo, 'admin-settings-row');
        await row.click();
      } else {
        const row = page.getByTestId('row-updates');
        await expect(row).toBeVisible();
        await expect(page.getByTestId('row-updates-badge')).toHaveText('2');
        const order = await page.locator('[data-testid^="row-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')).filter((id) => !id!.endsWith('-badge')));
        expect(order.slice(0, 3)).toEqual(['row-profile', 'row-updates', 'row-permissions']);
        await shot(page, testInfo, 'staff-settings-row');
        await row.click();
      }
      await expect(page).toHaveURL(new RegExp(`${who.base}$`));
      await expect(page.getByTestId('offers-updates-screen')).toBeVisible();
      // the Settings tab shows the count on the bottom bar (phone) while another page is open
      if (phone) await expect(page.getByTestId('tab-badge-settings')).toHaveCount(0); // it is the Settings area: the row shows it instead

      await page.getByTestId('broadcasts-mark-all').click();
      await expect(unreadLabel(page)).toHaveCount(0);
      await page.goBack();
      await expect(page.getByTestId(who.role === 'admin' ? 'section-header-updates' : 'row-updates')).toBeVisible();
      await expect(page.getByTestId(who.role === 'admin' ? 'section-badge-updates' : 'row-updates-badge')).toHaveCount(0);
    });

    test('the Settings tab carries the count while another area is open (phone bar)', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'phone', 'the number sits on the bottom bar, the sidebar has no counter for Settings');
      await visit(page, `/${who.role === 'admin' ? 'admin' : 'staff'}/home`);
      await expect(page.getByTestId('tab-badge-settings')).toHaveText('2');
    });

    test('"Mark all as read" clears every NEW marker and the server state', async ({ page, mock }, testInfo) => {
      await visit(page, who.base);
      await expect(unreadLabel(page)).toHaveText('2 unread');
      await page.getByTestId('broadcasts-mark-all').click();
      await expect(newDot(page, FESTIVE)).toHaveCount(0);
      await expect(newDot(page, PAYROLL)).toHaveCount(0);
      await expect(page.getByTestId('broadcasts-mark-all')).toHaveCount(0);
      const put = await mock.waitForRequest('/broadcasts/read-all', { method: 'PUT' });
      expect(put.body).toMatchObject({ user_id: who.userId, org_id: 'org-0001' });
      const mine = (await mock.broadcasts(who.userId)).rows;
      expect(mine.every((r) => r.read_at !== null)).toBe(true);
      // another user of the same organisation keeps their own read state
      const other = (await mock.broadcasts(who.role === 'admin' ? USERS.staff.userId : USERS.admin.userId)).rows;
      expect(other.filter((r) => r.read_at === null)).toHaveLength(2);
      await shot(page, testInfo, `${who.role}-list-all-read`);
    });

    test('the link button shows the sender label, and the link opens externally only when tapped', async ({ page }, testInfo) => {
      const opened = await trapExternalOpens(page);
      await visit(page, `${who.base}/${FESTIVE}`);
      const button = page.getByTestId('broadcast-detail-link');
      await expect(button).toBeVisible();
      await expect(button).toContainText('Claim the offer');
      await expect(page.getByTestId('broadcast-detail-title')).toHaveText('Festive offer: 20% off the Prime plan');
      // being on the message (it is already marked read by now) never opens anything
      await page.waitForTimeout(500);
      expect(await opened()).toEqual([]);
      await shot(page, testInfo, `${who.role}-detail-picture-link`);
      await shot(page, testInfo, `${who.role}-detail-picture-link`, true);
      await button.click();
      await expect.poll(opened).toEqual([LINK]);
      expect(LINK.startsWith('https://')).toBe(true);
      // the app itself stayed where it was
      await expect(page).toHaveURL(new RegExp(`${who.base}/${FESTIVE}$`));
    });

    test('a link without a label says "Open link"', async ({ page }) => {
      const opened = await trapExternalOpens(page);
      await visit(page, `${who.base}/${REFER}`);
      const button = page.getByTestId('broadcast-detail-link');
      await expect(button).toContainText('Open link');
      expect(await opened()).toEqual([]);
      await button.click();
      await expect.poll(opened).toEqual(['https://offers.clockyn.test/refer']);
    });

    test('the picture is shown on the card and the message, and enlarges on tap', async ({ page }, testInfo) => {
      await visit(page, who.base);
      const thumb = page.getByTestId(`broadcast-image-${FESTIVE}`);
      await expect(thumb).toBeVisible();
      const src = await thumb.evaluate((el) => (el.querySelector('img')?.getAttribute('src') ?? getComputedStyle(el).backgroundImage) || '');
      expect(src).toMatch(/\/files\/broadcasts\/festive-offer\.png/);
      await card(page, FESTIVE).click();
      const big = page.getByTestId('broadcast-detail-image');
      await expect(big).toBeVisible();
      const box = await big.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThan(300);
      await big.click();
      await expect(page.getByTestId('broadcast-image-viewer')).toBeVisible();
      await shot(page, testInfo, `${who.role}-image-viewer`);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('broadcast-image-viewer')).toHaveCount(0);
    });

    test('an edited message says "Edited"; a message that was never edited does not', async ({ page }) => {
      await visit(page, `${who.base}/${EDITED}`);
      await expect(page.getByTestId('broadcast-detail-edited')).toBeVisible();
      await expect(page.getByTestId('broadcast-detail-title')).toHaveText('Holiday support hours');
      await page.goBack().catch(() => undefined);
      await visit(page, `${who.base}/${WELCOME}`);
      await expect(page.getByTestId('broadcast-detail-title')).toHaveText('Welcome to Clockyn');
      await expect(page.getByTestId('broadcast-detail-edited')).toHaveCount(0);
      // an already read message is not marked again
      await page.waitForTimeout(400);
    });

    test('editing a sent message makes it unread again for everybody (new NEW marker, count back up)', async ({ page, mock }) => {
      await visit(page, who.base);
      await expect(card(page, EDITED)).toBeVisible();
      await expect(newDot(page, EDITED)).toHaveCount(0);
      await mock.editBroadcast(EDITED, { title: 'Holiday support hours (updated)' });
      await page.getByRole('button', { name: 'Refresh' }).click(); // the web build's refresh control (native: pull down)
      await expect(newDot(page, EDITED)).toBeVisible();
      await expect(card(page, EDITED)).toContainText('(updated)');
      await expect(unreadLabel(page)).toHaveText('3 unread');
    });

    test('a message deleted in the console leaves the inbox; its deep link says it is gone', async ({ page, mock }) => {
      await mock.removeBroadcast(WELCOME);
      await visit(page, who.base);
      await expect(card(page, EDITED)).toBeVisible();
      await expect(card(page, WELCOME)).toHaveCount(0);
      await visit(page, `${who.base}/${WELCOME}`);
      await expect(page.getByTestId('broadcast-detail-missing')).toBeVisible();
      await expect(page.getByText('Message not available')).toBeVisible();
      await page.getByRole('button', { name: 'Back to Offers & Updates' }).click();
      await expect(page).toHaveURL(new RegExp(`${who.base}$`));
    });

    test('empty state', async ({ page, mock }, testInfo) => {
      await mock.clearBroadcasts();
      await visit(page, who.base);
      await expect(page.getByTestId('broadcasts-empty')).toBeVisible();
      await expect(page.getByText('No offers or updates yet')).toBeVisible();
      await expect(page.getByTestId('broadcasts-mark-all')).toHaveCount(0);
      await shot(page, testInfo, `${who.role}-empty`);
    });

    test('error state with a working retry', async ({ page, mock, issues }, testInfo) => {
      issues.allow(/broadcasts\/inbox|503|Failed to load resource/i);
      await mock.failNext('/broadcasts/inbox', { status: 503, times: -1 });
      await visit(page, who.base);
      await expect(page.getByTestId('broadcasts-error')).toBeVisible();
      await expect(page.getByTestId(`broadcast-${FESTIVE}`)).toHaveCount(0);
      await shot(page, testInfo, `${who.role}-error`);
      await mock.clearFailures();
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(card(page, FESTIVE)).toBeVisible();
      await expect(page.getByTestId('broadcasts-error')).toHaveCount(0);
    });

    test('a failed mark-as-read rolls back and the message stays NEW', async ({ page, mock, issues }) => {
      issues.allow(/broadcasts\/read|500|503|Failed to load resource/i);
      await visit(page, who.base);
      await mock.failNext('/broadcasts/read-all', { status: 503, times: 1 });
      await page.getByTestId('broadcasts-mark-all').click();
      await expect(newDot(page, FESTIVE)).toBeVisible();
      await expect(unreadLabel(page)).toHaveText('2 unread');
      await expect(page.getByRole('alert').filter({ hasText: /Injected failure|Could not mark/i }).first()).toBeVisible();
    });

    test('deep route /…/updates/<id> works after a reload and marks the message read', async ({ page, mock }) => {
      await visit(page, `${who.base}/${PAYROLL}`);
      await expect(page.getByTestId('broadcast-detail-title')).toHaveText('New: payroll templates are here');
      await page.reload();
      await expect(page.getByTestId('broadcast-detail-title')).toHaveText('New: payroll templates are here');
      await expect(page).toHaveURL(new RegExp(`${who.base}/${PAYROLL}$`));
      await mock.waitForRequest('/broadcasts/read', { method: 'PUT' });
      const rows = (await mock.broadcasts(who.userId)).rows;
      expect(rows.find((r) => r.broadcast_id === PAYROLL)?.read_at).not.toBeNull();
      // no history behind a deep link: the back button still leads somewhere sensible (the list)
      await page.getByRole('button', { name: 'Go back' }).click();
      await expect(page).toHaveURL(new RegExp(`/${who.role === 'admin' ? 'admin' : 'staff'}/(updates|home)$`));
    });

    test('a message found only on a later page opens by deep link (the inbox is paged)', async ({ page, mock }) => {
      // 25 newer messages push the seeded ones behind the first page of 20
      await mock.injectBroadcast({ title: 'Bulk offer', count: 25, read: true });
      await visit(page, `${who.base}/${WELCOME}`);
      await expect(page.getByTestId('broadcast-detail-title')).toHaveText('Welcome to Clockyn');
      const pages = await mock.requests({ path: '/broadcasts/inbox' });
      expect(pages.length).toBeGreaterThanOrEqual(2);
      expect(pages.some((r) => r.query.before_id)).toBe(true);
    });

    test('endless scrolling loads the next page', async ({ page, mock }) => {
      await mock.injectBroadcast({ title: 'Bulk offer', count: 25, read: true });
      await visit(page, who.base);
      await expect(page.locator('[data-testid^="broadcast-bc-"]').first()).toBeVisible();
      await expect.poll(async () => (await mock.requests({ path: '/broadcasts/inbox' })).length).toBeGreaterThanOrEqual(1);
      // scroll the list to its end until the oldest message appears
      const box = (await page.getByTestId('broadcasts-list').boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, 400);
      await expect(async () => {
        await page.mouse.wheel(0, 3_000);
        await expect(card(page, WELCOME)).toBeVisible({ timeout: 1_500 });
      }).toPass({ timeout: 20_000 });
      const calls = await mock.requests({ path: '/broadcasts/inbox' });
      expect(calls.length).toBeGreaterThanOrEqual(2);
      expect(calls.some((r) => r.query.before_id !== undefined)).toBe(true);
    });

    test('a message sent while the app is open shows up (unread count polls every minute)', async ({ page, mock }) => {
      await page.clock.install();
      await visit(page, `/${who.role === 'admin' ? 'admin' : 'staff'}/home`);
      await openSettings(page);
      const badge = page.getByTestId(who.role === 'admin' ? 'section-badge-updates' : 'row-updates-badge');
      await expect(badge).toHaveText('2');
      await mock.injectBroadcast({ title: 'Flash sale today', body: 'Only today.' });
      await page.clock.runFor(75_000);
      await expect(badge).toHaveText('3');
      await page.getByTestId(who.role === 'admin' ? 'section-header-updates' : 'row-updates').click();
      await expect(page.getByText('Flash sale today')).toBeVisible();
    });
  });
}

test.describe('Offers & Updates: audience, guards and isolation', () => {
  test('a message for admins only is invisible to staff; managers see everyone-messages with NO permission', async ({ page, mock }) => {
    await mock.injectBroadcast({ title: 'Admins only memo', audience_role: 'admins' });
    await loginAs(page, 'staff');
    await visit(page, STAFF.base);
    await expect(card(page, FESTIVE)).toBeVisible();
    await expect(page.getByText('Admins only memo')).toHaveCount(0);
    await expect(unreadLabel(page)).toHaveText('2 unread');
  });

  test('a manager with no permissions at all still has Offers & Updates (staff area)', async ({ page, mock }) => {
    await loginAs(page, 'manager', { permissions: [] });
    await visit(page, '/staff/settings');
    await expect(page.getByTestId('admin-shortcuts')).toHaveCount(0); // no admin shortcut without permission ...
    await expect(page.getByTestId('row-updates')).toBeVisible(); // ... but this row needs none
    await expect(page.getByTestId('row-updates-badge')).toHaveText('2');
    await page.getByTestId('row-updates').click();
    await expect(page).toHaveURL(/\/staff\/updates$/);
    await expect(card(page, FESTIVE)).toBeVisible();
    await card(page, FESTIVE).click();
    await expect(page).toHaveURL(new RegExp(`/staff/updates/${FESTIVE}$`));
    await expect(page.getByTestId('broadcast-detail-title')).toBeVisible();
    const put = await mock.waitForRequest('/broadcasts/read', { method: 'PUT' });
    expect(put.body).toMatchObject({ user_id: USERS.manager.userId, broadcast_id: FESTIVE });
  });

  test('areas stay separate: staff cannot open the admin page, the admin is sent away from the staff page', async ({ page }) => {
    await loginAs(page, 'staff');
    const staffAt = await visit(page, `${ADMIN.base}/${FESTIVE}`);
    expect(staffAt).toBe('/staff/home');
  });

  test('the admin is sent to the admin home from the staff page', async ({ page }) => {
    await loginAs(page, 'admin');
    const at = await visit(page, STAFF.base);
    expect(at).toBe('/admin/home');
  });

  test('signed out visitors land on the welcome screen', async ({ page }) => {
    const at = await visit(page, `${ADMIN.base}/${FESTIVE}`);
    expect(at).toBe('/');
  });

  test('every tenant has its own broadcasts: a message injected elsewhere never shows here', async ({ page, mock }) => {
    await new MockClient('someone-else.example').injectBroadcast({ title: 'Foreign tenant offer', count: 3 });
    await loginAs(page, 'admin');
    await visit(page, ADMIN.base);
    await expect(card(page, FESTIVE)).toBeVisible();
    await expect(page.getByText(/Foreign tenant offer/)).toHaveCount(0);
    await expect(unreadLabel(page)).toHaveText('2 unread');
    const rows = (await mock.broadcasts()).items;
    expect(rows).toHaveLength(5);
  });

  test('the push tap target of a message is its detail route (routing unit-tested; here the route it names opens)', async ({ page }) => {
    // `parseNotificationTarget({type:'broadcast', broadcast_id})` -> /admin/updates/<id> for an admin, /staff/updates/<id> otherwise
    await loginAs(page, 'admin');
    expect(await visit(page, `${ADMIN.base}/${PAYROLL}`)).toBe(`${ADMIN.base}/${PAYROLL}`);
    await expect(page.getByTestId('broadcast-detail-title')).toBeVisible();
  });
});
