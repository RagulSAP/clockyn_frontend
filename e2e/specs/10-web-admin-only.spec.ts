/**
 * Only an admin may use the WEB app; employees (managers and staff) use the Android / iOS apps.
 * Needs the PRODUCTION behaviour, so it runs only against a build made with the browser-test override off:
 *   E2E_ALLOW_WEB_EMPLOYEE=false npm run e2e:build      then      E2E_WEB_ADMIN_ONLY=1 npx playwright test e2e/specs/10-web-admin-only.spec.ts
 * (The normal e2e build turns the override on so the other specs can sign in as staff, and this file skips itself there.)
 */
import { expect, loginAs, readSession, test, visit, waitForAppReady } from '../support';

test.skip(!process.env.E2E_WEB_ADMIN_ONLY, 'needs a build made with E2E_ALLOW_WEB_EMPLOYEE=false');

const NOTICE = /works only in the Clockyn mobile app on Android and iOS/;

for (const role of ['staff', 'manager'] as const) {
  test(`${role}: a session found in the browser is signed out, the landing page says why`, async ({ page }) => {
    await loginAs(page, role);
    await visit(page, role === 'staff' ? '/staff/home' : '/admin/home').catch(() => undefined);
    await waitForAppReady(page, { idle: false });
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('signout-notice')).toContainText(NOTICE);
    expect(await readSession(page)).toBeNull();
  });

  test(`${role}: typing a staff address in the browser does not open the staff area`, async ({ page }) => {
    await loginAs(page, role);
    await visit(page, '/staff/home').catch(() => undefined);
    await waitForAppReady(page, { idle: false });
    await expect(page).not.toHaveURL(/\/staff\//);
    expect(await readSession(page)).toBeNull();
  });
}

test('an admin session is untouched on the web', async ({ page }) => {
  await loginAs(page, 'admin');
  await visit(page, '/admin/home');
  await expect(page).toHaveURL(/\/admin\/home$/);
  await expect(page.getByTestId('signout-notice')).toHaveCount(0);
  expect((await readSession(page))?.roleId).toBe(1);
});

test('the landing page offers only Admin Login, and Employee Access explains it is mobile only', async ({ page }) => {
  await visit(page, '/');
  await expect(page.getByTestId('portal-staff')).toHaveCount(0);
  await visit(page, '/staff-login');
  await expect(page.getByTestId('employee-mobile-only-modal')).toBeVisible();
});
