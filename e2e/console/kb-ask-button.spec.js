'use strict';
/* The "Ask KB" button in the top bar of every console page, next to the theme switch (injected by js/auth.js).
   On the Knowledge Base page it opens the assistant; on any other page it goes to kb.html?ask=1, which opens it on arrival.
   Run: npm run e2e:console -- e2e/console/kb-ask-button.spec.js */
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

const API = 'http://127.0.0.1:' + Number(process.env.CONSOLE_API_PORT || 8891);
const PAGES_DIR = path.resolve(__dirname, '..', '..', 'ClockynConsole', 'pages');
/* every page that has the shared top bar (the login page has none) */
const PAGES = fs.readdirSync(PAGES_DIR).filter((f) => f.endsWith('.html') && f !== 'login.html' && /topbar-actions/.test(fs.readFileSync(path.join(PAGES_DIR, f), 'utf8'))).sort();

test.beforeEach(async ({ page, request }) => {
  const r = await request.post(API + '/__op/state', { data: { reset: true } });
  expect(r.ok()).toBeTruthy();
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: '' }));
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
const ask = (page) => page.locator('#kb-ask-top');
const panel = (page) => page.locator('#kba-panel');

test('the page list is what we think it is (a new page without the shared top bar would be missed)', () => {
  expect(PAGES.length).toBeGreaterThanOrEqual(18);
  expect(PAGES).toContain('dashboard.html');
  expect(PAGES).toContain('kb.html');
});

test('every page: one visible "Ask KB" button, right before the theme switch, with an accessible name', async ({ page }) => {
  await login(page);
  for (const file of PAGES) {
    await page.goto('/pages/' + file);
    await expect(ask(page), file).toBeVisible();
    await expect(page.locator('#kb-ask-top'), file + ' has exactly one').toHaveCount(1);
    expect(await ask(page).getAttribute('aria-label'), file).toBe('Ask the Knowledge Base');
    expect(await ask(page).getAttribute('type'), file).toBe('button');
    expect((await ask(page).innerText()).trim(), file).toBe('Ask KB');
    const order = await page.evaluate(() => {
      const kids = Array.from(document.querySelector('.topbar-actions').children).map((el) => el.id || el.className);
      return { ask: kids.indexOf('kb-ask-top'), theme: kids.indexOf('theme-toggle'), pill: kids.findIndex((k) => /topbar-user-pill/.test(k)) };
    });
    expect(order.ask, file).toBeGreaterThanOrEqual(0);
    expect(order.theme, file + ': theme switch follows the Ask KB button').toBe(order.ask + 1);
    expect(order.pill, file + ': the user pill stays last').toBeGreaterThan(order.theme);
  }
});

test('another page: clicking goes to the Knowledge Base with the assistant open and ready to type', async ({ page }) => {
  await login(page);
  await page.goto('/pages/organizations.html');
  await ask(page).click();
  await page.waitForURL(/\/pages\/kb\.html/);
  await expect(panel(page)).toBeVisible();
  await expect(page.locator('#kba-input')).toBeFocused();
  expect(page.url(), '?ask=1 is removed from the address so a refresh does not reopen the assistant').not.toContain('ask=1');
});

test('after arriving, a refresh keeps the page but does not reopen the assistant', async ({ page }) => {
  await login(page);
  await page.goto('/pages/dashboard.html');
  await ask(page).click();
  await expect(panel(page)).toBeVisible();
  await page.reload();
  await expect(page.locator('#kba-launch')).toBeVisible();
  await expect(panel(page)).toBeHidden();
});

test('the Knowledge Base page: clicking opens the assistant in place (no navigation)', async ({ page }) => {
  await login(page);
  await page.goto('/pages/kb.html');
  await expect(page.locator('#kba-launch')).toBeVisible();
  const url = page.url();
  await ask(page).click();
  await expect(panel(page)).toBeVisible();
  expect(page.url()).toBe(url);
});

