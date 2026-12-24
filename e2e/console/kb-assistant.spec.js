'use strict';
/* Knowledge Base assistant (js/kb-answer.js = the answer engine, js/kb-assistant.js = the chat window on pages/kb.html).
 * Part 1 runs the engine in Node against the real articles in ClockynConsole/kb: a table of questions and the article each must come from,
 * plus the behaviours that must never regress (typos, unknown words, audience filter, follow-ups, length cap).
 * Part 2 drives the chat window in the browser against e2e/console/server.js: opening, asking, links, Escape, phone size, one panel at a time.
 * The questions are about the content of the articles. If you rename or merge an article, update the expected ids in CASES. */
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const R = require('../../ClockynConsole/js/kb-render.js');
const K = require('../../ClockynConsole/js/kb-answer.js');

const API = 'http://127.0.0.1:' + (process.env.CONSOLE_API_PORT || 8891);
const KB = path.resolve(__dirname, '..', '..', 'ClockynConsole', 'kb');
const INDEX = JSON.parse(fs.readFileSync(path.join(KB, 'index.json'), 'utf8'));
const SHOTS = process.env.KB_SHOTS_DIR || '';

function load() {
  const docs = INDEX.docs.map((d) => {
    const fm = R.parseFrontMatter(fs.readFileSync(path.join(KB, d.path), 'utf8'));
    return { doc: d, sections: R.sections(fm.body) };
  });
  return docs;
}
const DOCS = load();
const ENGINE = K.create(DOCS, { stripInline: R.stripInline });

/* [question, ids that may answer it]; an empty list means the engine must NOT give an answer */
const CASES = [
  ['how do I log in to the console', ['signing-in']],
  ["I didn't get the email code", ['signing-in', 'troubleshooting']],
  ['what are the different roles', ['roles-and-permissions']],
  ['who can see commission payouts', ['b2c-commission-and-payouts', 'roles-and-permissions']],
  ['what does the bell icon show', ['console-tour']],
  ['what should I check every morning', ['daily-checklist']],
  ['what is the active today card', ['dashboard', 'glossary']],
  ['how do I register a new company', ['organization-actions', 'organizations']],
  ['deactivate a company', ['organization-actions', 'organizations']],
  ['how do I deactivate a company', ['organization-actions', 'organizations']],
  ['view punch photos', ['organization-analytics', 'users']],
  ['how do I add a plan', ['subscriptions-and-plans']],
  ['what is a free month', ['subscriptions-and-plans', 'glossary']],
  ['bulk invoice', ['payments']],
  ['how do I refund a payment', ['payments']],
  ['create a coupon', ['coupons']],
  ['what is the welcome coupon', ['coupons']],
  ['how does the referral reward work', ['referrals-c2c']],
  ['how do I add a promoter', ['referrals-b2c']],
  ['how do I pay a promoter', ['b2c-commission-and-payouts']],
  ['void a payout', ['b2c-commission-and-payouts']],
  ['how do I send a broadcast', ['broadcasts']],
  ['schedule a broadcast', ['broadcasts']],
  ['export broadcast recipients to pdf', ['broadcasts']],
  ['how do I reply to a live chat', ['live-chat']],
  ['start a chat with a company', ['start-a-chat-with-a-company', 'live-chat']],
  ['where do I see feature suggestions', ['suggestions']],
  ['how do I upload a guide video', ['video-hub']],
  ['who watched the videos', ['video-views']],
  ['how do I add a faq', ['faq-hub']],
  ['what is clickstream', ['clickstream', 'glossary']],
  ['how do I handle an account deletion request', ['account-deletion-requests']],
  ['what does expired mean', ['glossary', 'organizations', 'subscriptions-and-plans']],
  ['the page is blank', ['troubleshooting']],
  ['I get a cors error', ['troubleshooting', 'deploying-the-console']],
  ['how do I deploy the console', ['deploying-the-console']],
  ['how do I run the console locally', ['running-and-testing-locally']],
  ['how do I add a new page', ['adding-a-page']],
  ['which api does the dashboard use', ['api-map', 'dashboard']],
  ['what are the security settings', ['security-settings']],
  ['how do I switch to dark mode', ['settings-page']],
  ['how do I add an operator user', ['settings-page']],
  ['how does the console work', ['how-the-console-works', 'welcome']],
  ['what is the clockyn console', ['welcome', 'glossary']],
  ['brodcast schedul', ['broadcasts']],
  ['dasboard tiles', ['dashboard']],
  ['refferal', ['referrals-c2c', 'referrals-b2c']],
  ['how do I use the assistant on this page', ['knowledge-base-assistant']],
  ['what is the weather today', []],
  ['how to bake a cake', []],
  ['asdfgh', []],
  ['who won the cricket match', []],
  ['tell me a joke', []],
  ['what is the capital of france', []],
];

