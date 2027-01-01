'use strict';
/**
 * TEMPORARY recording spec for a Clockyn Console video.
 * Recording spec for C02 (console-tour): the screen tour of the Clockyn Console.
 *
 * It drives the REAL console (ClockynConsole/ served by e2e/console/server.js, API = the operator mock) in a 1280x720 browser window at
 * device scale 1.5, so the CDP screencast frames are 1920x1080 and text stays sharp. It records
 *   live/f00000.jpg ...   screencast frames          live/live.json   frames, clicks ("taps"), hovers ("moves"), named marks, viewport
 * Output folder: $VIDEO_WORK_DIR (set it before running).
 *
 * The example FLOW at the bottom is the dashboard video of config.example.json. Rules that keep a video looking right:
 *  - Act ONLY through click()/type()/pick()/hover()/smoothTo()/scrollBy(): they put the mouse where the pointer must be and tell the video
 *    where to draw it. Never call locator.click() or page.mouse directly inside the flow.
 *  - Take a mark() for every moment config.json refers to (startMark / anchors[].mark / endMark).
 *  - The console has few data-testid: use ids (#email), text (getByText), roles (getByRole) or CSS. Check them in ClockynConsole/pages/<page>.html.
 *  - Demo data for pages the mock does not serve: demoRoutes(page, {...}) below. Never edit the repo's mocks.
 *  - Public sample data only. No real customer names, e-mails, numbers or photos.
 */
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { chromium } = require('playwright-core');   // not the test runner's chromium: that one adds the config's deviceScaleFactor

const WORK = process.env.VIDEO_WORK_DIR;
const OUT = `${WORK}/live`;
const API = 'http://127.0.0.1:' + (process.env.CONSOLE_API_PORT || 8891);
const REPO = path.resolve(__dirname, '..', '..');

// ============================= SETTINGS (edit per video) =============================
const START_PAGE = '/pages/dashboard.html';   // the first screen of the video
const SIGN_IN = 'before';                      // 'before' = sign in before recording starts (most videos). 'on-camera' = record the sign-in itself (video C01)
const STAFF = false;                           // true = sign in as a Staff operator (role 2): super-admin-only buttons are hidden
const EMAIL = STAFF ? 'staff@clockyn.test' : 'admin@clockyn.test';   // the mock maps these two e-mails to role 2 and role 1; the code is 123456

// A 1280x720 window at device scale 1.5: the page lays out like a 1280x720 browser, but the screencast frames are 1920x1080 real pixels (sharp text).
// This has to be done with the browser flags: a viewport / deviceScaleFactor emulation would give 1280x720 frames.
// So the test launches its own Chromium (the fixture browser would add the config's deviceScaleFactor).
const BROWSER_ARGS = ['--force-device-scale-factor=1.5', '--window-size=1280,720'];
const BASE_URL = 'http://127.0.0.1:' + (process.env.CONSOLE_WEB_PORT || 8890);

// ============================= mock control + demo data (do not change) =============================
/** POST a control message to the operator mock, e.g. mockState('/gen-dashboard/__expiry/state', { on: true, today: istToday() }) */
async function mockState(urlPath, body) {
  const r = await fetch(API + urlPath, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  return r.ok;
}
/** every part of the mock back to its start state (the same set the console specs reset) */
async function resetMock() {
  await mockState('/__op/state', { reset: true });                     // login state, referrals, broadcasts
  await mockState('/gen-dashboard/__expiry/state', { reset: true });
  await mockState('/gen-dashboard/__shell/state', { reset: true });
  await mockState('/plans/__reset', {});
  await mockState('/gen-dashboard/__orgchat/state', { off: true });
}
const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });   // the console counts days in India time

/**
 * Your own fake API answers for pages the mock has no data for. Register BEFORE the page loads (right after setupPage()).
 *   await demoRoutes(page, {
 *     '/company/deletion-requests': [ { ... }, { ... } ],                 // exact path, any method (JSON array or object = 200)
 *     'POST /company/delete-account': { status: 200, body: { success: true } },   // choose method and status
 *     '/gen-dashboard/users*': ({ url, query }) => ({ data: [...] }),     // trailing * = prefix; a function gets { method, url, query, body }
 *     're:^/invoice/\\d+$': { ... },                                       // key starting "re:" = regular expression on the path
 *   });
 * A function may return undefined to let the request go on to the real mock. Calls you did not list also go to the mock.
 * Newest demoRoutes() call wins when two keys match. Find the paths and shapes in the page's own JS (fetch(API_BASE + ...)) and in
 * ClockynConsole/kb/maintainers/api-map.md.
 */