test('?ask=1 with an article link keeps the article and opens the assistant', async ({ page }) => {
  await login(page);
  await page.goto('/pages/kb.html?ask=1#getting-started/signing-in');
  await expect(panel(page)).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
  expect(new URL(page.url()).hash).toBe('#getting-started/signing-in');
  await expect(page.locator('#kba-input')).toBeFocused();                 // the article that finishes loading does not take the cursor
  await page.waitForTimeout(1200);
  await expect(page.locator('#kba-input')).toBeFocused();
});

test('arriving from another page: you can type a question straight away, no click needed', async ({ page }) => {
  await login(page);
  await page.goto('/pages/payments.html');
  await ask(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(page.locator('#kba-input')).toBeFocused();
  await page.keyboard.type('how do I send a broadcast');
  await page.keyboard.press('Enter');
  const answer = page.locator('#kba-log .kba-bot').last();
  await expect(answer).toBeVisible({ timeout: 15000 });
  await expect(answer).toContainText(/broadcast/i);
  await expect(page.locator('#kba-input')).toBeFocused();
  /* once the person has used the assistant, "Open in the article" moves to the article as before */
  await page.locator('a.kba-open').last().click();
  await expect.poll(() => page.evaluate(() => {
    const section = decodeURIComponent((location.hash || '').replace(/^#/, '')).split('/')[1] || '';
    const a = document.activeElement;
    return !!a && a.id !== 'kba-input' && (a.id === 'kb-title' || (!!section && a.id === section));
  }), { message: 'focus moves to the article (its section heading or title)' }).toBe(true);
});

test('keyboard: Tab reaches the button, Enter activates it, Escape closes the assistant', async ({ page }) => {
  await login(page);
  await page.goto('/pages/kb.html');
  await expect(page.locator('#kba-launch')).toBeVisible();
  await ask(page).focus();
  await expect(ask(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
});

test('the theme switch still works and keeps its place', async ({ page }) => {
  await login(page);
  await page.goto('/pages/dashboard.html');
  const before = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  await page.locator('#theme-toggle').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).not.toBe(before);
  await expect(ask(page)).toBeVisible();
});

test('desktop: the button shows its label and is level with the theme switch', async ({ page }) => {
  await login(page);
  await page.goto('/pages/dashboard.html');
  await expect(page.locator('#kb-ask-top .kb-ask-label')).toBeVisible();
  const a = await ask(page).boundingBox();
  const t = await page.locator('#theme-toggle').boundingBox();
  expect(Math.abs((a.y + a.height / 2) - (t.y + t.height / 2))).toBeLessThan(2);   // same row
  expect(a.x + a.width).toBeLessThanOrEqual(t.x);                                   // to the left of the switch
  expect(t.x - (a.x + a.width)).toBeLessThanOrEqual(16);                            // and close to it
  expect(a.height).toBe(40);
});

test('phone (390 px): icon only, 40 px square, inside the screen, no sideways scrolling, and it still works', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await login(page);
  for (const file of ['dashboard.html', 'organizations.html', 'kb.html']) {
    await page.goto('/pages/' + file);
    await expect(ask(page), file).toBeVisible();
    await expect(page.locator('#kb-ask-top .kb-ask-label'), file).toBeHidden();
    const b = await ask(page).boundingBox();
    expect(Math.round(b.width), file).toBe(40);
    expect(Math.round(b.height), file).toBe(40);
    expect(b.x, file).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, file).toBeLessThanOrEqual(390);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, file + ' has no horizontal scroll').toBeLessThanOrEqual(0);
  }
  await page.goto('/pages/dashboard.html');
  await ask(page).click();
  await page.waitForURL(/\/pages\/kb\.html/);
  await expect(panel(page)).toBeVisible();
});

test('dark theme: the button keeps readable colours', async ({ page }) => {
  await login(page);
  await page.goto('/pages/dashboard.html');
  await page.evaluate(() => window.ClockynTheme && window.ClockynTheme.set('dark'));
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  const c = await ask(page).evaluate((el) => { const s = getComputedStyle(el); return { bg: s.backgroundColor, fg: s.color }; });
  expect(c.bg).not.toBe(c.fg);
});
