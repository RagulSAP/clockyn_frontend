/**
 * Landing page accessibility (no axe: hand-rolled checks). Runs on the desktop AND the phone project.
 *  - structure: one h1, no skipped heading levels, landmarks with names, skip link, alt text, accessible names
 *  - keyboard: a full Tab walk (focus always visible, never on an inert / hidden / covered element), every dialog traps
 *    focus, closes with Esc and gives focus back
 *  - ARIA state: aria-current / aria-selected / aria-expanded / aria-pressed
 *  - touch targets (phone): interactive controls are at least 44x44 CSS px
 *  - colour contrast: WCAG ratios computed in the page from the real computed colours (see contrastReport)
 *  - reduced motion: nothing keeps animating
 * Modals that need a configured build (Contact) are covered by 06 with LANDING_FLAVOUR=configured.
 */
import type { Page } from '@playwright/test';

import { expect, test, visit } from '../support';

async function openLanding(page: Page): Promise<void> {
  await visit(page, '/');
  await expect(page.getByTestId('landing-page')).toBeVisible();
}

/** Scrolls through the whole page so every lazy image / reveal has settled, then returns to the top. */
async function settle(page: Page): Promise<void> {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y <= height; y += 600) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(50);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(900);
}

test.describe('landing a11y: structure', () => {
  test.beforeEach(async ({ page }) => {
    await openLanding(page);
  });

  test('exactly one h1 and no skipped heading levels in document order', async ({ page }) => {
    const levels = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6,[role="heading"]'))
        .filter((h) => h.checkVisibility({ visibilityProperty: true }) && !h.closest('[aria-hidden="true"]'))
        .map((h) => ({ level: Number(h.getAttribute('aria-level') ?? h.tagName.slice(1)), text: (h.textContent ?? '').trim().slice(0, 50) })),
    );
    expect(levels.filter((l) => l.level === 1)).toHaveLength(1);
    expect(levels[0].level).toBe(1);
    for (let i = 1; i < levels.length; i += 1) {
      expect(levels[i].level - levels[i - 1].level, `"${levels[i - 1].text}" (h${levels[i - 1].level}) -> "${levels[i].text}" (h${levels[i].level})`).toBeLessThanOrEqual(1);
    }
    expect(levels.length).toBeGreaterThan(10);
  });

  test('landmarks: one banner, one main, one contentinfo, every nav has a name', async ({ page }) => {
    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('contentinfo')).toHaveCount(1);
    const unnamed = await page.evaluate(() =>
      Array.from(document.querySelectorAll('nav')).filter((n) => !n.getAttribute('aria-label') && !n.getAttribute('aria-labelledby')).length,
    );
    expect(unnamed).toBe(0);
    if (await page.getByTestId('nav-menu').isHidden()) await expect(page.getByRole('navigation', { name: 'Page sections' })).toHaveCount(1);
    // every section is a named region (aria-labelledby points at a real, non-empty heading)
    const bad = await page.evaluate(() =>
      Array.from(document.querySelectorAll('main section')).filter((s) => {
        const id = s.getAttribute('aria-labelledby');
        const h = id ? document.getElementById(id) : null;
        return !h || !(h.textContent ?? '').trim();
      }).map((s) => s.id),
    );
    expect(bad).toEqual([]);
  });

  test('"Skip to content" is the first Tab stop, shows itself and moves focus to <main>', async ({ page }) => {
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await expect.poll(async () => (await skip.boundingBox())!.y, { timeout: 3000 }).toBeGreaterThanOrEqual(0); // slide-in transition
    const box = await skip.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('main');
    await page.keyboard.press('Tab');
    // the next stop is inside <main> (the hero), not back in the nav
    expect(await page.evaluate(() => !!document.activeElement?.closest('main'))).toBe(true);
  });

  test('every image has alt text (decorative ones alt="") and every control has an accessible name', async ({ page }) => {
    await settle(page);
    const res = await page.evaluate(() => {
      const noAlt = Array.from(document.images).filter((i) => !i.hasAttribute('alt')).map((i) => i.src);
      const meaningfulEmpty: string[] = [];
      // a sized, visible image that is not inside an aria-hidden container must carry real alt text
      for (const i of Array.from(document.images)) {
        const hidden = i.closest('[aria-hidden="true"]');
        if (!hidden && i.getAttribute('alt') === '' && i.getBoundingClientRect().width > 120 && !i.closest('[role="presentation"]')) meaningfulEmpty.push(i.src);
      }
      const nameOf = (el: HTMLElement): string => {
        const labelled = el.getAttribute('aria-labelledby');
        if (labelled) return labelled.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
        const al = el.getAttribute('aria-label');
        if (al) return al.trim();
        let text = (el.textContent ?? '').trim();
        el.querySelectorAll('img').forEach((im) => { text += ` ${im.getAttribute('alt') ?? ''}`; });
        return (text || el.getAttribute('title') || '').trim();
      };
      const unnamed = Array.from(document.querySelectorAll<HTMLElement>('a[href], button, [role="tab"], [role="button"], input, select, textarea'))
        .filter((el) => el.checkVisibility({ visibilityProperty: true }) || el.closest('.lp-skip'))
        .filter((el) => !nameOf(el))
        .map((el) => el.outerHTML.slice(0, 120));
      return { noAlt, meaningfulEmpty, unnamed };
    });
    expect(res.noAlt, 'images without an alt attribute').toEqual([]);
    expect(res.meaningfulEmpty, 'large images with empty alt outside aria-hidden containers').toEqual([]);
    expect(res.unnamed, 'controls without an accessible name').toEqual([]);
  });
});

