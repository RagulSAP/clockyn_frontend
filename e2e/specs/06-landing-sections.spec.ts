/**
 * Landing page, content sections (agent S): How it works, Who it's for, Benefits, Security & privacy (+ "Privacy at a glance"
 * modal), Refer & Earn, FAQ (accordion + Contact modal), Final CTA and the footer. Runs on the desktop and phone projects.
 *
 * BUILD FLAVOURS (env LANDING_FLAVOUR selects what the served build was exported with; default "default"):
 *   default     the plain e2e build: no support / sales e-mail, no store URLs ("Coming soon" store buttons).
 *   configured  e2e build exported with EXPO_PUBLIC_SUPPORT_EMAIL=support@example.com EXPO_PUBLIC_SALES_EMAIL=sales@example.com
 *               EXPO_PUBLIC_ANDROID_STORE_URL=https://play.google.com/store/apps/details?id=com.clockyn.app
 *               EXPO_PUBLIC_IOS_STORE_URL=https://apps.apple.com/app/id0000000000
 *               (into its own E2E_ARTIFACTS folder, run with LANDING_FLAVOUR=configured).
 * Every test states its build in its title: [any], [default] or [configured]. A test for the other flavour is skipped, so
 * a full run needs both builds (run the spec once per flavour).
 */
import type { Locator, Page } from '@playwright/test';

import { expect, test, visit } from '../support';

const FLAVOUR: 'default' | 'configured' = process.env.LANDING_FLAVOUR === 'configured' ? 'configured' : 'default';
const SUPPORT = 'support@example.com';
const SALES = 'sales@example.com';

function needs(flavour: 'default' | 'configured'): void {
  test.skip(FLAVOUR !== flavour, `needs the "${flavour}" build (LANDING_FLAVOUR=${FLAVOUR})`);
}

const SECTIONS: { id: string; testid: string; heading: RegExp }[] = [
  { id: 'how-it-works', testid: 'section-how-it-works', heading: /From sign-up to payday in four steps/ },
  { id: 'who-its-for', testid: 'section-who-its-for', heading: /One app, the right screens for everyone/ },
  { id: 'benefits', testid: 'section-benefits', heading: /Less chasing\. More running your business\./ },
  { id: 'security', testid: 'section-security', heading: /Privacy and security, in plain words/ },
  { id: 'refer', testid: 'section-refer', heading: /Share Clockyn\. You both save\./ },
  { id: 'faq', testid: 'section-faq', heading: /Questions, answered/ },
  { id: 'download', testid: 'section-download', heading: /Start your 1-month free trial/ },
];

async function noHorizontalScroll(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth);
}

async function expectFocusInside(page: Page, selector: string, presses = 8): Promise<void> {
  for (let i = 0; i < presses; i += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate((s) => !!document.activeElement?.closest(s), selector), `Tab #${i + 1} stays inside ${selector}`).toBe(true);
  }
  for (let i = 0; i < presses; i += 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate((s) => !!document.activeElement?.closest(s), selector), `Shift+Tab #${i + 1} stays inside ${selector}`).toBe(true);
  }
}

async function faqButton(page: Page, id: string): Promise<Locator> {
  const btn = page.getByTestId(`faq-${id}`);
  await btn.scrollIntoViewIfNeeded();
  return btn;
}

