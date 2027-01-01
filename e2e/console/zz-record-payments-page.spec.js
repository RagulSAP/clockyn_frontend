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

test.use({ trace: 'off' });  // prevent Playwright trace from writing .jpeg files into live/ and conflicting with CDP screencast

// ============================= SETTINGS (edit per video) =============================
const START_PAGE = '/pages/payments.html';   // the first screen of the video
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
  test.setTimeout(20 * 60 * 1000);
  const dry = process.env.C18_REHEARSE === '1';
  if (!dry) fs.mkdirSync(OUT);
  const browser = await chromium.launch({ args: BROWSER_ARGS });
  const context = await browser.newContext({ viewport: null, deviceScaleFactor: undefined, baseURL: BASE_URL, colorScheme: 'light', locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const page = await context.newPage();
  await resetMock();
  await setupPage(page);
  const h = makeRecorder(page);
  const { mark, hold, click, type, pick, hover, smoothTo, scrollBy, highlight, unhighlight } = h;   // eslint-disable-line no-unused-vars


  expect(process.env.VIDEO_ALLOW_NET).not.toBe('1');
  expect(await (await page.request.get(BASE_URL+'/js/config.js')).text()).toContain("const API_BASE = '"+API+"'");
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const day=n=>new Date(Date.parse(istToday())+n*86400000).toISOString().slice(0,10);
  const first=istToday().slice(0,8)+'01';
  const prior=new Date(Date.parse(first)-86400000).toISOString().slice(0,10);
  const companies=['Sunrise Textiles','Greenleaf Foods','Harbor Books','Lime Works','Pine Crafts','Bluebird Stores'];
  const plans=['Prime','Core','Elite','Core','Prime','Elite'];
  const amounts=[1752,1156,3516,578,2336,2637];
  const payments=[0,-3,-6,-12,-18,-25,-30,-39,-51,-63,-72,-86,-95,-128,-159,-189,-215,-252,-286,-317,-338].map((offset,i)=>{
    const k=i%companies.length;
    return {payment_id:'pay_demo_'+(1042-i),org_name:companies[k],plan_name:plans[k],amount:amounts[k],status:'PAID',date:day(offset)};
  });
  const orgs=[...companies,'Sage Foods','Rose Books','Maple Cafe','City Florist','Palm Studio'].map((org_name,i)=>({
    org_name,org_id:'DEMO-'+i,sub_status:i<6?'ACTIVE':i<8?'EXPIRED':'FREE_TRIAL',
  }));
  await demoRoutes(page,{
    '/gen-dashboard/me':{name:'Demo Operator',role:'Admin',email:EMAIL},
    '/gen-dashboard/organizations':orgs,
    '/gen-dashboard/recent-payments':payments,
  });
  for(const uri of [
    'https://cdn.sheetjs.com/xlsx-0.20.1/package/dist/xlsx.full.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js'
  ]) await page.route(uri,route=>route.fulfill({path:path.join(WORK,path.basename(uri)),contentType:'application/javascript'}));
  await signIn(h,EMAIL);
  await page.goto(START_PAGE);
  await page.evaluate(()=>document.fonts.ready);
  await hold(1.8);
  expect(await page.evaluate(()=>document.visibilityState)).toBe('visible');
  expect(await page.evaluate(()=>[XLSX.version,jspdf.jsPDF.version,typeof jspdf.jsPDF.API.autoTable])).toEqual(['0.20.1','2.5.1','function']);
  const cfg=JSON.parse(fs.readFileSync(path.join(WORK,'config.json')));
  const timing=JSON.parse(fs.readFileSync(path.join(WORK,'timing.json')));
  const L=s=>page.locator(s);
  const tile=id=>L('.stat-tile').filter({has:L('#s-'+id)});
  const heading=page.getByRole('heading',{name:'Payment Transactions',exact:true});
  const row=L('#payments-tbody tr:not(.state-row)');
  const cell=i=>row.first().locator('td').nth(i);
  const filter=L('#status-filter');
  const search=L('#search-input');
  const dateBar=L('.date-filter-bar');
  const from=L('#date-from'),to=L('#date-to');
  const quick=name=>dateBar.getByRole('button',{name,exact:true});
  const bars=L('#pay-bar-chart .bar-col');
  const ring=L('.donut-container');
  const revenue=L('.chart-card').first();
  const exportMenu=L('#export-menu');
  const exportBtn=L('.export-wrap > button');
  const sum=rows=>rows.reduce((s,r)=>s+r.amount,0);
  const money=amt=>String.fromCharCode(8377)+amt.toLocaleString('en-IN');
  const sunrise=payments.filter(p=>p.org_name==='Sunrise Textiles');
  async function checkRows(rows) {
    await expect(row.locator('.pay-id')).toHaveText(rows.map(r=>r.payment_id));
    await expect(L('#filter-count')).toHaveText(rows.length+' of '+payments.length+' payments');
    await expect(L('#table-count')).toHaveText(rows.length+' records');
    await expect(L('.stat-val')).toHaveText([String(rows.length),money(sum(rows)),'2','0',rows.length?'100%':'0%','3']);
    await expect(L('.donut-legend-count')).toHaveText([String(rows.length),'0','0']);
    if(rows.length) {
      await expect(L('#pay-donut-val')).toHaveText(String(rows.length));
      await expect(L('#pay-donut-svg circle')).toHaveCount(2);
    } else {
      await expect(page.getByText('No payments found',{exact:true})).toBeVisible();
      await expect(L('#pay-donut-svg circle')).toHaveCount(1);
    }
  }
  async function checkChart(rows,months) {
    await expect(bars).toHaveCount(months);
    const now=new Date(istToday());
    const expected=Array.from({length:months},(_,i)=>{
      const period=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-months+i+1,1)).toISOString().slice(0,7);
      return sum(rows.filter(r=>r.date.startsWith(period)));
    });
    const values=await bars.locator('.bar-tooltip').allTextContents();
    expect(values.map(v=>v.split(': ')[1])).toEqual(expected.map(money));
    await expect(L('#chart-revenue-sub')).toContainText(money(expected.reduce((a,b)=>a+b,0)));
  }
  await expect(L('h1')).toHaveText('Payments');
  await expect(L('thead th')).toHaveText(['Payment ID','Organization','Plan','Amount','Status','Date']);
  await expect(L('.stat-label')).toHaveText(['Total Payments','Total Revenue','Pending','Failed','Success Rate','Free Trial']);
  await expect(tile('pending').locator('.stat-sub')).toHaveText('Awaiting + expired trials');
  await expect(filter.locator('option')).toHaveText(['All Status','Paid','Pending','Failed','Created']);
  await expect(row.first().locator('td')).toHaveText(['pay_demo_1042','Sunrise Textiles','Prime',money(1752),'Paid',day(0)]);
  await expect(quick('All')).toBeVisible();
  await checkRows(payments);
  await checkChart(payments,6);
  const clipped=await L('.stat-val,.stat-label,.pay-id,.cell-clip').evaluateAll(els=>els.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent));
  expect(clipped).toEqual([]);
  const targets=[];
  let index=0,began,anchor;
  async function waitFor(sec) {
    if(!dry) await hold(Math.max(0,sec-(Date.now()-began)/1000));
  }
  async function scene(name,action) {
    const scene=cfg.scenes[++index];
    expect(scene.startMark).toBe(name);
    anchor=0;
    began=Date.now();
    mark(name);
    await action();
    expect(anchor).toBe(scene.anchors.length);
    await waitFor((timing.scenes[index+1]?.start ?? timing.total)-timing.scenes[index].start);
    await unhighlight();
  }
  async function center(loc) {
    await smoothTo(loc);
    await hold(0.45);
  }
  async function aim(loc,mode='hover',value,position) {
    const cue=cfg.scenes[index].anchors[anchor++];
    await expect(loc).toBeVisible();
    await waitFor(cue.at-(mode==='hover'?0.25:mode==='pick'?1.45:0.58));
    const box=await loc.boundingBox();
    const pos=position || (mode==='date'?{x:16,y:16}:mode==='pick'?{x:box.width/2,y:box.height/2}:
      {x:box.width-Math.min(13,box.width/3),y:box.height-Math.min(9,box.height/4)});
    const point={x:box.x+pos.x,y:box.y+pos.y};
    const hit=await loc.evaluate((el,p)=>el.contains(document.elementFromPoint(p.x,p.y)),point);
    expect(hit,'Target '+cue.mark+' is not accessible at '+JSON.stringify(point)).toBe(true);
    expect(box.y+box.height,'Bottom edge of '+cue.mark).toBeLessThan(716);
    expect(box.y,'Top edge of '+cue.mark).toBeGreaterThan(3);
    const opts={mark:cue.mark,position:pos,dwell:mode==='hover'?0:260};
    if(mode==='pick') {
      await page.evaluate(label=>{
        const observer=new MutationObserver(()=>{
          const item=[...document.querySelectorAll('#__vmenu [data-k]')].find(e=>e.textContent===label);
          if(item) {window.chosenOption=item.getBoundingClientRect().toJSON();observer.disconnect();}
        });
        window.chosenOption=null;
        observer.observe(document.body,{childList:true});
      },value);
      await pick(loc,value,opts);
      const option=await page.evaluate(()=>window.chosenOption);
      expect(option).not.toBeNull();
      expect(option.bottom).toBeLessThan(714);
      targets.push({mark:cue.mark,box:option,mode,point:{x:option.x+Math.min(option.width/2,80),y:option.y+option.height/2}});
      await expect(loc.locator('option:checked')).toHaveText(value);
      return;
    }
    targets.push({mark:cue.mark,box,point,mode});
    if(mode==='hover') {
      await hover(loc,opts);
      if(value!=='tooltip') await highlight(loc,{pad:2});
    } else if(mode==='click') await click(loc,opts);
    else await type(loc,value,{...opts,delay:mode==='date'?85:120});
  }
  const show=(name,loc)=>scene(name,()=>aim(loc));
  async function searchFor(name,text,rows) {
    await scene(name,async()=>{
      await aim(search,'type',text);
      await expect(search).toHaveValue(text);
      await checkRows(rows);
    });
  }
  async function status(name,label,rows) {
    await scene(name,async()=>{
      const box=await filter.boundingBox();
      if(box.y>459 || box.y<84) await center(filter);
      await aim(filter,'pick',label);
      await checkRows(rows);
      await expect(heading).toBeInViewport({ratio:1});
      if(!rows.length) await expect(L('#payments-tbody .empty-state h3')).toBeInViewport({ratio:1});
    });
  }
  async function enterDate(loc,date) {
    const [yyyy,mm,dd]=date.split('-');
    await aim(loc,'date',mm+dd+yyyy);
    await expect(loc).toHaveValue(date);
  }
  async function dates(a,b) {
    await expect(from).toHaveValue(a);
    await expect(to).toHaveValue(b);
    const matches=payments.filter(r=>(!a||r.date>=a)&&(!b||r.date<=b));
    await checkRows(matches);
    if(a&&b) await expect(L('#chart-revenue-sub')).toContainText(money(sum(matches)));
  }
  async function shortcut(name,label,start,end) {
    await scene(name,async()=>{
      const btn=quick(label);
      await aim(btn,'click');
      await expect(btn).toHaveClass(/active/);
      await dates(start,end);
    });
  }
  async function download(name,label,extension) {
    await scene(name,async()=>{
      const event=page.waitForEvent('download',{timeout:11000});
      await aim(exportMenu.getByRole('button',{name:label,exact:true}),'click');
      const file=await event;
      expect(await file.failure()).toBeNull();
      const filename='Clockyn_Payments_'+new Date().toISOString().slice(0,10)+'.'+extension;
      expect(file.suggestedFilename()).toBe(filename);
      const bytes=fs.readFileSync(await file.path());
      const records=sunrise.map(r=>[r.payment_id,r.org_name,r.plan_name,r.amount,r.status,r.date]);
      if(extension==='xlsx') {
        const reader=require('xlsx');
        const book=reader.read(bytes);
        expect(reader.utils.sheet_to_json(book.Sheets.Sheet1,{header:1})).toEqual([
          ['Payment ID','Organization','Plan','Amount (Rs)','Status','Date'],...records]);
      } else {
        const content=bytes.toString('latin1');
        expect(content.startsWith('%PDF-')).toBe(true);
        expect(content).toContain('Clockyn - Payment Transactions');
        expect(content.match(/pay_demo_\d+/g)).toEqual(sunrise.map(r=>r.payment_id));
        for(const record of records) for(const value of record) expect(content).toContain('('+value+') Tj');
      }
      console.log('Verified filtered file:',filename,records.length,'rows',bytes.length,'bytes');
    });
  }
  if(!dry) await h.start();
  // ===================== FLOW =====================
  await show('sidebar',L('a.nav-item[href="payments.html"]'));
  await show('readonly',L('.page-header > div').first());
  await show('total',tile('total'));
  await show('revenue',tile('revenue'));
  await show('pending',tile('pending'));
  await show('pendingRule',tile('pending').locator('.stat-sub'));
  await show('failed',tile('failed'));
  await show('rate',tile('rate'));
  await show('trial',tile('free'));
  await show('trialRule',L('#s-free'));
  await scene('table',async()=>{
    await center(heading);
    await aim(heading);
  });
  await show('id',cell(0));
  await scene('company',async()=>{
    await aim(cell(1));
    await waitFor(2.65);
    await unhighlight();
    await aim(cell(2));
  });
  await show('amount',cell(3));
  await scene('paidRow',async()=>{
    await aim(cell(4));
    await waitFor(2.45);
    await unhighlight();
    await aim(cell(5));
  });
  await show('why',row.first());
  await show('orders',row.nth(1).locator('td').nth(4));
  await searchFor('findId','1042',[payments[0]]);
  await searchFor('findOrg','Sunrise',sunrise);
  await searchFor('findPlan','Prime',payments.filter(p=>p.plan_name==='Prime'));
  await searchFor('clear','',payments);
  await status('paid','Paid',payments);
  await status('pendingFilter','Pending',[]);
  await show('pendingReason',L('#payments-tbody .empty-state h3'));
  await status('failedFilter','Failed',[]);
  await status('createdFilter','Created',[]);
  await status('allStatus','All Status',payments);
  await scene('dateBar',async()=>{
    await center(dateBar);
    await expect(L('.bulk-invoice-bar')).toBeInViewport({ratio:1});
    await aim(dateBar);
  });
  await scene('range',async()=>{
    await enterDate(from,day(-18));
    await enterDate(to,day(-3));
    await dates(day(-18),day(-3));
    await expect(row).toHaveCount(4);
  });
  await shortcut('week','Last 7D',day(-7),day(0));
  await shortcut('month','Last 30D',day(-30),day(0));
  await shortcut('quarter','Last 90D',day(-90),day(0));
  await shortcut('thisMonth','This Month',prior,day(0));
  console.log('This Month From in India:',await from.inputValue(),'; first of month:',first);
  await scene('correct',async()=>{
    await enterDate(from,first);
    await dates(first,day(0));
  });
  await shortcut('allDates','All','','');
  await scene('chart',async()=>{
    await center(L('.analytics-row'));
    await checkChart(payments,6);
    await aim(revenue.locator('.chart-card-header > div').first());
  });
  await scene('barTip',async()=>{
    const bar=bars.nth(3);
    await aim(bar,'hover','tooltip',{x:35,y:110});
    await expect(bar.locator('.bar-tooltip')).toHaveCSS('opacity','1');
  });
  await scene('year',async()=>{
    await aim(L('#ptab-12m'),'click');
    await checkChart(payments,12);
  });
  await scene('six',async()=>{
    await aim(L('#ptab-6m'),'click');
    await checkChart(payments,6);
  });
  await show('donut',ring);
  await show('legend',L('#pay-donut-legend .donut-legend-item').last());
  await scene('narrow',async()=>{
    await scrollBy(-1500);
    await hold(0.35);
    await aim(search,'type','Sunrise');
    await checkRows(sunrise);
    await checkChart(sunrise,6);
    await expect(ring).toBeInViewport({ratio:1});
  });
  await scene('unchanged',async()=>{
    await aim(tile('total'));
    await waitFor(3.15);
    await unhighlight();
    await aim(tile('free'));
  });
  await scene('export',async()=>{
    await aim(exportBtn,'click');
    await expect(exportMenu).toBeVisible();
    await expect(exportMenu.locator('button')).toHaveText(['Export Excel','Export PDF']);
    await hold(0.4);
  });
  await download('excel','Export Excel','xlsx');
  await scene('reopen',async()=>{
    await expect(exportMenu).toBeHidden();
    await aim(exportBtn,'click');
    await expect(exportMenu).toBeVisible();
    await expect(search).toHaveValue('Sunrise');
    await hold(0.4);
  });
  await download('pdf','Export PDF','pdf');
  await scene('finish',async()=>{
    await expect(exportMenu).toBeVisible();
    await aim(exportBtn,'click');
    await expect(exportMenu).toBeHidden();
    await checkRows(sunrise);
  });
  mark(cfg.endMark);
  expect(index+1).toBe(cfg.scenes.length);
  expect(errors).toEqual([]);
  fs.writeFileSync(path.join(WORK,dry?'rehearsal-targets.json':'targets.json'),JSON.stringify(targets));
  console.log('C18 verified',index+1,'scenes,',targets.length,'targets,',errors.length,'page errors');
  if(h.rec.on) await h.stop();
  await browser.close();
});