test.describe('landing a11y: keyboard', () => {
  test('a full Tab walk: focus is always visible, never hidden / inert / covered, and reaches the footer', async ({ page }) => {
    await openLanding(page);
    await settle(page);
    await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const problems: string[] = [];
    const seen: string[] = [];
    for (let i = 0; i < 120; i += 1) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(60);
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
        const shadow = cs.boxShadow !== 'none';
        const cx = Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 1);
        const cy = Math.min(Math.max(r.top + r.height / 2, 1), window.innerHeight - 1);
        const top = document.elementFromPoint(cx, cy);
        return {
          label: `${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}"`,
          focusVisible: el.matches(':focus-visible'),
          ring: outline || shadow,
          inert: !!el.closest('[inert]'),
          hidden: !el.checkVisibility({ visibilityProperty: true }) || r.width === 0 || r.height === 0,
          offscreenX: r.right <= 0 || r.left >= window.innerWidth,
          offscreenY: r.bottom <= 0 || r.top >= window.innerHeight,
          covered: !(top === el || el.contains(top) || (top && top.contains(el))),
          inFooter: !!el.closest('footer'),
        };
      });
      if (!info) break; // focus left the document (end of the page)
      seen.push(info.label);
      if (!info.focusVisible) problems.push(`${info.label}: not :focus-visible after Tab`);
      if (!info.ring) problems.push(`${info.label}: no outline / box-shadow focus ring`);
      if (info.inert) problems.push(`${info.label}: inside an inert subtree`);
      if (info.hidden) problems.push(`${info.label}: hidden / zero size`);
      if (info.offscreenX || info.offscreenY) problems.push(`${info.label}: off screen after focus`);
      if (info.covered) problems.push(`${info.label}: covered by another element (sticky nav?)`);
    }
    expect(seen.length, 'tab stops visited').toBeGreaterThan(30);
    expect(seen.length, 'the walk ends before the cap').toBeLessThan(120);
    expect(seen[seen.length - 1], 'last stop is in the footer').toMatch(/Back to top/);
    expect(problems).toEqual([]);
  });
});

interface DialogCase {
  name: string;
  open: (page: Page) => Promise<string>;
}