async function demoRoutes(page, routes) {
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
  const entries = Object.entries(routes).map(([key, value]) => {
    const m = /^(GET|POST|PUT|PATCH|DELETE)\s+(.*)$/.exec(key);
    const method = m ? m[1] : null;
    const pat = m ? m[2] : key;
    let test;
    if (pat.startsWith('re:')) { const re = new RegExp(pat.slice(3)); test = (p) => re.test(p); }
    else if (pat.endsWith('*')) test = (p) => p.startsWith(pat.slice(0, -1));
    else test = (p) => p === pat || p === pat + '/';
    return { method, test, value };
  });
  await page.route((u) => u.origin === API, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const u = new URL(req.url());
    const hit = entries.find((e) => (!e.method || e.method === req.method()) && e.test(u.pathname));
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

/**
 * Staff operator (role 2) for the "what is hidden from Staff" videos. Role comes from two places the console reads:
 *   localStorage clockyn_admin_role (set from the role_id of the sign-in answer: pages decide super-admin buttons with it) and
 *   GET /gen-dashboard/me -> {name, email, role: 'Admin' | 'Staff'} (top bar label, Settings users panel).
 * This turns both into Staff, whatever e-mail signs in. Call before the sign-in (setupPage does it when STAFF is true).
 */
async function staffOperator(page, { name = 'Demo Staff', email = EMAIL } = {}) {
  await demoRoutes(page, { '/gen-dashboard/me': { name, email, role: 'Staff' } });
  await page.route((u) => u.origin === API && u.pathname === '/auth/admin-login/verify-otp', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const r = await route.fetch();
    let j = {};
    try { j = await r.json(); } catch { /* keep empty */ }
    if (j && j.success) j.role_id = 2;
    return route.fulfill({ response: r, json: j });
  });
}

let FONT_CSS = null;
function localFontCss() {          // the console loads Outfit from Google Fonts: serve the same font from node_modules so recordings are identical online and offline
  if (FONT_CSS) return FONT_CSS;
  const dir = path.join(REPO, 'node_modules', '@expo-google-fonts', 'outfit');
  const faces = [[400, '400Regular'], [500, '500Medium'], [600, '600SemiBold'], [700, '700Bold'], [800, '800ExtraBold']];
  FONT_CSS = faces.map(([w, d]) => {
    const f = path.join(dir, d, `Outfit_${d}.ttf`);
    if (!fs.existsSync(f)) return '';
    return `@font-face{font-family:'Outfit';font-weight:${w};font-style:normal;src:url(data:font/ttf;base64,${fs.readFileSync(f).toString('base64')}) format('truetype')}`;
  }).join('\n');
  return FONT_CSS;
}

/** network hygiene for every recording: Outfit font local, every other outside request answered empty (set VIDEO_ALLOW_NET=1 to let them through, e.g. export libraries) */
async function setupPage(page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    if (/fonts\.googleapis\.com/.test(route.request().url())) return route.fulfill({ status: 200, contentType: 'text/css', body: localFontCss() });
    if (process.env.VIDEO_ALLOW_NET === '1') return route.continue();
    return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
  });
  if (STAFF) await staffOperator(page);
}

function jpegSize(buf) {            // width x height from the JPEG header (to prove the frames are 1920x1080)
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return { w: 0, h: 0 };
}