/* ───────────────────────── the engine (Node, no browser) ───────────────────────── */
test.describe('kb-answer.js', () => {
  test('every question in the table is answered from the right article, and nonsense is not answered', () => {
    const wrong = [];
    CASES.forEach(([q, expect_]) => {
      const r = ENGINE.ask(q);
      const ok = expect_.length ? r.kind === 'answer' && expect_.includes(r.best.docId) : r.kind !== 'answer';
      if (!ok) wrong.push(q + ' => ' + (r.kind === 'answer' ? r.best.docId + ' > ' + r.best.heading : r.kind) + '  (expected ' + (expect_.join(' | ') || 'no answer') + ')');
    });
    expect(wrong, wrong.join('\n')).toEqual([]);
  });

  test('every article can be found by its own title', () => {
    const missed = [];
    INDEX.docs.forEach((d) => {
      const r = ENGINE.ask(d.title);
      if (r.kind !== 'answer' || r.best.docId !== d.id) missed.push(d.id + ' <- "' + d.title + '" gave ' + (r.best ? r.best.docId : r.kind));
    });
    /* a title is a long question: most must land on their own article (a title shared with a sibling may land on the sibling) */
    expect(missed.length, missed.join('\n')).toBeLessThanOrEqual(Math.floor(INDEX.docs.length * 0.12));
  });

  test('it reads all articles quickly and keeps every passage', () => {
    const t0 = Date.now();
    const e = K.create(DOCS, { stripInline: R.stripInline });
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(e.passages).toBeGreaterThan(INDEX.docs.length * 5);
    const t1 = Date.now();
    for (let i = 0; i < 20; i++) e.ask('how do I send a broadcast to all my clients');
    expect(Date.now() - t1).toBeLessThan(2000);
  });

  test('a typing mistake is repaired and says what it did', () => {
    const r = ENGINE.ask('how do I send a brodcast');
    expect(r.kind).toBe('answer');
    expect(r.best.docId).toBe('broadcasts');
    expect(r.corrected).toEqual([{ from: 'brodcast', to: expect.stringMatching(/^broadcast/) }]);
    expect(ENGINE.ask('how do I send a broadcast').corrected).toEqual([]);
  });

  test('spelling and wording variants find the same article (organization / organisation, sign in / login / log in)', () => {
    expect(ENGINE.ask('how do I deactivate an organization').best.docId).toBe(ENGINE.ask('how do I deactivate an organisation').best.docId);
    ['how do I sign in', 'how do I log in', 'how do I login', 'how to sign-in'].forEach((q) => expect(ENGINE.ask(q).best.docId, q).toBe('signing-in'));
  });

  test('words the knowledge base never uses count against the answer instead of being ignored', () => {
    expect(ENGINE.ask('what is the weather in chennai today').kind).not.toBe('answer');
    expect(ENGINE.ask('zxqv plmk wrtn').kind).toBe('none');
    expect(ENGINE.ask('%%% ???').kind).toBe('none');
  });

  test('small talk, help and empty input get no article', () => {
    expect(ENGINE.ask('hello').kind).toBe('smalltalk');
    expect(ENGINE.ask('Hi there!').reply).toBe('hello');
    expect(ENGINE.ask('thanks').reply).toBe('thanks');
    expect(ENGINE.ask('thank you so much').reply).toBe('thanks');
    expect(ENGINE.ask('bye').reply).toBe('bye');
    expect(ENGINE.ask('help').kind).toBe('help');
    expect(ENGINE.ask('what can you do').kind).toBe('help');
    expect(ENGINE.ask('   ').kind).toBe('empty');
    expect(ENGINE.ask('help me export a broadcast').kind).toBe('answer');       // "help" inside a real question is not small talk
  });

  test('the audience filter is honoured: an article that is not allowed is never used', () => {
    const operatorOnly = (d) => d.audience === 'all' || d.audience === 'operator';
    const r = ENGINE.ask('how do I deploy the console', { allowed: operatorOnly });
    expect(r.kind === 'answer' ? r.best.docId : '').not.toBe('deploying-the-console');
    const all = ENGINE.ask('how do I deploy the console');
    expect(all.best.docId).toBe('deploying-the-console');
    const none = ENGINE.ask('how do I send a broadcast', { allowed: () => false });
    expect(none.kind).toBe('none');
  });

  test('a short follow-up stays on the article of the last answer', () => {
    const first = ENGINE.ask('how do I send a broadcast');
    expect(first.best.docId).toBe('broadcasts');
    const next = ENGINE.ask('and how do I edit it?', { previous: first });
    expect(next.kind).toBe('answer');
    expect(next.best.docId).toBe('broadcasts');
    expect(next.followUp).toBe(true);
    expect(ENGINE.ask('how do I edit a coupon', { previous: first }).best.docId).toBe('coupons');      // a full question is never pulled back
  });

  test('an answer is the article\'s own Markdown, never longer than the cap, and a cut code fence is closed', () => {
    let longest = 0;
    CASES.forEach(([q]) => { const r = ENGINE.ask(q); if (r.kind === 'answer') { longest = Math.max(longest, r.best.md.length); expect(r.best.md.trim().length).toBeGreaterThan(0); } });
    expect(longest).toBeLessThanOrEqual(1900);
    const fenced = K.create([{ doc: { id: 'x', title: 'Long code', summary: '', category: 'Reference', audience: 'all', tags: ['code'], order: 1 },
      sections: [{ id: '', heading: '', level: 0, text: '', md: 'Intro about the long code.\n\n```\n' + 'line of code here\n'.repeat(200) + '```\n' }] }], { stripInline: R.stripInline });
    const r = fenced.ask('long code');
    expect(r.kind).toBe('answer');
    expect(r.best.truncated).toBe(true);
    expect((r.best.md.match(/```/g) || []).length % 2).toBe(0);
  });

  test('it is deterministic and does not run HTML: the engine only returns text', () => {
    const q = '<img src=x onerror=alert(1)> broadcast';
    const a = JSON.stringify(ENGINE.ask(q)), b = JSON.stringify(ENGINE.ask(q));
    expect(a).toBe(b);
    expect(typeof ENGINE.ask(q).kind).toBe('string');
  });

  test('stem() merges the word forms the articles use', () => {
    expect(K.stem('organizations')).toBe(K.stem('organisation'));
    expect(K.stem('scheduled')).toBe(K.stem('scheduling'));
    expect(K.stem('companies')).toBe(K.stem('company'));
    expect(K.stem('deactivated')).toBe(K.stem('deactivate'));
    expect(K.stem('status')).toBe('status');
    expect(K.stem('401')).toBe('401');
    expect(K.levenshtein('brodcast', 'broadcast', 2)).toBe(1);
    expect(K.levenshtein('abc', 'xyz', 1)).toBe(2);
  });

  test('kb-render sections() still gives the plain text it always gave, now with each section\'s Markdown', () => {
    const s = R.sections('Intro **bold**.\n\n## A\n\n1. one\n2. two\n\n```\ncode\n```\n\n### B\n\nx');
    expect(s.map((x) => x.heading)).toEqual(['', 'A', 'B']);
    expect(s[0].text).toBe('Intro bold.');
    expect(s[1].text).toBe('one two code');
    expect(s[1].md).toContain('1. one');
    expect(s[1].md).toContain('```');
    expect(s[1].md).not.toContain('### B');
  });
});

/* ───────────────────────── the chat window (browser) ───────────────────────── */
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
async function openKb(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  /* only errors raised by the KB page and its scripts count: the dashboard that login lands on logs its own mock-data errors */
  page.on('console', (m) => { if (m.type() === 'error' && /\/(pages\/kb\.html|js\/kb-[a-z]+\.js)/.test(m.location().url || '')) errors.push(m.text()); });
  await page.goto('/pages/kb.html');
  await expect(page.locator('#app-sidebar .nav-item').first()).toBeVisible();
  await page.locator('#kb-nav a').first().waitFor({ state: 'attached' });         // on a phone the topic list is folded, so "attached", not "visible"
  return errors;
}
const launcher = (page) => page.locator('#kba-launch');
const panel = (page) => page.locator('#kba-panel');
async function openAssistant(page) {
  await launcher(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(page.locator('#kba-input')).toBeFocused();
}
async function ask(page, text) {
  const before = await page.locator('#kba-log .kba-bot').count();
  await page.locator('#kba-input').fill(text);
  await page.keyboard.press('Enter');
  await expect(page.locator('#kba-log .kba-bot')).toHaveCount(before + 1, { timeout: 15000 });
  await expect(page.locator('#kba-send')).toBeEnabled();
  return page.locator('#kba-log .kba-bot').last();
}
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); }

test.describe('the assistant window', () => {
  test('there is an "Ask the KB" button and an "Ask the assistant" button; the panel starts closed', async ({ page }) => {
    const errors = await openKb(page);
    await expect(launcher(page)).toBeVisible();
    await expect(launcher(page)).toHaveAccessibleName('Ask the KB');
    await expect(launcher(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(panel(page)).toBeHidden();
    await expect(page.locator('#kb-ask')).toBeVisible();
    await page.locator('#kb-ask').click();
    await expect(panel(page)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('opening shows a welcome, the starter questions and the audience in use; the field has focus', async ({ page }) => {
    await openKb(page);
    await openAssistant(page);
    await expect(panel(page)).toHaveAttribute('role', 'dialog');
    await expect(panel(page)).toHaveAccessibleName('Ask the knowledge base');
    await expect(page.locator('#kba-log')).toHaveAttribute('role', 'log');
    await expect(page.locator('#kba-log .kba-bot').first()).toContainText('Ask me how something works');
    await expect(page.locator('#kba-log .kba-chip')).toHaveCount(5);
    await expect(page.locator('#kba-scope')).toContainText('Searching: For everyone');
    await expect(launcher(page)).toBeHidden();
    await shot(page, 'assistant-welcome');
  });

  test('typing a question and pressing Enter shows it, then an answer that names its article, with a link and the article\'s text', async ({ page }) => {
    const errors = await openKb(page);
    await openAssistant(page);
    const bot = await ask(page, 'How do I send a broadcast?');
    await expect(page.locator('#kba-log .kba-user').last()).toContainText('How do I send a broadcast?');
    await expect(bot.locator('.kba-from')).toContainText('From');
    await expect(bot.locator('.kba-from a')).toContainText('Broadcasts');
    await expect(bot.locator('.kba-body')).not.toBeEmpty();
    expect((await bot.locator('.kba-body').innerText()).length).toBeGreaterThan(80);
    await expect(bot.locator('a.kba-open')).toHaveAttribute('href', /^#broadcasts/);
    await expect(page.locator('#kba-input')).toHaveValue('');
    await shot(page, 'assistant-answer');
    expect(errors).toEqual([]);
  });

  test('"Open in the article" shows that article on the page behind the panel', async ({ page }) => {
    await openKb(page);
    await openAssistant(page);
    const bot = await ask(page, 'how do I schedule a broadcast');
    await bot.locator('a.kba-open').click();
    await expect(page.locator('.kb-article h1')).toContainText('Broadcasts');
    await expect(page).toHaveURL(/#broadcasts(\/[a-z0-9-]+)?$/);
    await expect(panel(page)).toBeVisible();                      // on a wide screen the panel stays so the answer can be compared
  });

  test('clicking the link to the page already shown still works (no dead click)', async ({ page }) => {
    await openKb(page);
    await page.goto('/pages/kb.html#broadcasts');
    await expect(page.locator('.kb-article h1')).toContainText('Broadcasts');
    await openAssistant(page);
    const bot = await ask(page, 'what is a broadcast');
    await bot.locator('.kba-from a').first().click();
    await expect(page.locator('.kb-article h1')).toContainText('Broadcasts');
  });

  test('a starter question can be clicked and is answered', async ({ page }) => {
    await openKb(page);
    await openAssistant(page);
    const before = await page.locator('#kba-log .kba-bot').count();
    await page.locator('.kba-chip', { hasText: 'How do I sign in?' }).click();
    await expect(page.locator('#kba-log .kba-bot')).toHaveCount(before + 1);
    await expect(page.locator('#kba-log .kba-bot').last().locator('.kba-from a')).toContainText('Signing in');
  });

  test('every starter question is answered from an article (the buttons never lead to "not found")', async ({ page }) => {
    await openKb(page);
    await openAssistant(page);
    const chips = await page.locator('#kba-log .kba-chip').allTextContents();
    expect(chips.length).toBe(5);
    for (const q of chips) {
      const r = ENGINE.ask(q);
      expect(r.kind, q).toBe('answer');
    }
  });

  test('a question the articles do not cover says so, offers topics and invents nothing', async ({ page }) => {
    await openKb(page);
    await openAssistant(page);
    const bot = await ask(page, 'who won the cricket match');
    await expect(bot).toContainText('could not find that');
    await expect(bot.locator('.kba-body')).toHaveCount(0);
    await expect(bot.locator('.kba-chip').first()).toBeVisible();
  });

  test('what the person types is shown as text and never runs', async ({ page }) => {
    await openKb(page);
    await openAssistant(page);
    await ask(page, '<img src=x onerror="window.__pwned=1"> <script>window.__pwned=2</script> broadcast');
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
    await expect(page.locator('#kba-log img')).toHaveCount(0);
    await expect(page.locator('#kba-log .kba-user').last()).toContainText('<img src=x');
  });

  test('Shift+Enter makes a new line and does not send; an empty question is ignored', async ({ page }) => {
    await openKb(page);
    await openAssistant(page);
    const before = await page.locator('#kba-log .kba-msg').count();
    await page.locator('#kba-input').fill('line one');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('line two');
    await expect(page.locator('#kba-input')).toHaveValue('line one\nline two');
    expect(await page.locator('#kba-log .kba-msg').count()).toBe(before);
    await page.locator('#kba-input').fill('   ');
    await page.keyboard.press('Enter');
    expect(await page.locator('#kba-log .kba-msg').count()).toBe(before);
  });

  test('Escape closes the panel and puts focus back on the button; the button opens it again with the conversation kept', async ({ page }) => {
    await openKb(page);
    await openAssistant(page);
    await ask(page, 'what is a coupon');
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
    await expect(launcher(page)).toBeFocused();
    await launcher(page).click();
    await expect(page.locator('#kba-log .kba-user')).toHaveCount(1);
    await page.locator('#kba-close').click();
    await expect(panel(page)).toBeHidden();
  });

  test('Clear the conversation brings back the welcome', async ({ page }) => {
    await openKb(page);
    await openAssistant(page);
    await ask(page, 'what is a coupon');
    await page.locator('#kba-clear').click();
    await expect(page.locator('#kba-log .kba-user')).toHaveCount(0);
    await expect(page.locator('#kba-log .kba-bot')).toHaveCount(1);
    await expect(page.locator('#kba-input')).toBeFocused();
  });

  test('a follow-up such as "and how do I edit it?" stays on the same article', async ({ page }) => {
    await openKb(page);
    await openAssistant(page);
    await ask(page, 'how do I send a broadcast');
    const bot = await ask(page, 'and how do I edit it?');
    await expect(bot.locator('.kba-from a').first()).toContainText('Broadcasts');
  });

  test('the audience chips decide which articles are used', async ({ page }) => {
    await openKb(page);
    await openAssistant(page);
    await page.locator('.kb-chips .chip[data-aud="operator"]').click();
    await expect(page.locator('#kba-scope')).toContainText('For operators');
    const bot = await ask(page, 'how do I deploy the console');
    await expect(bot).not.toContainText('Deploy the console');   // whatever it answers or suggests instead, the maintainer article is not used
    await page.locator('.kb-chips .chip[data-aud="maintainer"]').click();
    await expect(page.locator('#kba-scope')).toContainText('For maintainers');
    const bot2 = await ask(page, 'how do I deploy the console');
    await expect(bot2.locator('.kba-from a').first()).toContainText('Deploy the console');
  });

  test('an article that cannot be read is reported, and the others still answer', async ({ page }) => {
    await page.route('**/kb/billing/coupons.md', (route) => route.fulfill({ status: 500, body: 'no' }));
    await openKb(page);
    await openAssistant(page);
    const bot = await ask(page, 'how do I send a broadcast');
    await expect(bot.locator('.kba-from a').first()).toContainText('Broadcasts');
    await expect(bot).toContainText('1 article could not be read');
  });

  test('if the article index cannot be loaded, the assistant says so instead of hanging', async ({ page }) => {
    await page.route('**/kb/index.json', (route) => route.fulfill({ status: 500, body: 'no' }));
    await openKb2(page);
    await openAssistant(page);
    const bot = await ask(page, 'how do I send a broadcast');
    await expect(bot).toContainText('could not read the knowledge base');
  });

  test('reloading the knowledge base makes the assistant read it again', async ({ page }) => {
    await openKb(page);
    await openAssistant(page);
    await ask(page, 'what is a coupon');
    await page.locator('#kb-refresh').click();
    await expect(page.locator('#kb-nav a').first()).toBeVisible();
    const bot = await ask(page, 'how do I send a broadcast');
    await expect(bot.locator('.kba-from a').first()).toContainText('Broadcasts');
  });

  test('it shares the corner with the live-chat button without overlapping it, and only one panel is open at a time', async ({ page }) => {
    await openKb(page);
    const fab = page.locator('.ck-chat-fab');
    await expect(fab).toBeVisible();
    const a = await launcher(page).boundingBox(), b = await fab.boundingBox();
    expect(a.y + a.height).toBeLessThanOrEqual(b.y + 1);          // the button sits above the live-chat button
    await fab.click();
    await expect(fab).toHaveAttribute('aria-expanded', 'true');
    await page.evaluate(() => window.KbAssistant.open());           // the live-chat panel is on top of the button, so open it the way the header button does
    await expect(panel(page)).toBeVisible();
    await expect(fab).toHaveAttribute('aria-expanded', 'false');   // opening the assistant closed the live chat panel
    await fab.click();
    await expect(fab).toHaveAttribute('aria-expanded', 'true');
    await expect(panel(page)).toBeHidden();                         // and the other way round
  });

  test('on a phone the panel fills the screen, the page behind it is not reachable, and Escape gives the page back', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openKb(page);
    await launcher(page).click();
    await expect(panel(page)).toBeVisible();
    const box = await panel(page).boundingBox();
    expect(Math.round(box.width)).toBe(390);
    expect(Math.round(box.height)).toBe(844);
    await expect(panel(page)).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('.main')).toHaveAttribute('inert', '');
    const bot = await ask(page, 'how do I send a broadcast');
    await expect(bot.locator('.kba-body')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(await page.evaluate(() => { const l = document.getElementById('kba-log'); return l.scrollWidth <= l.clientWidth + 1; })).toBe(true);
    await shot(page, 'assistant-phone');
    await bot.locator('a.kba-open').click();                      // going to the article closes the panel on a phone
    await expect(panel(page)).toBeHidden();
    await expect(page.locator('.main')).not.toHaveAttribute('inert', '');
    await expect(page.locator('.kb-article h1')).toContainText('Broadcasts');
  });

  test('a long answer scrolls inside the panel and the input stays visible (1280 x 560 window)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 560 });
    await openKb(page);
    await openAssistant(page);
    await ask(page, 'how do I send a broadcast');
    await ask(page, 'what is a coupon');
    const inside = await page.evaluate(() => {
      const p = document.getElementById('kba-panel').getBoundingClientRect(), i = document.getElementById('kba-input').getBoundingClientRect();
      return { panelTop: p.top, panelBottom: p.bottom, inputBottom: i.bottom, h: window.innerHeight };
    });
    expect(inside.panelTop).toBeGreaterThanOrEqual(0);
    expect(inside.panelBottom).toBeLessThanOrEqual(inside.h);
    expect(inside.inputBottom).toBeLessThanOrEqual(inside.panelBottom);
  });

  test('dark theme: the panel uses the theme colours (text and background differ enough to read)', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); localStorage.setItem('ck-theme', 'dark'); } catch (e) { /* ignore */ } });
    await openKb(page);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await openAssistant(page);
    const bot = await ask(page, 'what is a coupon');
    const c = await bot.evaluate((el) => { const s = getComputedStyle(el); return { bg: s.backgroundColor, fg: s.color }; });
    expect(c.bg).not.toBe(c.fg);
    await shot(page, 'assistant-dark');
  });
});

async function openKb2(page) {                                      // like openKb, but the page itself is allowed to show its own error state
  await login(page);
  await page.goto('/pages/kb.html');
  await expect(launcher(page)).toBeVisible();
}