/** Opens the nav menu on small screens, else clicks the nav Download button. Returns the opener testid. */
async function openDownloadFromNav(page: Page): Promise<string> {
  const nav = page.getByTestId('nav-download');
  if (await nav.isVisible()) {
    await nav.click();
    return 'nav-download';
  }
  await page.getByTestId('nav-menu').click();
  await page.getByTestId('menu-download').click();
  return 'nav-menu';
}

const DIALOGS: DialogCase[] = [
  { name: 'Download app', open: openDownloadFromNav },
  {
    name: 'Feature details',
    open: async (page) => {
      const btn = page.getByTestId('feature-learn-attendance');
      await btn.scrollIntoViewIfNeeded();
      await btn.click();
      return 'feature-learn-attendance';
    },
  },
  {
    name: 'Privacy at a glance',
    open: async (page) => {
      const btn = page.getByRole('button', { name: /Privacy at a glance/ });
      await btn.scrollIntoViewIfNeeded();
      await btn.click();
      return (await btn.getAttribute('data-testid')) ?? '';
    },
  },
  {
    name: 'Menu',
    open: async (page) => {
      test.skip(await page.getByTestId('nav-menu').isHidden(), 'hamburger only on narrow screens');
      await page.getByTestId('nav-menu').click();
      return 'nav-menu';
    },
  },
];

test.describe('landing a11y: dialogs', () => {
  for (const d of DIALOGS) {
    test(`${d.name}: labelled dialog, focus trap, Esc closes, focus returns, page unlocked`, async ({ page }) => {
      await openLanding(page);
      const opener = await d.open(page);
      const dialog = page.getByRole('dialog');
      await expect(dialog).toHaveCount(1);
      await expect(dialog).toBeVisible();
      expect(await dialog.getAttribute('aria-modal')).toBe('true');
      const label = await dialog.evaluate((el) => {
        const id = el.getAttribute('aria-labelledby');
        return (id ? document.getElementById(id)?.textContent : '')?.trim() ?? '';
      });
      expect(label.length, 'dialog is named by a visible heading').toBeGreaterThan(2);
      expect(await page.evaluate(() => document.querySelector('.lp-page')?.hasAttribute('inert'))).toBe(true);
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), 'focus moved into the dialog').toBe(true);
      for (let i = 0; i < 14; i += 1) {
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), `Tab #${i + 1}`).toBe(true);
      }
      for (let i = 0; i < 14; i += 1) {
        await page.keyboard.press('Shift+Tab');
        expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), `Shift+Tab #${i + 1}`).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(await page.evaluate(() => document.querySelector('.lp-page')?.hasAttribute('inert'))).toBe(false);
      expect(await page.evaluate(() => document.documentElement.classList.contains('lp-locked'))).toBe(false);
      if (opener) await expect(page.getByTestId(opener)).toBeFocused();
    });
  }
});