// ============================= recorder + helpers (do not change) =============================
function makeRecorder(page) {
  const rec = { on: false, frames: [], taps: [], moves: [], marks: {} };
  let cdp = null, n = 0, pos = { x: 640, y: 360 };

  const L = (t) => (typeof t === 'string' ? page.locator(t) : t);          // CSS / #id / text=... string or a Playwright locator
  const now = () => Date.now() / 1000;
  const setMark = (name, t = now()) => {
    const previous = Math.max(0, ...Object.values(rec.marks));
    rec.marks[name] = Math.max(t, previous + 0.001);
  };
  const stableBox = async (loc, tries = 40) => {                            // position AFTER the element stopped moving (scrolls, slide-ins)
    await loc.scrollIntoViewIfNeeded().catch(() => undefined);
    let prev = await loc.boundingBox();
    for (let i = 0; i < tries; i++) {
      await page.waitForTimeout(40);
      const cur = await loc.boundingBox();
      if (prev && cur && Math.abs(cur.x - prev.x) < 0.5 && Math.abs(cur.y - prev.y) < 0.5 && Math.abs(cur.height - prev.height) < 0.5) return cur;
      prev = cur;
    }
    if (!prev) throw new Error('element has no box (not visible?)');
    return prev;
  };
  const centre = (b, o) => (o && o.position ? { x: b.x + o.position.x, y: b.y + o.position.y } : { x: b.x + b.width / 2, y: b.y + b.height / 2 });
  const moveTo = async (p) => {                                              // the REAL mouse travels, so hover effects and tooltips appear
    const d = Math.hypot(p.x - pos.x, p.y - pos.y);
    await page.mouse.move(p.x, p.y, { steps: Math.max(4, Math.min(26, Math.round(d / 40))) });
    pos = p;
  };

  const api = {
    page,
    rec,
    /** start the screencast (1920x1080 frames) */
    async start() {
      cdp = await page.context().newCDPSession(page);
      cdp.on('Page.screencastFrame', (fr) => {
        const f = `f${String(n++).padStart(5, '0')}.jpg`;
        const buf = Buffer.from(fr.data, 'base64');
        fs.writeFileSync(`${OUT}/${f}`, buf);
        const e = { f, ts: (fr.metadata && fr.metadata.timestamp) || now() };
        if (n === 1) Object.assign(e, jpegSize(buf));
        rec.frames.push(e);
        void cdp.send('Page.screencastFrameAck', { sessionId: fr.sessionId }).catch(() => undefined);
      });
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
      await page.waitForTimeout(300);
      rec.on = true;
    },
    async stop() {
      if (!rec.on) return;
      await page.waitForTimeout(200);
      await cdp.send('Page.stopScreencast');
      rec.on = false;
      await page.waitForTimeout(200);
      const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio }));
      fs.writeFileSync(`${OUT}/live.json`, JSON.stringify({ frames: rec.frames, taps: rec.taps, moves: rec.moves, marks: rec.marks, viewport, dpr: viewport.dpr }));
      const f0 = rec.frames[0] || {};
      if (viewport.width !== 1280 || viewport.height !== 720 || f0.w !== 1920 || f0.h !== 1080) throw new Error(`Recording is not 1280x720 at 1.5x (window ${viewport.width}x${viewport.height} @${viewport.dpr}, first frame ${f0.w}x${f0.h}). Is another test.use() overriding the launch options?`);
      console.log(`RECORDED ${rec.frames.length} frames (first frame ${f0.w}x${f0.h}); ${rec.taps.length} clicks; ${rec.moves.length} hovers; marks ${JSON.stringify(rec.marks)}`);
    },

    /** name a moment that config.json refers to (startMark, anchors[].mark, endMark) */
    mark: (name) => setMark(name),
    /** stay still for this many seconds */
    hold: (sec) => page.waitForTimeout(sec * 1000),

    /** move the pointer onto an element and rest there (no click). Use for tooltips, hover states, "look at this".
     *  Options for hover/click/type/pick: { mark: 'name' } takes a mark exactly when the pointer arrives / clicks; { position: {x, y} } aims inside the element;
     *  { dwell: ms } rests before clicking (default 260). */
    async hover(target, o = {}) {
      const loc = L(target).first();
      const b = await stableBox(loc);
      const p = centre(b, o);
      await moveTo(p);
      const t = now();
      if (rec.on) rec.moves.push({ t, x: p.x, y: p.y });
      if (o.mark) setMark(o.mark, t);                                       // mark at the moment the pointer arrives
      if (o.dwell !== 0) await page.waitForTimeout(o.dwell || 250);
    },
    /** click an element: pointer travels there, rests, ripples, clicks. target = '#id' | 'css' | 'text=Label' | page.getByRole('button', { name: 'Save' }) */
    async click(target, o = {}) {
      const loc = L(target).first();
      const b = await stableBox(loc);
      const p = centre(b, o);
      await moveTo(p);
      if (rec.on) rec.moves.push({ t: now(), x: p.x, y: p.y });
      await page.waitForTimeout(o.dwell || 260);
      const t = now();
      if (rec.on) rec.taps.push({ t, x: p.x, y: p.y });
      if (o.mark) setMark(o.mark, t);                                       // mark at the moment of the click
      await loc.click({ position: o.position, timeout: 8000 });
    },
    /** click a text field and type into it like a person (visible typing). clear: false keeps the existing text. */
    async type(target, text, o = {}) {
      await api.click(target, o);
      if (o.clear !== false) await L(target).first().fill('');
      await L(target).first().pressSequentially(text, { delay: o.delay || 55 });
    },
    /**
     * choose an option. Native <select>: the browser's drop-down list is not part of a screencast, so a look-alike list is shown, the pointer
     * clicks the option in it, and the real select is then set (its change handlers run). Custom dropdowns / menus: clicks the trigger, then the option
     * (o.option = locator of the option; default: role option / menuitem / exact text).
     */
    async pick(target, option, o = {}) {
      const loc = L(target).first();
      const isSelect = await loc.evaluate((e) => e.tagName === 'SELECT');
      if (!isSelect) {
        await api.click(loc, o);
        const opt = o.option || page.getByRole('option', { name: option, exact: true }).or(page.getByRole('menuitem', { name: option, exact: true })).or(page.getByText(option, { exact: true }));
        await api.click(opt);
        await page.waitForTimeout(120);
        return;
      }
      const b = await stableBox(loc);
      const p = centre(b, o);
      await moveTo(p);
      if (rec.on) rec.moves.push({ t: now(), x: p.x, y: p.y });
      await page.waitForTimeout(220);
      if (rec.on) rec.taps.push({ t: now(), x: p.x, y: p.y });
      const index = await loc.evaluate((sel, want) => {
        const opts = [...sel.options];
        let i = opts.findIndex((x) => x.textContent.trim() === want);
        if (i < 0) i = opts.findIndex((x) => x.value === want);
        if (i < 0) i = opts.findIndex((x) => x.textContent.trim().toLowerCase().includes(String(want).toLowerCase()));
        if (i < 0) return -1;
        const r = sel.getBoundingClientRect();
        const old = document.getElementById('__vmenu'); if (old) old.remove();
        const m = document.createElement('div');
        m.id = '__vmenu';
        m.style.cssText = `position:fixed;left:${r.left}px;top:${r.bottom + 2}px;min-width:${Math.max(r.width, 160)}px;max-height:300px;overflow:auto;background:#fff;color:#111;border:1px solid #c9c9c9;border-radius:6px;box-shadow:0 8px 24px rgba(0,0,0,.28);padding:4px 0;z-index:2147483647;font:14px/1.5 system-ui,Segoe UI,Arial,sans-serif`;
        opts.forEach((x, k) => {
          const d = document.createElement('div');
          d.textContent = x.textContent.trim();
          d.dataset.k = String(k);
          d.style.cssText = `padding:4px 14px;white-space:nowrap;${k === sel.selectedIndex ? 'background:#e8f0fe;' : ''}`;
          m.appendChild(d);
        });
        document.body.appendChild(m);
        m.querySelector(`[data-k="${i}"]`).scrollIntoView({ block: 'nearest' });
        return i;
      }, option);
      if (index < 0) throw new Error(`pick(): no option "${option}" in ${String(target)}`);
      await page.waitForTimeout(450);                                          // the open list rests for a moment
      const item = page.locator(`#__vmenu [data-k="${index}"]`);
      const ib = await stableBox(item, 12);
      const ip = { x: ib.x + Math.min(ib.width / 2, 80), y: ib.y + ib.height / 2 };
      await moveTo(ip);
      await item.evaluate((e) => { e.style.background = '#1a73e8'; e.style.color = '#fff'; });
      if (rec.on) rec.moves.push({ t: now(), x: ip.x, y: ip.y });
      await page.waitForTimeout(260);
      const tt = now();
      if (rec.on) rec.taps.push({ t: tt, x: ip.x, y: ip.y });
      if (o.mark) setMark(o.mark, tt);
      await page.waitForTimeout(80);
      await page.evaluate(() => { const m = document.getElementById('__vmenu'); if (m) m.remove(); });
      await loc.selectOption({ index });
      await page.waitForTimeout(150);
    },

    /** smooth scroll so the element sits in the middle (a jump looks bad). Returns when the scrolling has stopped. */
    async smoothTo(target, block = 'center') {
      const loc = L(target).first();
      await loc.evaluate((e, b) => e.scrollIntoView({ block: b, behavior: 'smooth' }), block);
      await page.waitForTimeout(150);
      await stableBox(loc, 60);
    },
    /** smooth scroll the main scrolling area by dy pixels (positive = down). Returns when it has stopped. */
    async scrollBy(dy) {
      await page.evaluate((d) => {
        let el = document.elementFromPoint(window.innerWidth * 0.6, window.innerHeight * 0.6);
        while (el && el !== document.body) {
          const s = getComputedStyle(el);
          if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 2) break;
          el = el.parentElement;
        }
        if (!el || el === document.body) el = document.scrollingElement;
        window.__vscroll = el;
        el.scrollBy({ top: d, behavior: 'smooth' });
      }, dy);
      let prev = -1;
      for (let i = 0; i < 80; i++) {
        await page.waitForTimeout(60);
        const cur = await page.evaluate(() => window.__vscroll.scrollTop);
        if (cur === prev) break;
        prev = cur;
      }
    },

    /** draw a ring around an element in the recorded page (follows it, even while the page moves) until unhighlight(). Optional: VIDEO_HIGHLIGHT=0 turns every highlight() off. */
    async highlight(target, o = {}) {
      if (process.env.VIDEO_HIGHLIGHT === '0') return;
      await L(target).first().evaluate((el, pad) => {
        if (window.__vhlStop) window.__vhlStop();
        const d = document.createElement('div');
        d.id = '__vhl';
        d.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;border-radius:12px;box-shadow:0 0 0 3px #fff,0 0 0 6px #0A7A4B,0 0 26px rgba(10,122,75,.5)';
        document.body.appendChild(d);
        let raf = 0, last = '';
        const tick = () => {
          const r = el.getBoundingClientRect();
          const s = `${r.left - pad}|${r.top - pad}|${r.width + 2 * pad}|${r.height + 2 * pad}`;
          if (s !== last) { last = s; d.style.left = r.left - pad + 'px'; d.style.top = r.top - pad + 'px'; d.style.width = r.width + 2 * pad + 'px'; d.style.height = r.height + 2 * pad + 'px'; }
          raf = requestAnimationFrame(tick);
        };
        tick();
        window.__vhlStop = () => { cancelAnimationFrame(raf); d.remove(); window.__vhlStop = null; };
      }, o.pad === undefined ? 8 : o.pad);
      await page.waitForTimeout(150);
    },
    async unhighlight() { await page.evaluate(() => { if (window.__vhlStop) window.__vhlStop(); }); },
  };
  return api;
}

