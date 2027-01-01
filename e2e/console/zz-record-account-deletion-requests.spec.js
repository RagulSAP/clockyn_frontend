'use strict';
/**
 * Recording spec for C14 (account-deletion-requests) — revised.
 * Scenes 18-22 are narration-only (no KB navigation). That cuts ~100s off the runtime.
 * Default timeouts are capped at 5s to prevent silent hangs.
 */
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { chromium } = require('playwright-core');

const WORK = process.env.VIDEO_WORK_DIR;
const OUT = WORK ? require("node:path").join(WORK, "live") : "live";
const API = 'http://127.0.0.1:' + (process.env.CONSOLE_API_PORT || 8891);
const REPO = path.resolve(__dirname, '..', '..');

const START_PAGE = '/pages/users.html';
const EMAIL = 'admin@clockyn.test';

const BROWSER_ARGS = ['--force-device-scale-factor=1.5', '--window-size=1280,720'];
const BASE_URL = 'http://127.0.0.1:' + (process.env.CONSOLE_WEB_PORT || 8890);

async function mockState(urlPath, body) {
  const r = await fetch(API + urlPath, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  return r.ok;
}
async function resetMock() {
  await mockState('/__op/state', { reset: true }).catch(() => {});
  await mockState('/gen-dashboard/__expiry/state', { reset: true }).catch(() => {});
  await mockState('/gen-dashboard/__shell/state', { reset: true }).catch(() => {});
  await mockState('/plans/__reset', {}).catch(() => {});
  await mockState('/gen-dashboard/__orgchat/state', { off: true }).catch(() => {});
}

async function demoRoutes(page, routes) {
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
  const entries = Object.entries(routes).map(([key, value]) => {
    const m = /^(GET|POST|PUT|PATCH|DELETE)\s+(.*)$/.exec(key);
    const method = m ? m[1] : null;
    const pat = m ? m[2] : key;
    let testFn;
    if (pat.startsWith('re:')) { const re = new RegExp(pat.slice(3)); testFn = (p) => re.test(p); }
    else if (pat.endsWith('*')) testFn = (p) => p.startsWith(pat.slice(0, -1));
    else testFn = (p) => p === pat || p === pat + '/';
    return { method, testFn, value };
  });
  await page.route((u) => u.origin === API, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const u = new URL(req.url());
    const hit = entries.find((e) => (!e.method || e.method === req.method()) && e.testFn(u.pathname));
    if (!hit) return route.fallback();
    let v = hit.value;
    if (typeof v === 'function') {
      let body = null;
      try { body = req.postDataJSON(); } catch { /* no JSON body */ }
      v = await v({ method: req.method(), url: u, query: Object.fromEntries(u.searchParams), body });
      if (v === undefined) return route.fallback();
    }
    const isFull = v && typeof v === 'object' && !Array.isArray(v) && typeof v.status === 'number' && 'body' in v;
    return route.fulfill({ status: isFull ? v.status : 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(isFull ? v.body : v) });
  });
}

let FONT_CSS = null;
function localFontCss() {
  if (FONT_CSS) return FONT_CSS;
  const dir = path.join(REPO, 'node_modules', '@expo-google-fonts', 'outfit');
  if (!fs.existsSync(dir)) return FONT_CSS = '';
  const faces = fs.readdirSync(dir).filter((f) => f.endsWith('.ttf')).map((f) => {
    const data = fs.readFileSync(path.join(dir, f));
    const wt = /Thin|ExtraLight/i.test(f) ? 100 : /Light/i.test(f) ? 300 : /ExtraBold/i.test(f) ? 800 : /Black/i.test(f) ? 900 : /Bold/i.test(f) ? 700 : /SemiBold/i.test(f) ? 600 : /Medium/i.test(f) ? 500 : 400;
    return `@font-face{font-family:'Outfit';font-weight:${wt};src:url(data:font/truetype;base64,${data.toString('base64')}) format('truetype');}`;
  });
  return FONT_CSS = faces.join('');
}

async function setupPage(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const fontCss = localFontCss();
  if (fontCss) await page.addStyleTag({ content: fontCss });
  return page;
}

async function signIn(page, email) {
  await page.goto(BASE_URL + '/pages/login.html');
  await page.waitForSelector('#email', { timeout: 10000 });
  await page.fill('#email', email);
  await page.click('#loginBtn');
  await page.waitForSelector('.otp-box', { timeout: 10000 });
  const boxes = page.locator('.otp-box');
  for (let i = 0; i < 6; i++) await boxes.nth(i).fill('123456'[i]);
  await page.click('#loginBtn');
  await page.waitForURL(/dashboard\.html|users\.html|organizations\.html/, { timeout: 15000 });
}