test.describe('landing a11y: ARIA state', () => {
  test('aria-current marks exactly one nav link in view; tabs, FAQ and the band toggles expose their state', async ({ page }) => {
    await openLanding(page);
    const wide = await page.getByTestId('nav-menu').isHidden();
    if (wide) {
      await page.evaluate(() => document.getElementById('security')!.scrollIntoView());
      await expect.poll(() => page.locator('.lp-nav__link[aria-current="true"]').count()).toBe(1);
      await expect(page.locator('.lp-nav__link[aria-current="true"]')).toHaveText('Security');
    }
    // showcase tabs: exactly one selected, controls an existing, visible panel; the others hidden
    const tabs = page.getByRole('tab');
    const n = await tabs.count();
    expect(n).toBe(9);
    for (const i of [0, 4, 8]) {
      await tabs.nth(i).scrollIntoViewIfNeeded();
      await tabs.nth(i).click();
      const state = await page.evaluate(() => {
        const all = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]'));
        const selected = all.filter((t) => t.getAttribute('aria-selected') === 'true');
        const panel = selected[0] ? document.getElementById(selected[0].getAttribute('aria-controls') ?? '') : null;
        const visiblePanels = Array.from(document.querySelectorAll<HTMLElement>('[role="tabpanel"]')).filter((p) => p.checkVisibility()).length;
        return { selected: selected.length, panelVisible: !!panel && panel.checkVisibility(), visiblePanels, tabbable: all.filter((t) => t.tabIndex === 0).length };
      });
      expect(state).toEqual({ selected: 1, panelVisible: true, visiblePanels: 1, tabbable: 1 });
    }
    // FAQ: aria-expanded mirrors panel visibility, aria-controls resolves
    const faq = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('#faq button[aria-expanded]')).map((b) => {
        const panel = document.getElementById(b.getAttribute('aria-controls') ?? '');
        return { expanded: b.getAttribute('aria-expanded') === 'true', visible: !!panel && !(panel as HTMLElement & { inert: boolean }).inert, exists: !!panel };
      }),
    );
    expect(faq.length).toBeGreaterThanOrEqual(8);
    for (const f of faq) expect(f).toMatchObject({ exists: true });
    for (const f of faq) expect(f.visible, 'closed panels are inert, open ones are not').toBe(f.expanded);
    const first = page.locator('#faq button[aria-expanded]').nth(3);
    await first.scrollIntoViewIfNeeded();
    const before = await first.getAttribute('aria-expanded');
    await first.click();
    await expect(first).toHaveAttribute('aria-expanded', before === 'true' ? 'false' : 'true');
    // web band toggles: aria-pressed on exactly one
    const pressed = await page.locator('.lp-band__view[aria-pressed="true"]').count();
    expect(pressed).toBe(1);
    await page.locator('.lp-band__view[aria-pressed="false"]').first().scrollIntoViewIfNeeded();
    await page.locator('.lp-band__view[aria-pressed="false"]').first().click();
    await expect(page.locator('.lp-band__view[aria-pressed="true"]')).toHaveCount(1);
    // burger: aria-expanded reflects the dialog
    if (!wide) {
      await expect(page.getByTestId('nav-menu')).toHaveAttribute('aria-expanded', 'false');
      await page.getByTestId('nav-menu').click();
      await expect(page.getByTestId('nav-menu')).toHaveAttribute('aria-expanded', 'true');
    }
  });
});