/**
 * The real sign-in: e-mail > Send OTP > six code boxes > Verify OTP. Mock code 123456. Starts on the login page.
 *   before the recording starts:  await signIn(h, EMAIL)                       (quick, no pointer)
 *   on camera (video C01):        await signIn(h, EMAIL, { onCamera: true })   (types and clicks visibly; takes the marks
 *                                  signin_email, signin_sent, signin_code, signin_done for config.json)
 *   { remember: true } ticks "Remember me" first.
 */
async function signIn(h, email, o = {}) {
  const { page } = h;
  if (!/login\.html/.test(page.url())) await page.goto('/pages/login.html');
  if (o.onCamera) {
    await h.type('#email', email);
    h.mark('signin_email');
    if (o.remember) await h.click('.remember-label');
    await h.click('#loginBtn');
    await expect(page.locator('#otpGroup')).toBeVisible();
    h.mark('signin_sent');
    await h.click('.otp-box >> nth=0');
    await page.keyboard.type('123456', { delay: 170 });
    h.mark('signin_code');
    await h.hold(0.4);
    await h.click('#loginBtn');
  } else {
    await page.locator('#email').fill(email);
    if (o.remember) await page.locator('.remember-label').click();
    await page.locator('#loginBtn').click();
    await expect(page.locator('#otpGroup')).toBeVisible();
    await page.locator('.otp-box').first().click();
    await page.keyboard.type('123456');
    await page.locator('#loginBtn').click();
  }
  await page.waitForURL(/dashboard\.html$/);
  if (o.onCamera) h.mark('signin_done');
}

