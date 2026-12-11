/**
 * A page refresh in the browser keeps the session. On a phone the bearer token lives in the secure store (Keychain / Keystore); a browser has
 * no secure store, so the web app keeps the token in the persisted session (localStorage). When it did not, every refresh restored the session
 * WITHOUT its token, the first request was answered 401 and the app signed the user out with "Your session expired".
 * Runs with the mock's `requireAuth` flag on, like production with REQUIRE_AUTH=1.
 */
import { expect, loginViaUi, readSession, test, visit } from '../support';

const EXPIRED = /Your session expired/;
type TokenSession = { accessToken?: string };

test.describe('web refresh keeps the session (requireAuth on)', () => {
  test.beforeEach(async ({ mock }) => {
    await mock.requireAuth(true);
  });

  for (const role of ['admin', 'staff'] as const) {
    test(`${role}: refreshing the page keeps the token and the sign-in, with no "session expired"`, async ({ page, mock }) => {
      await loginViaUi(page, role);
      const home = new URL(page.url()).pathname;
      expect(home).not.toBe('/');
      const before = (await readSession(page)) as TokenSession;
      expect(before.accessToken, 'the web session must hold its token in the persisted storage').toBeTruthy();

      for (let i = 0; i < 2; i += 1) {
        await page.reload();
        await expect(page).toHaveURL(new RegExp(`${home}$`));
        await page.waitForTimeout(1500); // let the first protected requests of the reloaded app run
        await expect(page.getByText(EXPIRED)).toHaveCount(0);
        const after = (await readSession(page)) as TokenSession;
        expect(after.accessToken).toBe(before.accessToken);
      }

      const rows = await mock.requests();
      expect(rows.filter((r) => r.status === 401), 'no request may be answered 401 after a refresh').toHaveLength(0);
    });
  }

  test('a deep page refreshed (not only the home) stays signed in', async ({ page }) => {
    await loginViaUi(page, 'admin');
    await visit(page, '/admin/staff');
    await page.reload();
    await expect(page).toHaveURL(/\/admin\/staff$/);
    await page.waitForTimeout(1500);
    await expect(page.getByText(EXPIRED)).toHaveCount(0);
  });
});
