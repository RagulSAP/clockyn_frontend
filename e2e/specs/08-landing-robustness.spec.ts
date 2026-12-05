/**
 * Landing page: performance and robustness (default build). Desktop and phone.
 *  - page weight, no third-party host, no failed request, legal pages resolve, layout shift over a full scroll
 *  - Back button / deep links / unknown hash, resize across the nav breakpoint with a dialog open, double click on Download
 * Numbers (bytes, CLS) are attached to the test report as JSON and printed in the list reporter.
 */
import type { Page } from '@playwright/test';

import { expect, loginAs, test, visit } from '../support';

async function scrollThrough(page: Page, step = 400, pause = 70): Promise<void> {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y <= height; y += step) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(pause);
  }
  await page.waitForTimeout(700);
}

test.describe('landing: performance', () => {
  test('page weight, hosts and failed requests over a full scroll', async ({ page, baseURL }, testInfo) => {
    const origin = new URL(baseURL!).origin;
    const foreign: string[] = [];
    const bad: string[] = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (u.protocol.startsWith('http') && u.origin !== origin && !r.url().includes('127.0.0.1:19031')) foreign.push(r.url());
    });
    page.on('response', (r) => {
      if (r.status() >= 400 && r.url().startsWith(origin)) bad.push(`${r.status()} ${r.url()}`);
    });
    page.on('requestfailed', (r) => {
      if (r.url().startsWith(origin)) bad.push(`FAILED ${r.url()}`);
    });
    await visit(page, '/');
    await page.waitForTimeout(800);
    const firstLoad = await page.evaluate(() => {
      const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      return {
        imageBytes: res.filter((e) => e.name.includes('/landing/') && /\.(webp|png|jpe?g)$/.test(e.name)).reduce((s, e) => s + e.transferSize, 0),
        totalBytes: res.reduce((s, e) => s + e.transferSize, 0),
        requests: res.length,
        images: res.filter((e) => /\.(webp|png|jpe?g)$/.test(e.name)).map((e) => ({ name: e.name.split('/').pop(), bytes: e.transferSize })),
      };
    });
    await scrollThrough(page);
    const after = await page.evaluate(() => {
      const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      // the app's own boot splash also loads assets/clockyn-logo.png (1.4 MB, not landing code): reported separately in `appLogoBytes`
      const imgs = res.filter((e) => e.name.includes('/landing/') && /\.(webp|png|jpe?g)$/.test(e.name));
      const vh = window.innerHeight;
      const above = Array.from(document.images)
        .filter((i) => i.getBoundingClientRect().top + window.scrollY < vh)
        .map((i) => i.currentSrc.split('/').pop() ?? '');
      return {
        imageBytes: imgs.reduce((s, e) => s + e.transferSize, 0),
        totalBytes: res.reduce((s, e) => s + e.transferSize, 0),
        biggestImage: Math.max(0, ...imgs.map((e) => e.transferSize)),
        appLogoBytes: res.filter((e) => e.name.includes('clockyn-logo')).reduce((s, e) => s + e.transferSize, 0),
        imageList: imgs.map((e) => ({ name: e.name.split('/').pop() ?? '', bytes: e.transferSize })),
        above,
      };
    });
    const aboveBytes = after.imageList.filter((i) => after.above.includes(i.name)).map((i) => i.bytes);
    const report = { project: testInfo.project.name, firstLoad, after, foreign, bad, aboveBytesMax: Math.max(0, ...aboveBytes) };
    await testInfo.attach('weight.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
    console.log(
      `[weight ${testInfo.project.name}] first load: images ${Math.round(firstLoad.imageBytes / 1024)} KB, all ${Math.round(firstLoad.totalBytes / 1024)} KB in ${firstLoad.requests} requests; after full scroll: images ${Math.round(after.imageBytes / 1024)} KB, all ${Math.round(after.totalBytes / 1024)} KB; biggest image ${Math.round(after.biggestImage / 1024)} KB; above-the-fold max ${Math.round(report.aboveBytesMax / 1024)} KB`,
    );
    expect(foreign, 'requests to a third-party host').toEqual([]);
    expect(bad, 'failed requests / 4xx / 5xx').toEqual([]);
    expect(after.imageBytes, 'all landing images').toBeLessThan(1.5 * 1024 * 1024);
    expect(report.aboveBytesMax, 'largest above-the-fold image').toBeLessThan(150 * 1024);
    expect(after.biggestImage, 'largest single image').toBeLessThan(200 * 1024);
  });

  test('legal pages resolve (privacy_policy.html, delete-account.html) and the OG image exists', async ({ page }) => {
    for (const p of ['/privacy_policy.html', '/delete-account.html']) {
      const res = await page.request.get(p);
      expect(res.status(), p).toBe(200);
      expect(res.headers()['content-type'], p).toContain('text/html');
      expect(await res.text(), p).toMatch(/<h1|<title/i);
    }
    const og = await page.request.get('/landing/og-image.png');
    expect(og.status()).toBe(200);
  });

  test('cumulative layout shift stays below 0.05 over a full scroll; no console warnings or errors', async ({ page }, testInfo) => {
    const messages: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'warning' || m.type() === 'error') messages.push(`${m.type()}: ${m.text().slice(0, 200)}`);
    });
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: number; __shifts: { value: number; at: number; nodes: string[] }[]; __long: number };
      w.__cls = 0;
      w.__shifts = [];
      w.__long = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; startTime: number; sources?: { node?: Element }[] }[]) {
          if (e.hadRecentInput) continue;
          w.__cls += e.value;
          w.__shifts.push({ value: e.value, at: Math.round(e.startTime), nodes: (e.sources ?? []).map((s) => (s.node as HTMLElement | undefined)?.className?.toString().slice(0, 40) ?? '?') });
        }
      }).observe({ type: 'layout-shift', buffered: true });
      try {
        new PerformanceObserver((list) => {
          w.__long += list.getEntries().filter((e) => e.duration > 120).length;
        }).observe({ type: 'longtask', buffered: true });
      } catch {
        /* longtask unsupported */
      }
    });
    await visit(page, '/');
    await page.waitForTimeout(1000);
    await scrollThrough(page, 300, 90);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);
    const res = await page.evaluate(() => {
      const w = window as unknown as { __cls: number; __shifts: unknown[]; __long: number };
      return { cls: w.__cls, shifts: w.__shifts, long: w.__long };
    });
    await testInfo.attach('cls.json', { body: JSON.stringify({ ...res, messages }, null, 2), contentType: 'application/json' });
    console.log(`[cls ${testInfo.project.name}] CLS ${res.cls.toFixed(4)} (${res.shifts.length} shifts), long tasks >120ms: ${res.long}, console warnings/errors: ${messages.length}`);
    expect(res.cls, JSON.stringify(res.shifts)).toBeLessThan(0.05);
    expect(messages, 'console warnings / errors').toEqual([]);
  });
});