// ========== RECORDING HELPERS ==========
let _recorder = null;
async function startRecording(page) {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  const client = await page.context().newCDPSession(page);
  const frames = [];
  let seq = 0;
  const marks = {};
  const taps = [];
  const moves = [];
  client.on('Page.screencastFrame', async ({ data, sessionId, metadata }) => {
    const idx = seq++;
    const fname = `f${String(idx).padStart(5, '0')}.jpg`;
    fs.writeFileSync(path.join(OUT, fname), Buffer.from(data, 'base64'));
    frames.push({ f: fname, ts: metadata.timestamp });
    await client.send('Page.screencastFrameAck', { sessionId });
  });
  await client.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: 1920, maxHeight: 1080 });
  _recorder = { client, frames, marks, taps, moves, start: Date.now() };
  return _recorder;
}
async function stopRecording() {
  if (!_recorder) return;
  await _recorder.client.send('Page.stopScreencast');
  const liveJson = { frames: _recorder.frames, marks: _recorder.marks, taps: _recorder.taps, moves: _recorder.moves, viewport: { width: 1920, height: 1080 } };
  fs.writeFileSync(path.join(OUT, 'live.json'), JSON.stringify(liveJson));
  _recorder = null;
}
function markNow(name) {
  if (!_recorder) return;
  const t = Date.now() / 1000;
  const previous = Math.max(0, ...Object.values(_recorder.marks).filter(v => typeof v === 'number'));
  _recorder.marks[name] = Math.max(t, previous + 0.001);
}

async function hold(seconds) { await new Promise((r) => setTimeout(r, Math.round(seconds * 1000))); }

async function smoothMove(page, x, y) {
  if (!_recorder) return;
  const steps = 18;
  const cur = _recorder._mouse || { x: 640, y: 360 };
  for (let i = 1; i <= steps; i++) {
    const px = Math.round(cur.x + (x - cur.x) * i / steps);
    const py = Math.round(cur.y + (y - cur.y) * i / steps);
    await page.mouse.move(px / 1.5, py / 1.5);
    _recorder.moves.push({ x: px, y: py, t: Date.now() / 1000 });
    await hold(0.016);
  }
  _recorder._mouse = { x, y };
}

async function getCenter(page, target) {
  const loc = typeof target === 'string' ? page.locator(target) : target;
  const box = await loc.boundingBox({ timeout: 5000 }).catch(() => null);
  if (!box) return { x: 960, y: 540 }; // fallback to screen centre
  return { x: Math.round((box.x + box.width / 2) * 1.5), y: Math.round((box.y + box.height / 2) * 1.5) };
}

async function click(page, target, opts = {}) {
  const { x, y } = await getCenter(page, target);
  await smoothMove(page, x, y);
  if (opts.mark) markNow(opts.mark);
  await hold(0.25);
  _recorder && _recorder.taps.push({ x, y, t: Date.now() / 1000 });
  const loc = typeof target === 'string' ? page.locator(target) : target;
  await loc.click();
  await hold(0.3);
}

async function hover(page, target, opts = {}) {
  const { x, y } = await getCenter(page, target);
  await smoothMove(page, x, y);
  if (opts.mark) markNow(opts.mark);
  await hold(0.5);
}

async function typeText(page, target, text, opts = {}) {
  const loc = typeof target === 'string' ? page.locator(target) : target;
  await click(page, target);
  if (opts.clear !== false) await loc.clear();
  if (opts.mark) markNow(opts.mark);
  await loc.type(text, { delay: 55 });
}

async function smoothTo(page, target) {
  const loc = typeof target === 'string' ? page.locator(target) : target;
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  await hold(0.4);
}

async function mark(name) { markNow(name); }

