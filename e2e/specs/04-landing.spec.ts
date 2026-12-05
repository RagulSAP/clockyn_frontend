/**
 * Web landing page (`/` on the web, src/features/landing). Smoke coverage of the shell every section builds on:
 * nav (Admin Login top-right), routing to the login screen and back, the Download modal, anchors, store buttons in the
 * "no store URL" build, and a clean console. Runs on the desktop and phone projects.
 * Screenshots (full page, tall viewport) go to <artifacts>/landing-shots/<project>/.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { Page } from '@playwright/test';

import { expect, test, visit } from '../support';

const shotDir = path.join(
  process.env.E2E_ARTIFACTS ? path.resolve(__dirname, '..', '..', process.env.E2E_ARTIFACTS) : path.join(__dirname, '..', '.artifacts'),
  'landing-shots',
);

const SECTION_IDS = ['features', 'how-it-works', 'who-its-for', 'security', 'faq', 'download'];

/** Click "Download app": the nav button when it is visible (>= 640px), otherwise through the hamburger menu. Returns the opener's testid. */
async function openDownload(page: Page): Promise<string> {
  const nav = page.getByTestId('nav-download');
  if (await nav.isVisible()) {
    await nav.click();
    return 'nav-download';
  }
  await page.getByTestId('nav-menu').click();
  await page.getByTestId('menu-download').click();
  return 'nav-menu';
}

test.describe('landing page', () => {
  test.beforeEach(async ({ page }) => {
    await visit(page, '/');
    await expect(page.getByTestId('landing-page')).toBeVisible();
  });

  test('renders: one h1, nav, main, anchored sections, footer, no horizontal scroll', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByTestId('landing-nav')).toBeVisible();
    await expect(page.locator('main#main')).toHaveCount(1);
    for (const id of SECTION_IDS) await expect(page.locator(`section#${id}`), `section #${id}`).toHaveCount(1);
    await expect(page.getByTestId('landing-footer')).toBeAttached();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page).toHaveTitle(/Clockyn: attendance, payroll and team management/);
  });

  test('Admin Login is the rightmost interactive element of the nav bar (top-right corner)', async ({ page }) => {
    const admin = page.getByTestId('portal-admin');
    await expect(admin).toBeVisible();
    await expect(admin).toHaveAttribute('href', '/admin-login');
    const res = await page.evaluate(() => {
      const nav = document.querySelector('[data-testid="landing-nav"]') as HTMLElement;
      const items = Array.from(nav.querySelectorAll<HTMLElement>('a[href], button')).filter((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !el.closest('[role="dialog"]');
      });
      const rights = items.map((el) => ({ id: el.getAttribute('data-testid'), right: el.getBoundingClientRect().right, top: el.getBoundingClientRect().top }));
      return { rights, vw: window.innerWidth };
    });
    const adminRight = res.rights.find((r) => r.id === 'portal-admin');
    expect(adminRight).toBeTruthy();
    for (const r of res.rights) expect(adminRight!.right, `${r.id} must not be right of Admin Login`).toBeGreaterThanOrEqual(r.right - 0.5);
    expect(res.vw - adminRight!.right).toBeLessThan(64); // hugging the right edge
    expect(adminRight!.top).toBeLessThan(40); // at the top
    await expect(admin).toHaveText('Admin Login');
  });

  test('Admin Login opens the admin login screen and Back returns to the landing page', async ({ page }) => {
    await page.getByTestId('portal-admin').click();
    await expect(page.getByTestId('admin-login')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/admin-login');
    await expect(page.getByTestId('landing-nav')).toBeHidden(); // the landing is not painted over the login screen
    await page.getByTestId('auth-back').click();
    await expect(page.getByTestId('landing-page')).toBeVisible();
    await expect(page.getByTestId('landing-page')).toHaveCount(1);
    expect(new URL(page.url()).pathname).toBe('/');
    await expect(page.getByTestId('landing-nav')).toBeVisible();
  });

  test('Download modal: opens, traps focus, closes with Esc and returns focus to the opener', async ({ page }) => {
    const opener = await openDownload(page);
    const dialog = page.getByRole('dialog', { name: /Get the Clockyn app/ });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('download-store-android')).toBeVisible();
    await expect(dialog.getByTestId('download-store-ios')).toBeVisible();
    await expect(dialog.getByText('Free 1-month trial for every new company.')).toBeVisible();
    await expect(dialog.getByTestId('download-admin-login')).toHaveAttribute('href', '/admin-login');
    // focus trap: tabbing many times never leaves the dialog
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
    }
    // scroll is locked
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId(opener)).toBeFocused();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');
  });

  test('Download modal closes with the close button and the backdrop', async ({ page }) => {
    await openDownload(page);
    const dialog = page.getByRole('dialog', { name: /Get the Clockyn app/ });
    await page.getByTestId('download-modal-close').click();
    await expect(dialog).toHaveCount(0);
    await openDownload(page);
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(450); // a backdrop click right after opening is ignored on purpose (double-click guard)
    await page.mouse.click(4, 4); // backdrop (top-left corner is outside the panel on every project)
    await expect(dialog).toHaveCount(0);
  });

  test('anchor links scroll to their section', async ({ page }) => {
    const wide = await page.getByTestId('nav-menu').isHidden();
    if (wide) await page.getByRole('navigation', { name: 'Page sections' }).getByRole('link', { name: 'How it works' }).click();
    else {
      await page.getByTestId('nav-menu').click();
      await page.getByRole('dialog').getByRole('link', { name: 'How it works' }).click();
    }
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 10_000 }).toBeGreaterThan(300);
    await expect
      .poll(() => page.evaluate(() => Math.round(document.getElementById('how-it-works')!.getBoundingClientRect().top)), { timeout: 10_000 })
      .toBeLessThan(140);
    await expect(page.getByRole('dialog')).toHaveCount(0); // the mobile menu closed
    if (wide) await expect(page.getByRole('navigation', { name: 'Page sections' }).getByRole('link', { name: 'How it works' })).toHaveAttribute('aria-current', 'true');
  });

  test('mobile menu (phones) opens with Esc to close and carries Admin Login', async ({ page }) => {
    test.skip(await page.getByTestId('nav-menu').isHidden(), 'hamburger only on narrow screens');
    await page.getByTestId('nav-menu').click();
    const dialog = page.getByRole('dialog', { name: 'Menu' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('menu-admin-login')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('nav-menu')).toBeFocused();
  });

  test('store buttons are "Coming soon" and inert when no store URL is configured', async ({ page }) => {
    for (const id of ['hero-store-android', 'hero-store-ios']) {
      const btn = page.getByTestId(id);
      await expect(btn).toBeVisible();
      await expect(btn).toHaveAttribute('aria-disabled', 'true');
      await expect(btn).not.toHaveAttribute('href', /.*/);
      await expect(btn).toContainText('Coming soon');
    }
    const before = page.url();
    await page.getByTestId('hero-store-android').click({ force: true });
    expect(page.url()).toBe(before);
    expect(page.context().pages()).toHaveLength(1); // no popup
  });

  test('scrolling the whole page loads every image and keeps the console clean; screenshots', async ({ page }, testInfo) => {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y <= height; y += 500) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(500);
    const broken = await page.evaluate(() => Array.from(document.images).filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src));
    expect(broken).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // full-page picture: the document scrolls, so grow the viewport to the page height
    const dir = path.join(shotDir, testInfo.project.name);
    fs.mkdirSync(dir, { recursive: true });
    const { width } = page.viewportSize()!;
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.setViewportSize({ width, height: Math.min(height + 10, 16000) });
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(dir, `landing-${width}.png`) });
  });
});