test.describe('landing content sections', () => {
  test.beforeEach(async ({ page }) => {
    await visit(page, '/');
    await expect(page.getByTestId('landing-page')).toBeVisible();
  });

  test('[any] every section renders with its heading, anchor id and aria-labelledby', async ({ page }) => {
    for (const s of SECTIONS) {
      const section = page.locator(`section#${s.id}`);
      await expect(section, `section #${s.id}`).toHaveCount(1);
      await section.scrollIntoViewIfNeeded();
      await expect(page.getByTestId(s.testid)).toBeVisible();
      const heading = section.getByRole('heading', { level: 2, name: s.heading });
      await expect(heading, `h2 of #${s.id}`).toBeVisible();
      const labelled = await section.getAttribute('aria-labelledby');
      expect(labelled).toBeTruthy();
      await expect(page.locator(`#${labelled}`)).toHaveText(s.heading);
    }
    await expect(page.locator('footer')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  });

  test('[any] How it works: four ordered steps with icon, title and text', async ({ page }) => {
    const list = page.getByTestId('how-it-works-steps');
    await list.scrollIntoViewIfNeeded();
    await expect(list).toHaveJSProperty('tagName', 'OL');
    const steps = list.locator('li.lp-step');
    await expect(steps).toHaveCount(4);
    const titles = ['Create your company', 'Add branches, shifts and staff', 'Staff punch with face and location', 'Approve, pay and report'];
    for (let i = 0; i < 4; i += 1) {
      const step = page.getByTestId(`step-${i + 1}`);
      await step.scrollIntoViewIfNeeded();
      await expect(step.getByRole('heading', { level: 3, name: titles[i] })).toBeVisible();
      await expect(step.locator('svg')).toHaveCount(1);
      await expect(step).toContainText(`Step ${i + 1}`);
      await expect(step).toHaveClass(/lp-in/); // the progressive reveal ran
    }
  });

  test("[any] Who it's for: three role cards, staff card points to the Android / iOS app", async ({ page }) => {
    await page.locator('#who-its-for').scrollIntoViewIfNeeded();
    for (const [id, title] of [
      ['owners', 'Owners & HR'],
      ['managers', 'Managers'],
      ['staff', 'Staff & employees'],
    ]) {
      const card = page.getByTestId(`role-${id}`);
      await card.scrollIntoViewIfNeeded();
      await expect(card.getByRole('heading', { level: 3, name: title })).toBeVisible();
      await expect(card.locator('ul li')).toHaveCount(3);
    }
    const staff = page.getByTestId('role-staff');
    await expect(staff).toContainText('Employees use the Clockyn app on Android or iPhone.');
    await expect(staff.getByTestId('roles-store-android')).toBeVisible();
    await expect(staff.getByTestId('roles-store-ios')).toBeVisible();
    await expect(page.getByTestId('role-owners').getByTestId('roles-store-android')).toHaveCount(0);
    await expect(page.getByTestId('section-who-its-for')).toContainText('The browser is for company admins.');
  });

  test('[any] Benefits: six cards on the light band', async ({ page }) => {
    const section = page.getByTestId('section-benefits');
    await section.scrollIntoViewIfNeeded();
    await expect(section).toHaveClass(/lp-section--light/);
    await expect(section.locator('li .lp-benefit')).toHaveCount(6);
    for (const t of ['Face-verified attendance', 'Location check', 'One-tap approvals', 'Salary sheets made for you', 'Chat and announcements', 'Help when you need it']) {
      await expect(section.getByRole('heading', { level: 3, name: t })).toBeVisible();
    }
    await expect(section).toContainText('Company admins can chat with our support team inside the app');
  });

  test('[any] Security: points, policy link (new tab, safe rel) and delete-account link', async ({ page }) => {
    const section = page.getByTestId('section-security');
    await section.scrollIntoViewIfNeeded();
    await expect(section.locator('ul li')).toHaveCount(6);
    for (const t of ['One-time-code sign-in', 'One device per staff account', 'Location and camera for attendance', 'Face template, for matching only', 'Data removed on request']) {
      await expect(section.getByRole('heading', { level: 3, name: t })).toBeVisible();
    }
    const policy = page.getByTestId('security-privacy-policy');
    await expect(policy).toContainText('Read our Privacy Policy');
    await expect(policy).toHaveAttribute('href', '/privacy_policy.html');
    await expect(policy).toHaveAttribute('target', '_blank');
    expect(await policy.getAttribute('rel')).toMatch(/noopener/);
    expect(await policy.getAttribute('rel')).toMatch(/noreferrer/);
    const del = page.getByTestId('security-delete-account');
    await expect(del).toContainText('How to delete your account');
    await expect(del).toHaveAttribute('href', '/delete-account.html');
    await expect(del).toHaveAttribute('target', '_blank');
    expect(await del.getAttribute('rel')).toMatch(/noopener/);
    expect(await del.getAttribute('rel')).toMatch(/noreferrer/);
  });

  test('[any] the Privacy policy link really opens the policy in a new tab', async ({ page, context }) => {
    await page.getByTestId('security-privacy-policy').scrollIntoViewIfNeeded();
    const [popup] = await Promise.all([context.waitForEvent('page'), page.getByTestId('security-privacy-policy').click()]);
    await popup.waitForLoadState('domcontentloaded');
    expect(new URL(popup.url()).pathname).toBe('/privacy_policy.html');
    await popup.close();
    expect(new URL(page.url()).pathname).toBe('/'); // the landing page stayed
  });

  test('[any] "Privacy at a glance" modal: opens, traps focus, Esc closes, focus returns', async ({ page }) => {
    const opener = page.getByTestId('security-glance');
    await opener.scrollIntoViewIfNeeded();
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Privacy at a glance' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('We do not sell personal information');
    await expect(dialog).toContainText('face template');
    const policy = dialog.getByTestId('privacy-modal-policy');
    await expect(policy).toHaveAttribute('href', '/privacy_policy.html');
    await expect(policy).toHaveAttribute('target', '_blank');
    await expectFocusInside(page, '[role="dialog"]', 14);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test('[any] Refer & Earn banner: discount wording without any price or percentage, CTA scrolls to the download card', async ({ page }) => {
    const section = page.getByTestId('section-refer');
    await section.scrollIntoViewIfNeeded();
    await expect(section).toContainText(/you and your friend both get a discount on eligible plans/i);
    await expect(section).toContainText('1-month free trial');
    const text = (await section.innerText()).replace(/\s+/g, ' ');
    expect(text).not.toMatch(/[%₹$€£]|\bRs\.?\s?\d|\bINR\b|\bprice\b|\bper month\b/i);
    await expect(section.getByTestId('refer-store-android')).toBeVisible();
    await expect(section.getByTestId('refer-store-ios')).toBeVisible();
    await expect(section.getByRole('img', { name: /your referral code, and a discount for you and your friend/ })).toBeVisible();
    await expect(section.locator('img')).toHaveCount(0); // no product capture here: the real Refer screen shows a percentage
    await page.getByTestId('refer-cta').click();
    await expect.poll(() => page.evaluate(() => Math.round(document.getElementById('download')!.getBoundingClientRect().top)), { timeout: 10_000 }).toBeLessThan(160);
  });

  test('[any] FAQ lists the questions in order, one panel open at first', async ({ page }) => {
    const section = page.getByTestId('section-faq');
    await section.scrollIntoViewIfNeeded();
    const buttons = section.locator('button.lp-acc__btn');
    await expect(buttons).toHaveCount(10);
    await expect(buttons.nth(0)).toHaveText(/Is there a free trial\?/);
    await expect(buttons.nth(9)).toHaveText(/Who provides Clockyn\?/);
    await expect(section.getByRole('heading', { level: 3 })).toHaveCount(10);
    await expect(buttons.nth(0)).toHaveAttribute('aria-expanded', 'true');
    await expect(section.locator('button[aria-expanded="true"]')).toHaveCount(1);
    await expect(section).toContainText('Every new company starts with a 1-month free trial');
  });

  test('[any] FAQ accordion (mode "single"): click opens and closes, aria-expanded / aria-controls stay correct', async ({ page }) => {
    const first = await faqButton(page, 'trial');
    const second = await faqButton(page, 'devices');
    const panelOf = async (btn: Locator) => page.locator(`#${await btn.getAttribute('aria-controls')}`);

    await expect(second).toHaveAttribute('aria-expanded', 'false');
    const secondPanel = await panelOf(second);
    await expect(secondPanel).toHaveAttribute('role', 'region');
    await expect(secondPanel).toHaveAttribute('aria-labelledby', (await second.getAttribute('id'))!);
    await expect(secondPanel.getByText('Android phones and iPhones')).toBeHidden();

    await second.click();
    await expect(second).toHaveAttribute('aria-expanded', 'true');
    await expect(secondPanel.getByText('Android phones and iPhones')).toBeVisible();
    // single mode: the previously open panel closed
    await expect(first).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#faq button[aria-expanded="true"]')).toHaveCount(1);

    await second.click();
    await expect(second).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#faq button[aria-expanded="true"]')).toHaveCount(0);
    await expect(secondPanel.getByText('Android phones and iPhones')).toBeHidden();
  });

  test('[any] FAQ accordion keyboard: Enter / Space toggle, arrows, Home and End move focus', async ({ page }) => {
    const ids = ['trial', 'devices', 'employee-app', 'browser', 'plans', 'face-data', 'location', 'delete', 'support', 'provider'];
    const trial = await faqButton(page, 'trial');
    const devices = await faqButton(page, 'devices');
    await devices.focus();
    await page.keyboard.press('Enter');
    await expect(devices).toHaveAttribute('aria-expanded', 'true');
    await expect(trial).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    await expect(devices).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Space');
    await expect(devices).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Space');
    await expect(devices).toHaveAttribute('aria-expanded', 'false');

    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('faq-employee-app')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(devices).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByTestId(`faq-${ids[9]}`)).toBeFocused();
    await page.keyboard.press('ArrowDown'); // wraps
    await expect(trial).toBeFocused();
    await page.keyboard.press('ArrowUp'); // wraps back
    await expect(page.getByTestId(`faq-${ids[9]}`)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(trial).toBeFocused();
    // arrows only move focus, they never open a panel (the first panel was closed by opening and closing "devices")
    await expect(page.locator('#faq button[aria-expanded="true"]')).toHaveCount(0);
  });

  test('[any] FAQ answers: plans (no price), face data, location on iPhone, deletion steps, provider', async ({ page }) => {
    const open = async (id: string) => {
      const btn = await faqButton(page, id);
      if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
      return page.locator(`#${await btn.getAttribute('aria-controls')}`);
    };
    const plans = await open('plans');
    await expect(plans).toContainText('The iPhone app has no purchase screen');
    await expect(plans).toContainText('Clockyn support team');
    expect(await plans.innerText()).not.toMatch(/[%₹$€£]|\bprice\b/i);

    const face = await open('face-data');
    await expect(face).toContainText('mathematical description of a face, not a photo');
    await expect(face).toContainText('used only for matching');
    await expect(face.getByTestId('faq-link-face-data')).toHaveAttribute('href', '/privacy_policy.html');

    const loc = await open('location');
    await expect(loc).toContainText('while the app is open');
    await expect(loc).toContainText('Android only');

    const del = await open('delete');
    await expect(del).toContainText('More options, then Privacy Policy, then tap Request Account Deletion');
    const delLink = del.getByTestId('faq-link-delete');
    await expect(delLink).toHaveAttribute('href', '/delete-account.html');
    await expect(delLink).toHaveAttribute('target', '_blank');
    expect(await delLink.getAttribute('rel')).toMatch(/noopener noreferrer/);

    const support = await open('support');
    await expect(support).toContainText('Live Chat');
    await expect(support).toContainText('Mon to Fri, 10 AM to 6 PM IST');

    const provider = await open('provider');
    await expect(provider).toContainText('AuroCloud Technologies');
  });

  test('[default] no e-mail configured: no "Talk to us" button, FAQ and footer point to in-app Live Chat, no mailto links', async ({ page }) => {
    needs('default');
    await page.locator('#faq').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('faq-contact')).toHaveCount(0);
    await expect(page.getByTestId('section-faq')).toContainText('Company admins can reach our support team through Live Chat in the app.');
    await expect(page.getByTestId('footer-livechat-note')).toContainText('Live Chat in the app');
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
    await expect(page.getByTestId('footer-support')).toHaveCount(0);
    await expect(page.getByTestId('footer-sales')).toHaveCount(0);
    const support = await faqButton(page, 'support');
    await support.click();
    await expect(page.locator(`#${await support.getAttribute('aria-controls')}`)).not.toContainText('write to us at');
  });

  test('[configured] "Talk to us" opens the Contact modal with mailto links, traps focus, Esc closes, focus returns', async ({ page }) => {
    needs('configured');
    const opener = page.getByTestId('faq-contact');
    await opener.scrollIntoViewIfNeeded();
    await expect(opener).toContainText('Talk to us');
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Talk to us' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('contact-support')).toHaveAttribute('href', new RegExp(`^mailto:${SUPPORT}(\\?|$)`));
    await expect(dialog.getByTestId('contact-sales')).toHaveAttribute('href', new RegExp(`^mailto:${SALES}(\\?|$)`));
    await expect(dialog).toContainText(SUPPORT);
    await expect(dialog).toContainText(SALES);
    await expect(dialog).toContainText('Mon to Fri, 10 AM to 6 PM IST');
    await expectFocusInside(page, '[role="dialog"]', 8);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden'); // scroll lock
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    // close button and backdrop also work
    await opener.click();
    await expect(dialog).toBeVisible();
    await page.getByTestId('contact-modal-close').click();
    await expect(dialog).toHaveCount(0);
    await opener.click();
    await page.waitForTimeout(450);
    await page.mouse.click(4, 4);
    await expect(dialog).toHaveCount(0);
  });

  test('[configured] FAQ support answer and footer show the configured addresses', async ({ page }) => {
    needs('configured');
    const support = await faqButton(page, 'support');
    await support.click();
    await expect(page.locator(`#${await support.getAttribute('aria-controls')}`)).toContainText(`write to us at ${SUPPORT}`);
    const footer = page.getByTestId('landing-footer');
    await footer.scrollIntoViewIfNeeded();
    await expect(footer.getByTestId('footer-support')).toHaveAttribute('href', new RegExp(`^mailto:${SUPPORT}`));
    await expect(footer.getByTestId('footer-sales')).toHaveAttribute('href', new RegExp(`^mailto:${SALES}`));
    await expect(footer.getByTestId('footer-livechat-note')).toHaveCount(0);
  });

  test('[configured] store buttons everywhere are real links to the store URLs (new tab, safe rel)', async ({ page }) => {
    needs('configured');
    for (const id of ['roles', 'refer', 'final', 'footer']) {
      for (const [store, host] of [
        ['android', 'play.google.com'],
        ['ios', 'apps.apple.com'],
      ]) {
        const btn = page.getByTestId(`${id}-store-${store}`);
        await btn.scrollIntoViewIfNeeded();
        await expect(btn, `${id} ${store}`).toHaveAttribute('href', new RegExp(`^https://${host.replace('.', '\\.')}/`));
        await expect(btn).toHaveAttribute('target', '_blank');
        expect(await btn.getAttribute('rel')).toMatch(/noopener noreferrer/);
      }
    }
  });

  test('[default] store buttons in the content sections are inert "Coming soon" buttons', async ({ page }) => {
    needs('default');
    for (const id of ['roles', 'refer', 'final', 'footer']) {
      for (const store of ['android', 'ios']) {
        const btn = page.getByTestId(`${id}-store-${store}`);
        await btn.scrollIntoViewIfNeeded();
        await expect(btn, `${id} ${store}`).toHaveAttribute('aria-disabled', 'true');
        await expect(btn).not.toHaveAttribute('href', /.*/);
      }
    }
  });

  test('[any] Final CTA: big card, trial note, store buttons and the real Admin login link', async ({ page }) => {
    const section = page.getByTestId('section-download');
    await section.scrollIntoViewIfNeeded();
    await expect(section.getByRole('heading', { level: 2, name: 'Start your 1-month free trial' })).toBeVisible();
    await expect(section.getByText('Free 1-month trial for every new company.')).toBeVisible();
    await expect(section.getByTestId('final-store-android')).toBeVisible();
    await expect(section.getByTestId('final-store-ios')).toBeVisible();
    const admin = page.getByTestId('final-admin-login');
    await expect(admin).toHaveJSProperty('tagName', 'A');
    await expect(admin).toHaveAttribute('href', '/admin-login');
    await expect(admin).toHaveText('Admin login');
    expect(await admin.getAttribute('data-testid')).not.toBe('portal-admin');
    await admin.click();
    await expect(page.getByTestId('admin-login')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/admin-login');
    await page.getByTestId('auth-back').click();
    await expect(page.getByTestId('landing-page')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
  });

  test('[any] footer: logo, blurb, legal links in new tabs, powered-by, copyright, admin login', async ({ page }) => {
    const footer = page.getByTestId('landing-footer');
    await footer.scrollIntoViewIfNeeded();
    await expect(footer.locator('svg[aria-label="Clockyn logo"]')).toBeVisible();
    await expect(footer).toContainText('Attendance, payroll and team management in one app');
    await expect(footer).toContainText('Powered by AuroCloud Technologies');
    await expect(footer).toContainText(`\u00a9 ${new Date().getFullYear()} Clockyn`);
    const privacy = footer.getByTestId('footer-privacy');
    await expect(privacy).toHaveAttribute('href', '/privacy_policy.html');
    await expect(privacy).toHaveAttribute('target', '_blank');
    expect(await privacy.getAttribute('rel')).toMatch(/noopener noreferrer/);
    const del = footer.getByTestId('footer-delete-account');
    await expect(del).toHaveAttribute('href', '/delete-account.html');
    await expect(del).toHaveAttribute('target', '_blank');
    expect(await del.getAttribute('rel')).toMatch(/noopener noreferrer/);
    await expect(footer.getByTestId('footer-admin-login')).toHaveAttribute('href', '/admin-login');
    await expect(footer.getByRole('navigation', { name: 'Product' })).toBeVisible();
    await expect(footer.getByRole('navigation', { name: 'Legal' })).toBeVisible();
    await expect(footer.getByRole('navigation', { name: 'Contact' })).toBeVisible();
  });

  test('[any] footer product links scroll to their section and "Back to top" returns to the top', async ({ page }) => {
    const footer = page.getByTestId('landing-footer');
    await footer.scrollIntoViewIfNeeded();
    for (const id of ['security', 'faq', 'refer']) {
      await footer.scrollIntoViewIfNeeded();
      await footer.getByTestId(`footer-link-${id}`).click();
      await expect.poll(() => page.evaluate((i) => Math.round(document.getElementById(i)!.getBoundingClientRect().top), id), { timeout: 10_000 }).toBeLessThan(160);
    }
    await footer.scrollIntoViewIfNeeded();
    await footer.getByTestId('footer-top').click();
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 10_000 }).toBeLessThan(10);
  });

  test('[any] honesty: no prices, percentages, competitor names or testimonial claims in the content sections', async ({ page }) => {
    const text = await page.evaluate(() => {
      const ids = ['how-it-works', 'who-its-for', 'benefits', 'security', 'refer', 'faq', 'download'];
      const parts = ids.map((i) => document.getElementById(i)?.textContent ?? '');
      parts.push(document.querySelector('footer')?.textContent ?? '');
      return parts.join(' \n ');
    });
    expect(text).not.toMatch(/[%\u20b9$\u20ac\u00a3]|\bRs\.?\s?\d|\bINR\b|phonepe|fine\s*\/\s*deduction/i);
    expect(text).not.toMatch(/\b(best|fastest|#1|award|rated|trusted by|customers love)\b/i);
    expect(text).not.toMatch(/background (gps )?tracking on (iphone|ios)/i);
  });

  for (const width of [360, 768, 1280]) {
    test(`[any] no horizontal scroll and no clipped content at ${width}px (all sections, modals closed)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.reload();
      await expect(page.getByTestId('landing-page')).toBeVisible();
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y <= height; y += 600) {
        await page.evaluate((top) => window.scrollTo(0, top), y);
        await page.waitForTimeout(50);
      }
      expect(await noHorizontalScroll(page)).toBe(true);
      const overflowing = await page.evaluate(() => {
        const vw = window.innerWidth;
        const bad: string[] = [];
        for (const id of ['how-it-works', 'who-its-for', 'benefits', 'security', 'refer', 'faq', 'download']) {
          for (const el of Array.from(document.getElementById(id)?.querySelectorAll<HTMLElement>('h2, h3, p, a, button, li, article') ?? [])) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) bad.push(`${id}: <${el.tagName.toLowerCase()}> "${(el.textContent ?? '').slice(0, 40)}" ${Math.round(r.left)}..${Math.round(r.right)}`);
          }
        }
        for (const el of Array.from(document.querySelectorAll<HTMLElement>('footer *'))) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) bad.push(`footer: <${el.tagName.toLowerCase()}> ${Math.round(r.left)}..${Math.round(r.right)}`);
        }
        return bad;
      });
      expect(overflowing).toEqual([]);
      // touch targets on phones: the interactive controls of my sections are at least 44px tall
      if (width <= 480) {
        const small = await page.evaluate(() => {
          const bad: string[] = [];
          for (const el of Array.from(document.querySelectorAll<HTMLElement>('#how-it-works a, #who-its-for a, #who-its-for button, #security a, #security button, #refer a, #refer button, #faq button, #download a, #download button'))) {
            const r = el.getBoundingClientRect();
            if (r.height > 0 && r.height < 43.5) bad.push(`${el.getAttribute('data-testid') ?? el.textContent?.slice(0, 30)} h=${Math.round(r.height)}`);
          }
          return bad;
        });
        expect(small).toEqual([]);
      }
    });
  }

  test('[any] scrolling the whole page loads every image', async ({ page }) => {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y <= height; y += 500) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(500);
    const broken = await page.evaluate(() => Array.from(document.images).filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src));
    expect(broken).toEqual([]);
    const missingAlt = await page.evaluate(() => Array.from(document.images).filter((i) => !i.hasAttribute('alt')).map((i) => i.src));
    expect(missingAlt).toEqual([]);
  });

  test('[any] reduced motion: sections are visible without the reveal animation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await expect(page.getByTestId('landing-page')).toBeVisible();
    const hidden = await page.evaluate(() => {
      const out: string[] = [];
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('#how-it-works .lp-reveal, #who-its-for .lp-reveal, #benefits .lp-reveal, #security .lp-reveal, #refer .lp-reveal, #faq .lp-reveal, #download .lp-reveal'))) {
        if (getComputedStyle(el).opacity !== '1') out.push(el.className);
      }
      return out;
    });
    expect(hidden).toEqual([]);
  });
});
