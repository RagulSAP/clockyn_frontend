/**
 * The admin dashboard's metric cards ("Staff Overview" rings) used to advance on a timer, round and round. They now give one hint that
 * there are more cards on the right: move through every card until the last one is in view, hold, slide back, then stay still.
 *
 * A recorder is installed before the page loads and samples the scroll position of the card list every 100 ms, so the whole movement is seen
 * whatever the machine's speed. Each test is a fresh page, which is a fresh app launch (the hint plays once per launch).
 */
import type { Page } from '@playwright/test';
import { expect, loginAs, test, visit } from '../support';

const SCROLLER = 'summary-rings-scroller';

async function record(page: Page): Promise<void> {
  await page.addInitScript((id) => {
    const w = window as unknown as { __rings: number[] };
    w.__rings = [];
    setInterval(() => {
      const el = document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
      if (el) w.__rings.push(Math.round(el.scrollLeft));
    }, 100);
  }, SCROLLER);
}
const samples = (page: Page) => page.evaluate(() => (window as unknown as { __rings: number[] }).__rings);

/** How many times the list moved away from the start (from rest at the start to a position beyond 5 px). */
function excursions(s: number[]): number {
  let n = 0, away = false;
  for (const x of s) {
    if (!away && x > 5) { away = true; n++; }
    else if (away && x <= 2) away = false;
  }
  return n;
}

test.describe('dashboard metric cards: one hint, no loop', () => {
  test('the cards move through all of them once, come back to the start, and stay still', async ({ page }) => {
    await record(page);
    await loginAs(page, 'admin');
    await visit(page, '/admin/home');
    await expect(page.getByTestId(SCROLLER)).toBeVisible();
    await page.waitForTimeout(12000);                              // about 1 s wait + 5 cards x 0.65 s + hold 1.1 s + back, then 6 quiet seconds
    const s = await samples(page);
    const furthest = await page.evaluate((id) => {
      const el = document.querySelector(`[data-testid="${id}"]`) as HTMLElement;
      return el.scrollWidth - el.clientWidth;
    }, SCROLLER);
    expect(Math.max(...s), 'the list reached the last card, not just the next one').toBeGreaterThanOrEqual(furthest - 4);
    expect(excursions(s), 'it moved away from the start exactly once').toBe(1);
    expect(s.slice(-30).every((x) => x <= 2), 'and ended where it started, and stayed there').toBe(true);
    await expect(page.getByTestId('summary-dots')).toBeVisible();
  });

  test('it never starts again by itself: 12 more quiet seconds, still at the start', async ({ page }) => {
    await record(page);
    await loginAs(page, 'admin');
    await visit(page, '/admin/home');
    await page.waitForTimeout(5000);
    const before = (await samples(page)).length;
    await page.waitForTimeout(12000);
    const later = (await samples(page)).slice(before);
    expect(later.length).toBeGreaterThan(100);
    expect(Math.max(...later)).toBeLessThanOrEqual(2);
  });

  test('a person who takes the next card with the arrow keeps it: the hint does not slide back against them', async ({ page }) => {
    await record(page);
    await loginAs(page, 'admin');
    await visit(page, '/admin/home');
    await page.getByTestId('summary-rings-next').click();          // before the hint has started
    await page.waitForTimeout(5000);
    const s = await samples(page);
    const end = s[s.length - 1];
    expect(end, 'still on the second card').toBeGreaterThan(40);
    expect(s.slice(-20).every((x) => Math.abs(x - end) <= 2)).toBe(true);
    expect(excursions(s)).toBe(1);
  });

  test('with "reduce motion" on, nothing moves by itself', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await record(page);
    await loginAs(page, 'admin');
    await visit(page, '/admin/home');
    await page.waitForTimeout(6000);
    expect(Math.max(...(await samples(page)))).toBeLessThanOrEqual(2);
  });

  test('the list can still be scrolled by hand to every card', async ({ page }) => {
    await record(page);
    await loginAs(page, 'admin');
    await visit(page, '/admin/home');
    await page.waitForTimeout(3500);                               // after the hint
    for (let i = 0; i < 5; i++) {
      await page.getByTestId('summary-rings-next').click();
      await page.waitForTimeout(450);
    }
    await expect(page.getByTestId('summary-rings-next')).toBeDisabled();   // the last card is reached
    const s = await samples(page);
    expect(Math.max(...s)).toBeGreaterThan(300);
  });
});