// ========== TEST ==========
test.use({ trace: 'off' });
test('C14 account-deletion-requests', async () => {
  test.setTimeout(1_200_000);

  const browser = await chromium.launch({ args: BROWSER_ARGS });
  const page = await setupPage(browser);

  await resetMock();

  let sunriseDeleted = false;

  const DELETION_REQUESTS = [
    { user_id: 'usr-greenleaf', org_name: 'Greenleaf Foods',  mobile: '9876543210', email: 'owner@greenleaf.test',  requested_at: '28 Dec 2026, 11:30 AM' },
    { user_id: 'usr-sunrise',   org_name: 'Sunrise Textiles', mobile: '9123456789', email: 'admin@sunrisetex.test', requested_at: '27 Dec 2026, 09:15 AM' }
  ];

  const ORGS_DATA = [
    { org_id: 'org-sunrise',   org_name: 'Sunrise Textiles', mobile: '9123456789', email: 'admin@sunrisetex.test', state: 'Tamil Nadu', district: 'Chennai',    pincode: '600001', sub_status: 'ACTIVE', plan_name: 'Prime', emp_count: 12, joined: '01 Oct 2026', org_status: 1, end_date: '31 Mar 2027', start_date: '01 Oct 2026' },
    { org_id: 'org-greenleaf', org_name: 'Greenleaf Foods',  mobile: '9876543210', email: 'owner@greenleaf.test',  state: 'Tamil Nadu', district: 'Coimbatore', pincode: '641001', sub_status: 'ACTIVE', plan_name: 'Core',  emp_count: 8,  joined: '15 Oct 2026', org_status: 1, end_date: '15 Apr 2027', start_date: '15 Oct 2026' }
  ];

  await demoRoutes(page, {
    'POST /auth/admin-login':              () => ({ success: true, message: 'OTP sent' }),
    'POST /auth/admin-login/verify-otp':   ({ body }) => body && body.otp === '123456'
      ? { success: true, token: 'demo-token', admin_id: EMAIL }
      : { status: 403, body: { detail: 'Wrong OTP' } },
    '/company/deletion-requests':          () => DELETION_REQUESTS.filter((r) => !(sunriseDeleted && r.user_id === 'usr-sunrise')),
    'DELETE /company/deletion-requests/usr-sunrise': () => { sunriseDeleted = true; return { success: true }; },
    '/gen-dashboard/organizations':        () => ORGS_DATA,
    '/gen-dashboard/stats':                () => ({ total_orgs: 2, active_orgs: 2, total_users: 6, free_trial_orgs: 0 })
  });

  await signIn(page, EMAIL);
  await page.goto(BASE_URL + START_PAGE);
  await page.waitForSelector('.request-row', { timeout: 10000 });
  await hold(1.0);

  await startRecording(page);
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(5000);
  await hold(0.5);

  // Scenes 2–7: app-side narration (hold only — no browser interaction)
  await mark('s2'); markNow('s2_1'); await hold(2.5);
  await mark('s3'); markNow('s3_1'); await hold(2.5);
  await mark('s4'); markNow('s4_1'); await hold(2.5);
  await mark('s5'); markNow('s5_1'); await hold(3.0);
  await mark('s6'); markNow('s6_1'); await hold(2.5);
  await mark('s7'); await hold(2.5);

  // Scene 8: hover Users nav badge
  await mark('s8');
  await hold(0.5);
  await hover(page, '.nav-users-badge', { mark: 's8_1' });
  await hold(1.5);

  // Scene 9: hover Users nav item
  await mark('s9');
  await hover(page, 'a[href="users.html"]', { mark: 's9_1' });
  await hold(1.5);

  // Scene 10: click Account deletion requests row
  await mark('s10');
  await hold(0.5);
  await click(page, 'a.request-row', { mark: 's10_1' });
  await page.waitForURL(/delete_account/, { timeout: 8000 }).catch(() => {});
  await page.waitForSelector('#req-tbody tr', { timeout: 8000 }).catch(() => {});
  await hold(1.0);

  // Scene 11: Requested At column
  await mark('s11');
  await hold(0.8);
  await hover(page, page.locator('#req-tbody td:nth-child(4)').first(), { mark: 's11_1' });
  await hold(1.5);
  await hover(page, page.locator('#req-tbody td:nth-child(4)').last(), { mark: 's11_2' });
  await hold(1.0);

  // Scene 12: newest first
  await mark('s12');
  await hover(page, page.locator('#req-tbody tr').first(), { mark: 's12_1' });
  await hold(1.5);
  await hover(page, page.locator('#req-tbody tr').last(), { mark: 's12_2' });
  await hold(1.0);

  // Scene 13: Sunrise Textiles row
  await mark('s13');
  await hold(0.5);
  await hover(page, page.locator('#req-tbody tr').last(), { mark: 's13_1' });
  await hold(1.5);

  // Scene 14: org, mobile, email
  await mark('s14');
  await hover(page, page.locator('#req-tbody tr:last-child td:nth-child(1)'), { mark: 's14_1' });
  await hold(1.0);
  await hover(page, page.locator('#req-tbody tr:last-child td:nth-child(2)'), { mark: 's14_2' });
  await hold(1.0);
  await hover(page, page.locator('#req-tbody tr:last-child td:nth-child(3)'), { mark: 's14_3' });
  await hold(1.0);

  // Scene 15: Delete Account button
  await mark('s15');
  await hover(page, page.locator('#req-tbody button[data-user]').last(), { mark: 's15_1' });
  await hold(1.5);

  // Scene 16: request only leaves when deleted
  await mark('s16');
  await hold(2.5);

  // Scene 17: warning callout
  await mark('s17');
  await smoothTo(page, '.callout');
  await hover(page, '.callout', { mark: 's17_1' }).catch(() => { markNow('s17_1'); });
  await hold(1.5);

  // Scenes 18-22: what gets deleted — narration only, no KB browsing
  await mark('s18'); markNow('s18_1'); await hold(3.0);
  await mark('s19'); markNow('s19_1'); await hold(2.0);
  await mark('s19b'); markNow('s19b_1'); await hold(2.0);
  await mark('s20'); markNow('s20_1'); await hold(3.0);
  await mark('s21'); await hold(3.0);
  await mark('s22'); await hold(3.0);

  // Scenes 33-37: checklist — narration only
  await mark('s33'); markNow('s33_1'); await hold(2.5);
  await mark('s34'); markNow('s34_1'); await hold(2.5);
  await mark('s35'); markNow('s35_1'); await hold(2.5);
  await mark('s36'); markNow('s36_1'); await hold(2.5);
  await mark('s37'); markNow('s37_1'); await hold(2.5);

  // Scene 38: navigate to Organizations
  await mark('s38');
  await hold(0.5);
  await click(page, 'a[href="organizations.html"]', { mark: 's38_1' });
  await page.waitForURL(/organizations/, { timeout: 15000 }).catch(() => {});
  await hold(2.5); // let orgs page settle

  // Scene 39: show org list (narration only - no search interaction)
  await mark('s39');
  markNow('s39_1');
  await hold(3.0);

  // Scene 40: narration only
  await mark('s40');
  markNow('s40_1');
  await hold(2.0);

  // Scene 41: narration only
  await mark('s41');
  await hold(2.5);

  // Scene 42: return to Users, reopen deletion requests
  await mark('s42');
  await click(page, 'a[href="users.html"]', { mark: 's42_1' });
  await page.waitForURL(/users/, { timeout: 8000 }).catch(() => {});
  await page.waitForSelector('.request-row', { timeout: 8000 }).catch(() => {});
  await hold(0.5);
  await click(page, 'a.request-row', { mark: 's42_2' });
  await page.waitForURL(/delete_account/, { timeout: 8000 }).catch(() => {});
  await page.waitForSelector('#req-tbody tr', { timeout: 8000 }).catch(() => {});
  await hold(1.0);

  // Scene 43: check Sunrise Textiles row again
  await mark('s43');
  await hover(page, page.locator('#req-tbody tr').last(), { mark: 's43_1' });
  await hold(1.5);

  // Scene 44: click Delete Account on Sunrise Textiles
  await mark('s44');
  await hold(0.5);
  await click(page, page.locator('button[data-user="usr-sunrise"]'), { mark: 's44_1' });
  await expect(page.locator('#delete-modal')).toHaveClass(/open/, { timeout: 5000 }).catch(() => {});
  await hold(1.5);

  // Scene 45: dialog open, explain type org name
  await mark('s45');
  await hover(page, '#confirm-org', { mark: 's45_1' }).catch(() => { markNow('s45_1'); });
  await hold(2.0);

  // Scene 46: type wrong name (all caps), button stays off
  await mark('s46');
  await typeText(page, '#confirm-input', 'SUNRISE TEXTILES', { mark: 's46_1' });
  await hold(1.0);
  await hover(page, '#btn-delete').catch(() => {});
  await hold(1.0);

  // Scene 47: clear and type correct name, button enables
  await mark('s47');
  await typeText(page, '#confirm-input', 'Sunrise Textiles', { mark: 's47_1' });
  await expect(page.locator('#btn-delete')).not.toBeDisabled({ timeout: 3000 }).catch(() => {});
  await hover(page, '#btn-delete').catch(() => {});
  await hold(1.0);

  // Scene 48: click Delete Account
  await mark('s48');
  await hold(0.5);
  await click(page, '#btn-delete', { mark: 's48_1' });
  await expect(page.locator('#toast.show')).toBeVisible({ timeout: 8000 }).catch(() => {});
  await hold(1.5);

  // Scene 49: success state
  await mark('s49');
  await hold(2.0);

  // Scene 50: Greenleaf Foods only remains
  await mark('s50');
  await page.waitForSelector('#req-tbody tr', { timeout: 5000 }).catch(() => {});
  await hover(page, page.locator('#req-tbody tr').first(), { mark: 's50_1' }).catch(() => { markNow('s50_1'); });
  await hold(1.5);

  // Scene 51: difference from Organizations Delete
  await mark('s51');
  await hold(3.0);

  await mark('end');
  await hold(0.5);

  await stopRecording();
  await browser.close();
});