// ============================= the recording =============================
test('record the flow', async () => {
  test.skip(!WORK, 'set VIDEO_WORK_DIR to the work folder');
  test.setTimeout(480_000);
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch({ args: BROWSER_ARGS });
  const context = await browser.newContext({ viewport: null, deviceScaleFactor: undefined, baseURL: BASE_URL, colorScheme: 'light', locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const page = await context.newPage();
  await resetMock();
  await setupPage(page);
  const h = makeRecorder(page);
  const { mark, hold, click, type, pick, hover, smoothTo, scrollBy, highlight, unhighlight } = h;   // eslint-disable-line no-unused-vars

  // -- demo data and mock features for the console tour: operator mock on, shell mock seeded (two chats, 3 deletion requests, 7 suggestions)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await mockState('/gen-dashboard/__expiry/state', { on: true, today: istToday() });
  const SHELL_FULL = { threads: true, deletions: 3, suggestions: 7 };
  await mockState('/gen-dashboard/__shell/state', SHELL_FULL);
  let slowRevenue = false;                          // true = the revenue block answers late (loading bars), false = at once
  let failRevenue = false;                          // true = the revenue block fails (Try again)
  const REVENUE = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    .map((month, i) => ({ month, revenue: [18200, 21500, 19800, 26400, 31200, 28900, 35600, 33100, 39800, 42500, 47300, 52100][i] }));
  await demoRoutes(page, {
    '/gen-dashboard/active-orgs': { data: [
      { org_id: 'o1', org_name: 'Sunrise Textiles', active_count: 42, last_punch_time: '09:12 AM' },
      { org_id: 'o2', org_name: 'Blue Harbour Logistics', active_count: 31, last_punch_time: '09:05 AM' },
      { org_id: 'o3', org_name: 'Greenleaf Foods', active_count: 18, last_punch_time: '08:58 AM' },
    ] },
    '/gen-dashboard/monthly-revenue': async () => {
      if (slowRevenue) await sleep(2800);
      return failRevenue ? { status: 500, body: { detail: 'Server error' } } : REVENUE;
    },
  });

  // -- start state: signed in, Dashboard open, both red badges loaded
  await signIn(h, EMAIL);
  await page.goto(START_PAGE);
  await expect(page.locator('.nav-users-badge')).toBeVisible();
  await expect(page.locator('.nav-suggestion-badge')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1800);

  await h.start();

  // ===================== FLOW: one block per scene of config.json =====================
  const NAV = (href) => `.nav-item[href="${href}"]`;
  const BELL = '.icon-btn[aria-label="Notifications"]';
  const sideScroll = async (top) => {                // smooth scroll of the menu list itself
    await page.evaluate((t) => document.querySelector('.sidebar-nav').scrollTo({ top: t, behavior: 'smooth' }), top);
    await page.waitForTimeout(900);
  };
  const TILE = { x: 150, y: 78 };

  mark('s2_start');                                  // 2: the menu on the left, the top bar across the top
  await hold(1.0);
  await hover('.sidebar-logo', { dwell: 0, position: { x: 120, y: 26 } });
  await hold(2.6);
  await hover('.topbar-title', { dwell: 0 });
  await hold(2.8);

  mark('s3_start');                                  // 3: three groups; Overview holds the Dashboard
  await hover('.nav-section-label >> nth=0', { mark: 's3_a', dwell: 0 });
  await hold(2.6);
  await hover(NAV('dashboard.html'), { mark: 's3_b' });
  await hold(3.4);
  await hover('.nav-section-label >> nth=1', { dwell: 0 });
  await hold(1.6);

  mark('s4_start');                                  // 4: Organizations and Users
  await hover(NAV('organizations.html'), { mark: 's4_a' });
  await hold(3.0);
  await hover(NAV('users.html'), { mark: 's4_b' });
  await hold(3.0);

  mark('s5_start');                                  // 5: Subscriptions, Referrals, Broadcasts
  await hover(NAV('subscriptions.html'), { mark: 's5_a' });
  await hold(2.6);
  await hover(NAV('referrals.html'), { mark: 's5_b' });
  await hold(2.8);
  await hover(NAV('broadcasts.html'), { mark: 's5_c' });
  await hold(2.6);

  mark('s6_start');                                  // 6: Payments, Coupons, Suggestions
  await hover(NAV('payments.html'), { mark: 's6_a' });
  await hold(2.2);
  await hover(NAV('coupons.html'), { mark: 's6_b' });
  await hold(2.0);
  await hover(NAV('suggestions.html'), { mark: 's6_c' });
  await hold(2.6);

  mark('s7_start');                                  // 7: Video Hub, Growth
  await hover(NAV('videos.html'), { mark: 's7_a' });
  await hold(2.8);
  await hover(NAV('growth.html'), { mark: 's7_b' });
  await hold(3.4);

  mark('s8_start');                                  // 8: Clickstream, App versions
  await sideScroll(9999);
  await hover(NAV('clickstream.html'), { mark: 's8_a' });
  await hold(2.6);
  await hover(NAV('app_versions.html'), { mark: 's8_b' });
  await hold(3.0);

  mark('s9_start');                                  // 9: only a super admin can add a version
  await highlight(NAV('app_versions.html'));
  await hold(6.4);
  await unhighlight();

  mark('s10_start');                                 // 10: FAQ Hub, Knowledge Base, Settings
  await hover(NAV('faqs.html'), { mark: 's10_a' });
  await hold(3.0);
  await hover(NAV('kb.html'), { mark: 's10_b' });
  await hold(3.4);
  await hover(NAV('settings.html'), { mark: 's10_c' });
  await hold(2.4);

  mark('s11_start');                                 // 11: the badge on Users
  await sideScroll(0);
  await hover('.nav-users-badge', { mark: 's11_a' });
  await highlight('.nav-users-badge', { pad: 6 });
  await hold(4.8);
  await unhighlight();

  mark('s12_start');                                 // 12: the badge on Suggestions
  await hover('.nav-suggestion-badge', { mark: 's12_a' });
  await highlight('.nav-suggestion-badge', { pad: 6 });
  await hold(5.6);
  await unhighlight();

  mark('s13_start');                                 // 13: your name, e-mail, role, log-out icon
  await hover('.sidebar-footer .user-info', { mark: 's13_a', dwell: 0 });
  await hold(3.6);
  await hover('#sidebar-logout', { mark: 's13_b' });
  await hold(2.8);

  mark('s14_start');                                 // 14: the title (and the menu button on narrow screens)
  await hover('.topbar-title', { mark: 's14_a', dwell: 0 });
  await hold(7.0);

  mark('s15_start');                                 // 15: the Dashboard search box does not filter
  await hover('.topbar-search input', { mark: 's15_a' });
  await hold(6.6);

  mark('s16_start');                                 // 16: Ask KB
  await hover('#kb-ask-top', { mark: 's16_a' });
  await hold(4.4);

  mark('s17_start');                                 // 17: the theme button, dark then light again
  await hold(0.3);
  await click('#theme-toggle', { mark: 's17_a' });
  await hold(1.4);
  await click('#theme-toggle');
  await hold(0.6);

  mark('s18_start');                                 // 18: refresh and the name box
  await hover('#refresh-btn-top', { mark: 's18_a' });
  await hold(3.6);
  await hover('.topbar-user-pill', { mark: 's18_b' });
  await hold(3.4);

  mark('s19_start');                                 // 19: the bell list
  await hold(0.4);
  await click(BELL, { mark: 's19_a' });
  await expect(page.locator('.ck-bell-menu.open')).toBeVisible();
  await hold(7.0);

  mark('s20_start');                                 // 20: the chat count updates by itself, the others on reload
  await hover('.ck-bell-row >> nth=0');
  await hold(2.4);
  await hover('.ck-bell-row >> nth=1');
  await hold(2.4);
  await click(BELL);                                 // close the list
  await hold(0.4);

  mark('s21_start');                                 // 21: nothing waiting = "You're all caught up"
  await mockState('/gen-dashboard/__shell/state', { reset: true });
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  await hold(1.0);
  await click(BELL, { mark: 's21_a' });
  await expect(page.locator('.ck-bell-menu.open')).toBeVisible();
  await hold(3.4);
  await click(BELL);
  await hold(0.4);

  mark('s22_start');                                 // 22: the round chat button with its unread number
  await mockState('/gen-dashboard/__shell/state', SHELL_FULL);
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#ck-chat-fab-badge')).toBeVisible();
  await hold(0.8);
  await hover('#ck-chat-fab', { dwell: 0 });
  await hold(1.0);
  await click('#ck-chat-fab', { mark: 's22_a' });
  await expect(page.locator('#ck-chat-panel.open')).toBeVisible();
  await hold(2.0);

  mark('s23_start');                                 // 23: on every page except Live Chat; Open full page
  await hold(2.6);
  await hover('.ck-chat-full', { mark: 's23_a' });
  await hold(2.8);
  await click('.ck-chat-close');
  await hold(1.0);

  mark('s24_start');                                 // 24: statistic tiles are links
  await hover('.stat-tile >> nth=0', { position: TILE });
  await highlight('.stat-tile >> nth=0');
  await hold(2.2);
  await click('.stat-tile >> nth=0', { mark: 's24_a', position: TILE });
  await unhighlight();
  await page.waitForURL(/organizations\.html/);
  await expect(page.locator('#search-input')).toBeVisible();
  await hold(2.6);

  mark('s25_start');                                 // 25: search box and filters
  await type('#search-input', 'Foods', { mark: 's25_a' });
  await hold(1.8);
  await pick('#status-filter', 'Active', { mark: 's25_b' });
  await hold(2.2);

  mark('s26_start');                                 // 26: nothing matches
  await pick('#status-filter', 'All status');
  await type('#search-input', 'zzzz', { mark: 's26_a' });
  await hold(3.8);

  mark('s27_start');                                 // 27: Export
  await page.locator('#search-input').fill('');
  await hold(0.8);
  await click('button:has-text("Export")', { mark: 's27_a' });
  await hold(3.8);
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.body.click());
  await hold(0.6);

  mark('s28_start');                                 // 28: loading bars, then Try again
  slowRevenue = true; failRevenue = true;
  await click(NAV('dashboard.html'));
  await page.waitForURL(/dashboard\.html/);
  await hold(2.0);
  await smoothTo('#revenue-chart', 'center');
  await expect(page.getByText('Try again')).toBeVisible({ timeout: 8000 });
  mark('s28_a');
  await hold(1.8);
  slowRevenue = false; failRevenue = false;
  await click('text=Try again');
  await hold(1.6);

  mark('s29_start');                                 // 29: a small message at the bottom (Copy link in the Knowledge Base)
  await click(NAV('kb.html'));
  await page.waitForURL(/kb\.html/);
  await expect(page.locator('.kb-card').first()).toBeVisible();
  await hold(0.6);
  await click('.kb-card >> nth=0');
  await expect(page.locator('#kb-copylink')).toBeVisible();
  await hold(0.6);
  await click('#kb-copylink', { mark: 's29_a' });
  await hold(2.6);

  mark('s30_start');                                 // 30: the log-out confirmation box
  await hold(1.4);
  await click('#sidebar-logout', { mark: 's30_a' });
  await expect(page.locator('#logout-cancel')).toBeVisible();
  await hold(3.0);

  mark('s31_start');                                 // 31: dialogs close only with X, Cancel or Escape
  await hold(0.8);
  await click('#logout-modal', { mark: 's31_a', position: { x: 40, y: 40 } });   // a click OUTSIDE the box: nothing happens
  await expect(page.locator('#logout-cancel')).toBeVisible();
  await hold(2.0);
  await click('#logout-cancel', { mark: 's31_b' });
  await hold(1.2);

  mark('s32_start');                                 // 32: phone width: the menu hides behind a button, tables become cards
  await page.evaluate(() => {
    const o = document.createElement('div');
    o.id = '__phone';
    o.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#1d1d1f;display:flex;justify-content:center;align-items:center';
    const f = document.createElement('iframe');
    f.id = '__phoneframe';
    f.src = '/pages/organizations.html';
    f.style.cssText = 'width:390px;height:660px;border:10px solid #000;border-radius:34px;background:#fff';
    o.appendChild(f);
    document.body.appendChild(o);
  });
  const phone = page.frameLocator('#__phoneframe');
  await expect(phone.locator('.hamburger-btn')).toBeVisible();
  await hold(1.6);
  await click(phone.locator('.hamburger-btn'), { mark: 's32_a' });
  await hold(1.4);
  await click(phone.locator('#sidebar-overlay'), { position: { x: 360, y: 300 } });   // the drawer's own backdrop closes the drawer
  await hold(1.0);

  mark('s33_start');                                 // 33: the whole screen
  await page.evaluate(() => { const o = document.getElementById('__phone'); if (o) o.remove(); });
  await hold(1.0);
  await hover('.sidebar-logo', { dwell: 0, position: { x: 120, y: 26 } });
  await hold(5.2);
  mark('s33_end');
  // ===================== end of FLOW =====================

  if (h.rec.on) await h.stop();
  await browser.close();
});
