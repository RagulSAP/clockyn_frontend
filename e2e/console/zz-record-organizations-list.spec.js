'use strict';
/**
 * TEMPORARY recording spec for a Clockyn Console video.
 * Copy to  e2e/console/zz-record-<slug>.spec.js , edit the SETTINGS and the FLOW section, run it (SKILL.md step 4), then DELETE the copy.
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
const START_PAGE = '/pages/organizations.html';   // the first screen of the video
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
  test.setTimeout(1_200_000);
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch({ args: BROWSER_ARGS });
  const context = await browser.newContext({ viewport: null, deviceScaleFactor: undefined, baseURL: BASE_URL, colorScheme: 'light', locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const page = await context.newPage();
  await resetMock();
  await setupPage(page);
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(5000);
  const h = makeRecorder(page);
  const { mark, hold, click, type, pick, hover, smoothTo, scrollBy, highlight, unhighlight } = h;   // eslint-disable-line no-unused-vars

  // -- demo data for the organizations page
  function addDays(ymd, n) {
    const p = ymd.split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)).toISOString().slice(0, 10);
  }
  const tod = istToday();
  const demoOrgs = [
    { org_id: 'o1', org_name: 'Sunrise Textiles', org_address: '12 Mill Road', gst_number: '33ABCDE1234F1Z5', state: 'Tamil Nadu', district: 'Chennai', pincode: '600001', email: 'owner1@example.com', mobile: '9100000001', emp_count: 24, attendance_activity_count: 18, sub_status: 'ACTIVE', plan_name: 'Prime', joined: '15 Jan 2026', start_date: addDays(tod, -335), end_date: addDays(tod, 25), free_trial_end_date: null, free_trial_end: null, payment_status: 'paid', org_status: 1 },
    { org_id: 'o2', org_name: 'Greenleaf Foods', org_address: '8 Park Street', gst_number: '', state: 'Tamil Nadu', district: 'Coimbatore', pincode: '641001', email: 'owner2@example.com', mobile: '9100000002', emp_count: 12, attendance_activity_count: 10, sub_status: 'ACTIVE', plan_name: 'Core', joined: '20 Mar 2026', start_date: addDays(tod, -305), end_date: addDays(tod, 60), free_trial_end_date: null, free_trial_end: null, payment_status: 'paid', org_status: 1 },
    { org_id: 'o3', org_name: 'Metro Hardware', org_address: '5 Main Street', gst_number: '', state: 'Tamil Nadu', district: 'Madurai', pincode: '625001', email: 'owner3@example.com', mobile: '9100000003', emp_count: 6, attendance_activity_count: 0, sub_status: 'FREE_TRIAL', plan_name: 'Free Trial', joined: '01 Dec 2026', start_date: addDays(tod, -10), end_date: addDays(tod, 20), free_trial_end_date: tod, free_trial_end: tod, payment_status: 'unpaid', org_status: 1 },
    { org_id: 'o4', org_name: 'Coastal Traders', org_address: '3 Beach Road', gst_number: '29XYZAB5678G1Z5', state: 'Karnataka', district: 'Mangalore', pincode: '575001', email: 'owner4@example.com', mobile: '9100000004', emp_count: 31, attendance_activity_count: 25, sub_status: 'ACTIVE', plan_name: 'Prime', joined: '05 Feb 2026', start_date: addDays(tod, -360), end_date: addDays(tod, 5), free_trial_end_date: null, free_trial_end: null, payment_status: 'paid', org_status: 1 },
    { org_id: 'o5', org_name: 'Blue Sky Services', org_address: '7 High Street', gst_number: '', state: 'Maharashtra', district: 'Pune', pincode: '411001', email: 'owner5@example.com', mobile: '9100000005', emp_count: 45, attendance_activity_count: 38, sub_status: 'ACTIVE', plan_name: 'Elite', joined: '10 Apr 2026', start_date: addDays(tod, -270), end_date: addDays(tod, 95), free_trial_end_date: null, free_trial_end: null, payment_status: 'paid', org_status: 1 },
    { org_id: 'o6', org_name: 'River Mills', org_address: '2 Factory Lane', gst_number: '', state: 'Tamil Nadu', district: 'Salem', pincode: '636001', email: 'owner6@example.com', mobile: '9100000006', emp_count: 8, attendance_activity_count: 0, sub_status: 'EXPIRED', plan_name: 'Core', joined: '01 Jun 2026', start_date: addDays(tod, -190), end_date: addDays(tod, -10), free_trial_end_date: null, free_trial_end: null, payment_status: 'paid', org_status: 1 },
    { org_id: 'o7', org_name: 'Bright Stars School', org_address: '15 College Road', gst_number: '', state: 'Tamil Nadu', district: 'Chennai', pincode: '600002', email: 'owner7@example.com', mobile: '9100000007', emp_count: 18, attendance_activity_count: 0, sub_status: 'ACTIVE', plan_name: 'Core', joined: '01 Aug 2026', start_date: addDays(tod, -130), end_date: addDays(tod, 235), free_trial_end_date: null, free_trial_end: null, payment_status: 'paid', org_status: 0 },
    { org_id: 'o8', org_name: 'Delta Solutions', org_address: '9 Tech Park', gst_number: '', state: 'Tamil Nadu', district: 'Trichy', pincode: '620001', email: 'owner8@example.com', mobile: '9100000008', emp_count: 15, attendance_activity_count: 12, sub_status: 'ACTIVE', plan_name: 'Prime', joined: '15 Sep 2026', start_date: addDays(tod, -106), end_date: addDays(tod, 259), free_trial_end_date: null, free_trial_end: null, payment_status: 'paid', org_status: 1 },
  ];
  const demoDeleted = [
    { org_id: 'd1', org_name: 'Old Madurai Co', org_address: '5 Old Street', state: 'Tamil Nadu', district: 'Madurai', pincode: '625002', email: 'owner.d1@example.com', mobile: '9200000001', staff_count: 4, sub_status: 'ACTIVE', plan_name: 'Core', plan_end: addDays(tod, 90), total_paid: 11800, payments: 2, joined: '05 Feb 2026', deleted_at: '30 Dec 2026, 10:15', deleted_by: 'admin@clockyn.test' },
    { org_id: 'd2', org_name: 'Pioneer Retail', org_address: '1 Market Road', state: 'Tamil Nadu', district: 'Chennai', pincode: '600003', email: 'pioneer@example.com', mobile: '9200000002', staff_count: 7, sub_status: 'ACTIVE', plan_name: 'Prime', plan_end: addDays(tod, 50), total_paid: 23600, payments: 4, joined: '15 Nov 2026', deleted_at: '15 Dec 2026, 14:30', deleted_by: 'admin@clockyn.test' },
  ];
  await demoRoutes(page, {
    '/gen-dashboard/organizations': demoOrgs,
    '/gen-dashboard/organizations/deleted': demoDeleted,
  });

  // sign in and navigate to the first screen
  await signIn(h, EMAIL);
  await page.goto(START_PAGE);
  await page.waitForFunction(() => document.getElementById('s-total') && document.getElementById('s-total').textContent !== '—', { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1800);

  await h.start();

  // ===================== FLOW: replace from here to the end mark =====================
  const TILE = { x: 150, y: 70 };

  mark('s2_start');  // scene 2: navigate to Organizations
  await hold(1.5);
  await hover('a[href*="organizations.html"]');
  await hold(3.0);

  mark('s3_start');  // scene 3: two tabs
  await smoothTo('#tab-active', 'center');
  await hold(0.5);
  await hover('#tab-active', { dwell: 0.4 });
  await hold(1.5);
  await hover('#tab-deleted', { dwell: 0.4 });
  await hold(3.5);

  mark('s4_start');  // scene 4: Total organizations tile
  await smoothTo('.stat-tile:nth-child(1)', 'center');
  await hover('.stat-tile:nth-child(1)', { dwell: 0, position: TILE });
  await highlight('.stat-tile:nth-child(1)');
  await hold(4.0);
  await unhighlight();

  mark('s5_start');  // scene 5: Active plans + Free trial
  await hover('.stat-tile:nth-child(2)', { dwell: 0, position: TILE });
  await highlight('.stat-tile:nth-child(2)');
  await hold(1.8);
  await hover('.stat-tile:nth-child(3)', { dwell: 0, position: TILE });
  await highlight('.stat-tile:nth-child(3)');
  await hold(3.5);
  await unhighlight();

  mark('s6_start');  // scene 6: Total employees
  await hover('.stat-tile:nth-child(4)', { dwell: 0, position: TILE });
  await highlight('.stat-tile:nth-child(4)');
  await hold(3.0);
  await unhighlight();

  mark('s7_start');  // scene 7: columns Organization, Contact, Location
  await smoothTo('#orgs-tbody tr', 'center');
  await hold(0.8);
  await hover('#orgs-tbody tr:first-child td:nth-child(1)');
  await hold(1.2);
  await hover('#orgs-tbody tr:first-child td:nth-child(2)');
  await hold(1.2);
  await hover('#orgs-tbody tr:first-child td:nth-child(3)');
  await hold(2.5);

  mark('s8_start');  // scene 8: Plan period expiring
  await hover('#orgs-tbody tr:nth-child(4) td:nth-child(7)');
  await highlight('.expiring');
  await hold(4.0);
  await unhighlight();

  mark('s9_start');  // scene 9: Actions
  await hover('#orgs-tbody tr:first-child .actions-cell .chat');
  await hold(1.5);
  await hover('#orgs-tbody tr:first-child .actions-cell .toggle-inactive');
  await hold(1.5);
  await hover('#orgs-tbody tr:first-child .actions-cell .del');
  await hold(2.5);

  mark('s10_start');  // scene 10: hover over a row to show cursor, then hover actions
  await smoothTo('#orgs-tbody tr', 'center');
  await hover('#orgs-tbody tr', { dwell: 0 });
  await hold(2.0);
  await hover('#orgs-tbody tr:first-child .actions-cell', { dwell: 0 });
  await hold(3.5);

  mark('s11_start');  // scene 11: sort by employee count
  await smoothTo('#sort-by', 'center');
  await pick('#sort-by', 'employees');
  await hold(3.0);
  await pick('#sort-by', '');
  await hold(2.5);

  mark('s12_start');  // scene 12: search
  await click('#search-input');
  await page.waitForTimeout(300);
  await type('#search-input', 'Sun');
  await hold(2.5);

  mark('s13_start');  // scene 13: clear search
  await page.locator('#search-input').fill('');
  await page.locator('#search-input').dispatchEvent('input');
  await hold(2.0);

  mark('s14_start');  // scene 14: status filter
  await pick('#status-filter', 'Active');
  await hold(1.2);
  await pick('#status-filter', 'Expired');
  await hold(1.2);
  await pick('#status-filter', '');
  await hold(1.5);

  mark('s15_start');  // scene 15: expiring filter + hint bar
  await pick('#expiry-filter', '7d');
  await page.waitForSelector('#expiry-hint:not([hidden])', { timeout: 5000 }).catch(() => {});
  await hold(2.5);
  await click('#expiry-hint button');
  await page.waitForSelector('#expiry-hint[hidden]', { timeout: 5000 }).catch(() => {});
  await hold(1.5);

  mark('s16_start');  // scene 16: Expired + Expiring returns nothing
  await pick('#status-filter', 'Expired');
  await hold(0.5);
  await pick('#expiry-filter', '30d');
  await hold(3.5);
  await pick('#status-filter', '');
  await pick('#expiry-filter', '');
  await hold(1.0);

  mark('s17_start');  // scene 17: state + district cascade
  await pick('#state-filter', 'Tamil Nadu');
  await hold(1.5);
  await pick('#district-filter', 'Chennai');
  await hold(3.0);

  mark('s18_start');  // scene 18: Refresh clears filters
  await smoothTo('[onclick="loadOrgs()"][title="Refresh"]', 'center');
  await hold(0.4);
  await click('[onclick="loadOrgs()"][title="Refresh"]');
  await page.waitForFunction(() => document.getElementById('s-total') && document.getElementById('s-total').textContent !== '—', { timeout: 5000 }).catch(() => {});
  await hold(3.0);

  mark('s19_start');  // scene 19: sort dropdown
  await smoothTo('#sort-by', 'center');
  await pick('#sort-by', 'attendance');
  await hold(1.5);
  await pick('#sort-by', 'employees');
  await hold(2.0);

  mark('s20_start');  // scene 20: export
  await smoothTo('.export-wrap', 'center');
  await hold(0.4);
  await click('.export-wrap > .btn');
  await hold(1.0);
  await hover('[onclick="doExportExcel()"]');
  await hold(1.5);
  await hover('[onclick="doExportPDF()"]');
  await hold(1.5);
  await click('[onclick="doExportExcel()"]');
  await hold(3.5);

  mark('s21_start');  // scene 21: Deleted tab
  await smoothTo('#tab-deleted', 'center');
  await hold(0.4);
  await click('#tab-deleted');
  await page.waitForSelector('#pane-deleted:not([style*="none"])', { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => { const n = document.getElementById('tab-deleted-n'); return n && n.textContent && n.textContent !== '0'; }, { timeout: 5000 }).catch(() => {});
  await hold(4.0);

  mark('s22_start');  // scene 22: deleted rows + Restore button
  await smoothTo('#deleted-tbody tr', 'center');
  await hold(1.0);
  await hover('#deleted-tbody tr');
  await hold(2.0);
  await hover('#deleted-tbody tr:first-child .act-btn.restore');
  await hold(3.5);

  mark('s23_start');  // scene 23: Deactivate vs Soft delete difference
  await hold(5.5);

  mark('s24_start');  // scene 24: return to Organizations tab
  await click('#tab-active');
  await page.waitForSelector('#pane-active:not([style*="none"])', { timeout: 5000 }).catch(() => {});
  await hold(3.0);
  mark('s24_end');
  // ===================== end of FLOW =====================

  if (h.rec.on) await h.stop();
  await browser.close();
});