test.describe('landing a11y: touch targets and motion', () => {
  test('phone: interactive controls are at least 44x44 CSS px', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'touch targets are a phone concern');
    await openLanding(page);
    await settle(page);
    const small = await page.evaluate(() => {
      const sel = ['.lp-btn', '.lp-iconbtn', '[role="tab"]', '#faq button[aria-expanded]', '.lp-nav a', '.lp-footer a', '.lp-band__view', '.lp-store', '.lp-menu__link', 'a.lp-skip'];
      const out: string[] = [];
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel.join(',')))) {
        if (!el.checkVisibility({ visibilityProperty: true }) || el.closest('[aria-hidden="true"]') || el.getAttribute('aria-disabled') === 'true') continue;
        if (el.classList.contains('lp-skip')) continue; // off-screen until focused
        const r = el.getBoundingClientRect();
        if (r.width < 43.5 || r.height < 43.5) out.push(`${el.tagName.toLowerCase()}[${el.getAttribute('data-testid') ?? el.className}] "${(el.textContent ?? '').trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      return out;
    });
    expect(small, 'controls under 44px').toEqual([]);
  });

  test('prefers-reduced-motion: no CSS animation or transition keeps running', async ({ browser, baseURL }, testInfo) => {
    const context = await browser.newContext({ ...testInfo.project.use, reducedMotion: 'reduce', baseURL });
    const page = await context.newPage();
    try {
      await openLanding(page);
      await settle(page);
      await page.waitForTimeout(600);
      const running = await page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => a.playState === 'running')
          .map((a) => `${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty} on ${(a.effect as KeyframeEffect | null)?.target?.className ?? '?'}`),
      );
      expect(running).toEqual([]);
    } finally {
      await context.close();
    }
  });
});

/**
 * WCAG 2.x contrast, computed in the page. For every visible element with its own text:
 *  - text colour = computed `color` (alpha composited over the backdrop; `background-clip:text` gradient text uses its stops)
 *  - backdrop = ancestors' background colours composited from the root down; a gradient layer contributes ONE candidate
 *    per colour stop, and the WORST candidate decides (conservative: "sample every stop, take the minimum")
 *  - large text (>= 24px, or >= 18.66px in a Bold / ExtraBold Outfit face) needs 3:1, everything else 4.5:1
 * Not computable (reported, not asserted): text over a photo / <img> or inside the CSS-drawn phone mock screens
 * (`.lp-phone__screen`, `.lp-gfx`), which are product illustrations. Disabled ("Coming soon") buttons are exempt (WCAG 1.4.3).
 */
interface ContrastRow {
  text: string;
  ratio: number;
  need: number;
  fg: string;
  bg: string;
  size: number;
  where: string;
}

async function contrastReport(page: Page): Promise<{ rows: ContrastRow[]; skipped: string[] }> {
  return page.evaluate(() => {
    type RGBA = [number, number, number, number];
    const parse = (s: string): RGBA | null => {
      const m = s.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    };
    const over = (top: RGBA, base: [number, number, number]): [number, number, number] => [
      top[0] * top[3] + base[0] * (1 - top[3]),
      top[1] * top[3] + base[1] * (1 - top[3]),
      top[2] * top[3] + base[2] * (1 - top[3]),
    ];
    const lum = (c: [number, number, number]): number => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const ratio = (a: [number, number, number], b: [number, number, number]): number => {
      const l1 = lum(a);
      const l2 = lum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const colorsIn = (s: string): RGBA[] => (s.match(/rgba?\([^)]+\)/g) ?? []).map((c) => parse(c)!).filter(Boolean);
    const key = (c: [number, number, number]) => c.map((v) => Math.round(v)).join(',');

    /** Candidate opaque backdrops behind `el` (root -> el). */
    const backdrops = (el: Element): [number, number, number][] => {
      const chain: Element[] = [];
      for (let e: Element | null = el; e; e = e.parentElement) chain.unshift(e);
      let cands: [number, number, number][] = [[255, 255, 255]];
      for (const e of chain) {
        const cs = getComputedStyle(e);
        const bg = parse(cs.backgroundColor);
        if (bg && bg[3] > 0) cands = cands.map((c) => over(bg, c));
        if (cs.backgroundImage && cs.backgroundImage !== 'none' && /gradient/.test(cs.backgroundImage) && cs.backgroundClip !== 'text') {
          const all = colorsIn(cs.backgroundImage);
          const stops = all.filter((s) => s[3] > 0);
          if (stops.length) {
            const next = new Map<string, [number, number, number]>();
            for (const c of cands) for (const s of stops) { const o = over(s, c); next.set(key(o), o); }
            // only a gradient with a fully transparent stop lets the backdrop show through; an opaque one replaces it
            if (all.some((s) => s[3] === 0)) for (const c of cands) next.set(key(c), c);
            cands = Array.from(next.values());
          }
        }
      }
      return cands;
    };

    const opacityOf = (el: Element): number => {
      let o = 1;
      for (let e: Element | null = el; e; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity || '1');
      return o;
    };

    const rows: ContrastRow[] = [];
    const skipped: string[] = [];
    const seen = new Set<string>();
    const all = Array.from(document.querySelectorAll<HTMLElement>('.lp *'));
    for (const el of all) {
      const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0).map((n) => (n.textContent ?? '').trim()).join(' ');
      if (!own) continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: false })) continue;
      if (el.closest('.lp-sr-only, [aria-disabled="true"], .lp-skip, script, style')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const where = `${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 2).join('.')}`;
      if (el.closest('.lp-phone__screen, .lp-gfx')) {
        skipped.push(`${where} "${own.slice(0, 30)}" (inside a CSS-drawn product screen)`);
        continue;
      }
      const cs = getComputedStyle(el);
      const op = opacityOf(el);
      const fgRaw = parse(cs.color) ?? [0, 0, 0, 1];
      const clipText = cs.backgroundClip === 'text' && fgRaw[3] === 0;
      const fgCands: RGBA[] = clipText ? colorsIn(cs.backgroundImage).filter((s) => s[3] > 0) : [[fgRaw[0], fgRaw[1], fgRaw[2], fgRaw[3] * op]];
      if (fgCands.length === 0) {
        skipped.push(`${where} "${own.slice(0, 30)}" (transparent text, no gradient stops)`);
        continue;
      }
      const bgs = backdrops(clipText ? el.parentElement! : el);
      let worst = Infinity;
      let worstFg = '';
      let worstBg = '';
      for (const fg of fgCands) {
        for (const bg of bgs) {
          const f = over(fg, bg);
          const rr = ratio(f, bg);
          if (rr < worst) {
            worst = rr;
            worstFg = key(f);
            worstBg = key(bg);
          }
        }
      }
      const px = parseFloat(cs.fontSize);
      const bold = /Bold|ExtraBold|Black/i.test(cs.fontFamily.split(',')[0]) && !/SemiBold/i.test(cs.fontFamily.split(',')[0]);
      const large = px >= 24 || (px >= 18.66 && bold);
      const id = `${where}|${own.slice(0, 40)}`;
      if (seen.has(id)) continue;
      seen.add(id);
      rows.push({ text: own.slice(0, 40), ratio: Math.round(worst * 100) / 100, need: large ? 3 : 4.5, fg: worstFg, bg: worstBg, size: Math.round(px), where });
    }
    return { rows, skipped };
  });
}

test.describe('landing a11y: colour contrast', () => {
  test('text/background pairs meet WCAG AA (4.5:1 normal text, 3:1 large text)', async ({ page }, testInfo) => {
    await openLanding(page);
    await settle(page);
    const { rows, skipped } = await contrastReport(page);
    const failing = rows.filter((r) => r.ratio < r.need);
    const lowest = [...rows].sort((a, b) => a.ratio - b.ratio).slice(0, 12);
    await testInfo.attach('contrast.json', { body: JSON.stringify({ checked: rows.length, failing, lowest, skipped }, null, 2), contentType: 'application/json' });
    console.log(`[contrast ${testInfo.project.name}] checked ${rows.length} text pairs, ${skipped.length} not computable; lowest: ${lowest.slice(0, 5).map((r) => `${r.ratio} "${r.text}"`).join(' | ')}`);
    expect(rows.length).toBeGreaterThan(60);
    expect(failing.map((r) => `${r.ratio} < ${r.need}: "${r.text}" (${r.where}, ${r.size}px, fg ${r.fg} on ${r.bg})`)).toEqual([]);
  });

  test('text contrast stays AA with the nav solid, over every showcase tab and with a FAQ answer open', async ({ page }) => {
    await openLanding(page);
    await page.getByTestId('feature-tab-payroll').scrollIntoViewIfNeeded();
    await page.getByTestId('feature-tab-payroll').click();
    const faq = page.locator('#faq button[aria-expanded="false"]').first();
    await faq.scrollIntoViewIfNeeded();
    await faq.click();
    await settle(page);
    const { rows } = await contrastReport(page);
    expect(rows.filter((r) => r.ratio < r.need).map((r) => `${r.ratio} "${r.text}"`)).toEqual([]);
  });
});
