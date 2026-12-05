/**
 * Web landing page: hero, "at a glance" strip, features showcase (ARIA tabs + cross-fading phone + Feature modal) and the
 * "Also on the web, for admins" band. Runs on the desktop and phone projects.
 *
 * Store links: by default the build has no store URLs (buttons are "Coming soon"). A build made with
 * EXPO_PUBLIC_ANDROID_STORE_URL / EXPO_PUBLIC_IOS_STORE_URL must be tested with the same variables set here, then the
 * "real links" test runs instead.
 * Screenshots go to <artifacts>/landing-shots/hero-showcase/<project>/.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { expect, test, visit } from '../support';

const shotDir = path.join(
  process.env.E2E_ARTIFACTS ? path.resolve(__dirname, '..', '..', process.env.E2E_ARTIFACTS) : path.join(__dirname, '..', '.artifacts'),
  'landing-shots',
  'hero-showcase',
);
const WITH_STORE_URLS = Boolean(process.env.EXPO_PUBLIC_ANDROID_STORE_URL && process.env.EXPO_PUBLIC_IOS_STORE_URL);

const FEATURE_IDS = ['attendance', 'location', 'payroll', 'requests', 'reports', 'chat', 'leads', 'expenses', 'refer'];

const tab = (page: Page, id: string): Locator => page.getByTestId(`feature-tab-${id}`);
const activeLayer = (page: Page): Locator => page.locator('[data-testid="showcase-phone"] .lp-show__layer[data-active="true"]');

async function scrollToShowcase(page: Page): Promise<void> {
  await page.getByTestId('showcase-tabs').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('showcase-phone')).toBeVisible();
}

async function noHorizontalScroll(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

test.describe('landing: hero + showcase', () => {
  test.beforeEach(async ({ page }) => {
    await visit(page, '/');
    await expect(page.getByTestId('landing-page')).toBeVisible();
  });

  test('hero: one h1, visual with three phone screens, glass cards and the at-a-glance strip', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toBeVisible();
    await expect(h1).toContainText('Attendance, payroll and your whole team.');
    await expect(h1).toContainText('In one app.');
    await expect(page.getByTestId('hero-trial-chip')).toContainText('1-month free trial');
    const visual = page.getByTestId('hero-visual');
    await expect(visual).toBeVisible();
    await expect(visual.locator('img')).toHaveCount(3);
    for (const t of ['Face verified', 'Team location', 'Salary sheet ready']) await expect(visual.getByText(t, { exact: true })).toBeVisible();
    const glance = page.getByTestId('glance');
    await expect(glance.locator('li')).toHaveCount(4);
    for (const t of ['Face-verified punch', 'GPS location check', 'Payroll', 'Reports']) await expect(glance.getByText(t, { exact: true })).toBeVisible();
    // the first phone image is eager (hero is above the fold)
    expect(await visual.locator('img').first().getAttribute('loading')).toBe('eager');
  });

  test('hero: "See how it works" scrolls to the next section', async ({ page }) => {
    await page.getByTestId('hero-how-it-works').click();
    await expect
      .poll(() => page.evaluate(() => Math.round(document.getElementById('how-it-works')!.getBoundingClientRect().top)), { timeout: 10_000 })
      .toBeLessThan(140);
  });

  test('hero store buttons are inert "Coming soon" buttons without store URLs', async ({ page }) => {
    test.skip(WITH_STORE_URLS, 'build has store URLs');
    for (const id of ['hero-store-android', 'hero-store-ios']) {
      const btn = page.getByTestId(id);
      await expect(btn).toBeVisible();
      await expect(btn).toHaveAttribute('aria-disabled', 'true');
      await expect(btn).not.toHaveAttribute('href', /.*/);
      await expect(btn).toContainText('Coming soon');
    }
    await expect(page.getByText('Free 1-month trial for every new company.').first()).toBeVisible();
  });

  test('store buttons are real new-tab links (hero + feature modal) when store URLs are configured', async ({ page }) => {
    test.skip(!WITH_STORE_URLS, 'needs a build with EXPO_PUBLIC_*_STORE_URL');
    const android = page.getByTestId('hero-store-android');
    const ios = page.getByTestId('hero-store-ios');
    await expect(android).toHaveAttribute('href', process.env.EXPO_PUBLIC_ANDROID_STORE_URL!);
    await expect(ios).toHaveAttribute('href', process.env.EXPO_PUBLIC_IOS_STORE_URL!);
    for (const l of [android, ios]) {
      await expect(l).toHaveAttribute('target', '_blank');
      await expect(l).toHaveAttribute('rel', 'noopener noreferrer');
      await expect(l).not.toHaveAttribute('aria-disabled', 'true');
    }
    await scrollToShowcase(page);
    await page.getByTestId('feature-learn-attendance').click();
    const dialog = page.getByRole('dialog', { name: 'Attendance' });
    for (const [id, url] of [
      ['feature-modal-store-android', process.env.EXPO_PUBLIC_ANDROID_STORE_URL],
      ['feature-modal-store-ios', process.env.EXPO_PUBLIC_IOS_STORE_URL],
    ] as const) {
      const link = dialog.getByTestId(id);
      await expect(link).toHaveAttribute('href', url!);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });

  test('showcase tabs: ARIA tabs semantics (tablist, tab, tabpanel, aria-selected, aria-controls, roving tabindex)', async ({ page }) => {
    await scrollToShowcase(page);
    const list = page.getByRole('tablist', { name: 'Clockyn features' });
    await expect(list).toBeVisible();
    await expect(list.getByRole('tab')).toHaveCount(9);
    await expect(tab(page, 'attendance')).toHaveAttribute('aria-selected', 'true');
    for (const id of FEATURE_IDS) {
      const t = tab(page, id);
      const selected = id === 'attendance';
      await expect(t).toHaveAttribute('aria-selected', String(selected));
      await expect(t).toHaveAttribute('tabindex', selected ? '0' : '-1');
      const panelId = await t.getAttribute('aria-controls');
      expect(panelId).toBeTruthy();
      const panel = page.locator(`[id="${panelId}"]`);
      await expect(panel).toHaveAttribute('role', 'tabpanel');
      await expect(panel).toHaveAttribute('aria-labelledby', (await t.getAttribute('id'))!);
      if (selected) await expect(panel).toBeVisible();
      else await expect(panel).toBeHidden();
    }
    // exactly one visible panel with eyebrow, h3 and three benefit bullets
    const panel = page.getByRole('tabpanel');
    await expect(panel).toHaveCount(1);
    await expect(panel.getByRole('heading', { level: 3 })).toHaveCount(1);
    await expect(panel.locator('.lp-checks li')).toHaveCount(3);
    // nothing auto-advances
    await page.waitForTimeout(1500);
    await expect(tab(page, 'attendance')).toHaveAttribute('aria-selected', 'true');
  });

  test('showcase tabs: clicking a tab changes the panel and the phone screen', async ({ page }) => {
    await scrollToShowcase(page);
    await expect(activeLayer(page)).toHaveAttribute('data-feature', 'attendance');
    await tab(page, 'payroll').click();
    await expect(tab(page, 'payroll')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'attendance')).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByTestId('feature-panel-payroll')).toBeVisible();
    await expect(page.getByTestId('feature-panel-attendance')).toBeHidden();
    await expect(activeLayer(page)).toHaveAttribute('data-feature', 'payroll');
    await expect(activeLayer(page).locator('img')).toHaveAttribute('src', '/landing/phone-payroll.webp');
    await expect.poll(() => activeLayer(page).locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    // exactly one layer is exposed to assistive tech
    await expect(page.locator('[data-testid="showcase-phone"] .lp-show__layer[aria-hidden="false"]')).toHaveCount(1);
  });

  test('showcase tabs: arrow keys, Home and End move selection and focus', async ({ page }) => {
    await scrollToShowcase(page);
    await tab(page, 'attendance').focus();
    await page.keyboard.press('ArrowRight');
    await expect(tab(page, 'location')).toBeFocused();
    await expect(tab(page, 'location')).toHaveAttribute('aria-selected', 'true');
    await expect(activeLayer(page)).toHaveAttribute('data-feature', 'location');
    await page.keyboard.press('ArrowRight');
    await expect(tab(page, 'payroll')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(tab(page, 'location')).toBeFocused();
    await page.keyboard.press('End');
    await expect(tab(page, 'refer')).toBeFocused();
    await expect(tab(page, 'refer')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowRight'); // wraps
    await expect(tab(page, 'attendance')).toBeFocused();
    await page.keyboard.press('ArrowLeft'); // wraps back
    await expect(tab(page, 'refer')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(tab(page, 'attendance')).toBeFocused();
    await expect(activeLayer(page)).toHaveAttribute('data-feature', 'attendance');
    // the page itself did not jump sideways
    expect(await noHorizontalScroll(page)).toBe(true);
  });

  test('showcase: no discount percentage and no referral capture in the hero, showcase or web band', async ({ page }) => {
    await scrollToShowcase(page);
    await tab(page, 'refer').click();
    await expect(page.getByTestId('feature-panel-refer')).toBeVisible();
    await expect(activeLayer(page)).toHaveAttribute('data-feature', 'refer');
    await expect(activeLayer(page).locator('img')).toHaveCount(0); // graphic card, not the screenshot
    await expect(activeLayer(page)).toContainText('Share your code');
    for (const id of ['hero', 'section-features', 'web-band']) {
      const srcs = await page.getByTestId(id).evaluate((el) => Array.from(el.querySelectorAll('img')).map((i) => i.src));
      expect(srcs.filter((s) => /refer/.test(s)), `${id} must not use the referral captures`).toEqual([]);
      const text = await page.getByTestId(id).innerText();
      expect(text, `${id} must not state a percentage`).not.toMatch(/\d\s*%/);
      expect(text.toLowerCase(), id).not.toContain('10% off');
    }
  });

  test('Learn more opens the feature dialog: details, focus trap, Esc closes and focus returns', async ({ page }) => {
    await scrollToShowcase(page);
    await tab(page, 'requests').click();
    const opener = page.getByTestId('feature-learn-requests');
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Requests' });
    await expect(dialog).toBeVisible();
    const bullets = dialog.locator('.lp-checks li');
    expect(await bullets.count()).toBeGreaterThanOrEqual(4);
    expect(await bullets.count()).toBeLessThanOrEqual(5);
    await expect(dialog.locator('img').first()).toBeVisible();
    await expect(dialog.getByTestId('feature-modal-store-android')).toBeVisible();
    await expect(dialog.getByTestId('feature-modal-store-ios')).toBeVisible();
    await expect(dialog.getByTestId('feature-modal-done')).toHaveText('Close');
    // focus trap, forwards and backwards
    for (let i = 0; i < 9; i += 1) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
    }
    for (let i = 0; i < 9; i += 1) {
      await page.keyboard.press('Shift+Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
    }
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');
  });

  test('feature dialog closes with its Close button and shows the graphic for a feature without a capture', async ({ page }) => {
    await scrollToShowcase(page);
    await tab(page, 'leads').click();
    await page.getByTestId('feature-learn-leads').click();
    const dialog = page.getByRole('dialog', { name: 'Leads (CRM)' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.lp-gfx')).toBeVisible();
    await dialog.getByTestId('feature-modal-done').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('feature-learn-leads')).toBeFocused();
  });

  test('web band: browser mockup, Admin Login goes to /admin-login and Back returns', async ({ page }) => {
    const band = page.getByTestId('web-band');
    await band.scrollIntoViewIfNeeded();
    await expect(band.getByRole('heading', { level: 2 })).toContainText('Run it from a big screen too');
    await expect(band.getByText('Also on the web, for admins')).toBeVisible();
    await expect(band.getByText('Employees use the Android or iOS app to punch in.')).toBeVisible();
    await expect(page.getByTestId('band-browser').locator('img')).toBeVisible();
    // the screen switcher swaps the capture
    await page.getByTestId('band-view-payroll').click();
    await expect(page.getByTestId('band-view-payroll')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('band-browser').locator('img')).toHaveAttribute('src', '/landing/web-payroll.webp');
    const login = page.getByTestId('band-admin-login');
    await expect(login).toHaveAttribute('href', '/admin-login');
    await expect(login).toHaveText('Admin Login');
    await login.click();
    await expect(page.getByTestId('admin-login')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/admin-login');
    await page.getByTestId('auth-back').click();
    await expect(page.getByTestId('landing-page')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
  });

  test('reduced motion: no float animation, no cross-fade, no pointer parallax', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await visit(page, '/');
    await expect(page.getByTestId('hero-visual')).toBeVisible();
    const floats = await page.locator('.lp-float').evaluateAll((els) => els.map((e) => getComputedStyle(e).animationName));
    expect(floats.length).toBe(3);
    for (const n of floats) expect(n).toBe('none');
    await page.mouse.move(10, 300);
    await page.mouse.move(900, 400);
    await page.waitForTimeout(200);
    expect(await page.getByTestId('hero-visual').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--lp-px'))).toBe('');
    await scrollToShowcase(page);
    const dur = await activeLayer(page).evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration));
    expect(dur).toBeLessThan(0.01);
    await tab(page, 'reports').click();
    await expect(activeLayer(page)).toHaveAttribute('data-feature', 'reports');
  });

  test('the nav Admin Login test id stays unique (the band uses its own)', async ({ page }) => {
    await expect(page.getByTestId('portal-admin')).toHaveCount(1);
    await expect(page.getByTestId('band-admin-login')).toHaveCount(1);
  });

  test('every image loads, no horizontal scroll, clean console; screenshots', async ({ page, issues }, testInfo) => {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y <= height; y += 450) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(50);
    }
    // visit every tab so each lazy screen is requested
    await scrollToShowcase(page);
    for (const id of FEATURE_IDS) {
      await tab(page, id).click();
      await page.waitForTimeout(120);
    }
    for (const id of ['location', 'payroll', 'reports', 'dashboard']) {
      await page.getByTestId('band-view-' + id).scrollIntoViewIfNeeded();
      await page.getByTestId('band-view-' + id).click();
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(500);
    const broken = await page.evaluate(() => Array.from(document.images).filter((i) => !(i.complete && i.naturalWidth > 0)).map((i) => i.currentSrc || i.src));
    expect(broken, 'broken or unloaded images').toEqual([]);
    expect(await noHorizontalScroll(page)).toBe(true);
    expect(issues.issues()).toEqual([]);

    const dir = path.join(shotDir, testInfo.project.name);
    fs.mkdirSync(dir, { recursive: true });
    const { width } = page.viewportSize()!;
    await tab(page, 'attendance').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(dir, `hero-${width}.png`) });
  });
});

for (const width of [360, 768, 1280]) {
  test(`landing hero + showcase: no horizontal scroll at ${width}px, tabs and phone fit`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await visit(page, '/');
    await expect(page.getByTestId('landing-page')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    await scrollToShowcase(page);
    await tab(page, 'refer').click();
    await page.getByTestId('web-band').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    expect(await noHorizontalScroll(page)).toBe(true);
    // phone and hero visual stay inside the viewport
    const boxes = await page.evaluate(() =>
      ['hero-visual', 'showcase-phone', 'band-browser'].map((id) => {
        const r = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        return { id, left: r.left, right: r.right };
      }),
    );
    for (const b of boxes) {
      expect(b.left, `${b.id} left`).toBeGreaterThanOrEqual(-1);
      expect(b.right, `${b.id} right`).toBeLessThanOrEqual(width + 1);
    }
  });
}