test.describe('landing: navigation robustness', () => {
  test('Back from /admin-login restores the scroll position', async ({ page }) => {
    await visit(page, '/');
    await page.evaluate(() => window.scrollTo({ top: 2400, behavior: 'instant' }));
    await page.waitForTimeout(500);
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(1500);
    // a real pointer click: Playwright's locator.click() scrolls sticky elements "into view", which would move the page first
    const box = (await page.getByTestId('portal-admin').boundingBox())!;
    if (page.viewportSize()!.width < 640 && (await page.evaluate(() => 'ontouchstart' in window))) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByTestId('admin-login')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('landing-page')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBeGreaterThan(before - 80);
    expect(await page.evaluate(() => window.scrollY)).toBeLessThan(before + 80);
  });

  test('deep link /#faq lands on the FAQ; /#unknown is harmless', async ({ page, issues }) => {
    await page.goto('/#faq');
    await expect(page.getByTestId('landing-page')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => Math.round(document.getElementById('faq')!.getBoundingClientRect().top)), { timeout: 10_000 })
      .toBeLessThan(140);
    await page.goto('/?unknown=1#unknown-section'); // a different URL, so this is a real load (not a same-page hash jump)
    await expect(page.getByTestId('landing-page')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.scrollY)).toBeLessThan(5);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(issues.issues()).toEqual([]);
  });

  test('browser Back with a dialog open leaves the page cleanly (no scroll lock, no inert leftovers)', async ({ page }) => {
    await visit(page, '/admin-login');
    await page.goto('/');
    await expect(page.getByTestId('landing-page')).toBeVisible();
    const wide = await page.getByTestId('nav-download').isVisible();
    if (wide) await page.getByTestId('nav-download').click();
    else {
      await page.getByTestId('nav-menu').click();
    }
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('login-card')).toBeVisible();
    const state = await page.evaluate(() => ({
      locked: document.documentElement.classList.contains('lp-locked'),
      inert: !!document.querySelector('[inert]'),
      overflow: getComputedStyle(document.body).overflow,
    }));
    expect(state.locked).toBe(false);
    expect(state.inert).toBe(false);
  });

  test('resizing across the nav breakpoint with a dialog open leaves no locked body or inert page', async ({ page }) => {
    await visit(page, '/');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('nav-menu').click();
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 }); // burger disappears, the links bar appears
    await page.waitForTimeout(300);
    // either the menu closed itself or it can still be dismissed: after Esc the page must be usable
    if ((await page.getByRole('dialog').count()) > 0) await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.classList.contains('lp-locked'))).toBe(false);
    expect(await page.evaluate(() => document.querySelector('.lp-page')?.hasAttribute('inert'))).toBe(false);
    await page.getByTestId('nav-download').click();
    await expect(page.getByRole('dialog', { name: /Get the Clockyn app/ })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 }); // bottom sheet now
    await page.waitForTimeout(300);
    const box = await page.getByRole('dialog').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390.5);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.classList.contains('lp-locked'))).toBe(false);
    expect(await page.evaluate(() => document.querySelector('.lp-page')?.hasAttribute('inert'))).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('double-clicking Download opens one dialog; Esc with the mobile menu open closes only the menu', async ({ page }) => {
    await visit(page, '/');
    const wide = await page.getByTestId('nav-download').isVisible();
    if (wide) {
      await page.getByTestId('nav-download').dblclick();
    } else {
      await page.getByTestId('nav-menu').click();
      await page.getByTestId('menu-download').dblclick({ force: true }).catch(() => undefined);
    }
    await page.waitForTimeout(600);
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.classList.contains('lp-locked'))).toBe(false);
    if (!wide) {
      await page.getByTestId('nav-menu').click();
      await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByTestId('nav-menu')).toBeFocused();
      expect(new URL(page.url()).pathname).toBe('/');
    }
  });

  test('a signed-in admin opening / lands on the admin home, not on the landing page', async ({ page }) => {
    await loginAs(page, 'admin');
    expect(await visit(page, '/')).toBe('/admin/home');
    await expect(page.getByTestId('landing-page')).toHaveCount(0);
  });
});
