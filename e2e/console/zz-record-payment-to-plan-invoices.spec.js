'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { chromium } = require('playwright-core');

const WORK = process.env.VIDEO_WORK_DIR;
const OUT = `${WORK}/live`;
const API = 'http://127.0.0.1:' + (process.env.CONSOLE_API_PORT || 8891);
const REPO = path.resolve(__dirname, '..', '..');

test.use({ trace: 'off' });

const START_PAGE = '/pages/payments.html';
const SIGN_IN = 'before';
const STAFF = false;
const EMAIL = STAFF ? 'staff@clockyn.test' : 'admin@clockyn.test';

const BROWSER_ARGS = ['--force-device-scale-factor=1.5', '--window-size=1280,720'];
const BASE_URL = 'http://127.0.0.1:' + (process.env.CONSOLE_WEB_PORT || 8890);

async function mockState(urlPath, body) {
  const r = await fetch(API + urlPath, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  return r.ok;
}
async function resetMock() {
  await mockState('/__op/state', { reset: true });
  await mockState('/gen-dashboard/__expiry/state', { reset: true });
  await mockState('/gen-dashboard/__shell/state', { reset: true });
  await mockState('/plans/__reset', {});
  await mockState('/gen-dashboard/__orgchat/state', { off: true });
}
const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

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
    return { method, test: testFn, value };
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

let FONT_CSS = null;
function localFontCss() {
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

async function setupPage(page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    if (/fonts\.googleapis\.com/.test(route.request().url())) return route.fulfill({ status: 200, contentType: 'text/css', body: localFontCss() });
    return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
  });
}

function jpegSize(buf) {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return { w: 0, h: 0 };
}

function makeRecorder(page) {
  const rec = { on: false, frames: [], taps: [], moves: [], marks: {} };
  let cdp = null, n = 0, pos = { x: 640, y: 360 };

  const L = (t) => (typeof t === 'string' ? page.locator(t) : t);
  const now = () => Date.now() / 1000;
  const setMark = (name, t = now()) => {
    const previous = Math.max(0, ...Object.values(rec.marks));
    rec.marks[name] = Math.max(t, previous + 0.001);
  };
  const stableBox = async (loc, tries = 40) => {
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
  const moveTo = async (p) => {
    const d = Math.hypot(p.x - pos.x, p.y - pos.y);
    await page.mouse.move(p.x, p.y, { steps: Math.max(4, Math.min(26, Math.round(d / 40))) });
    pos = p;
  };

  const api = {
    page, rec,
    async start() {
      cdp = await page.context().newCDPSession(page);
      cdp.on('Page.screencastFrame', (fr) => {
        try {
          const f = `f${String(n++).padStart(5, '0')}.jpg`;
          const buf = Buffer.from(fr.data, 'base64');
          fs.writeFileSync(path.join(OUT, f), buf);
          const e = { f, ts: (fr.metadata && fr.metadata.timestamp) || now() };
          if (n === 1) Object.assign(e, jpegSize(buf));
          rec.frames.push(e);
          void cdp.send('Page.screencastFrameAck', { sessionId: fr.sessionId }).catch(() => undefined);
        } catch (err) { /* frame write error — skip */ }
      });
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
      await page.waitForTimeout(300);
      rec.on = true;
    },
    async stop() {
      if (!rec.on) return;
      await page.waitForTimeout(200);
      try { await cdp.send('Page.stopScreencast'); } catch { /* ignore */ }
      rec.on = false;
      await page.waitForTimeout(200);
      const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio }));
      fs.writeFileSync(path.join(OUT, 'live.json'), JSON.stringify({ frames: rec.frames, taps: rec.taps, moves: rec.moves, marks: rec.marks, viewport, dpr: viewport.dpr }));
      const f0 = rec.frames[0] || {};
      if (viewport.width !== 1280 || viewport.height !== 720 || f0.w !== 1920 || f0.h !== 1080) {
        throw new Error(`Recording is not 1280x720 at 1.5x (window ${viewport.width}x${viewport.height} @${viewport.dpr}, first frame ${f0.w}x${f0.h})`);
      }
      console.log(`RECORDED ${rec.frames.length} frames; ${rec.taps.length} clicks; marks ${JSON.stringify(rec.marks)}`);
    },
    mark: (name) => setMark(name),
    hold: (sec) => page.waitForTimeout(sec * 1000),
    async hover(target, o = {}) {
      const loc = L(target).first();
      const b = await stableBox(loc);
      const p = centre(b, o);
      await moveTo(p);
      const t = now();
      if (rec.on) rec.moves.push({ t, x: p.x, y: p.y });
      if (o.mark) setMark(o.mark, t);
      if (o.dwell !== 0) await page.waitForTimeout(o.dwell || 250);
    },
    async click(target, o = {}) {
      const loc = L(target).first();
      const b = await stableBox(loc);
      const p = centre(b, o);
      await moveTo(p);
      if (rec.on) rec.moves.push({ t: now(), x: p.x, y: p.y });
      await page.waitForTimeout(o.dwell || 260);
      const t = now();
      if (rec.on) rec.taps.push({ t, x: p.x, y: p.y });
      if (o.mark) setMark(o.mark, t);
      await loc.click({ position: o.position, timeout: 8000 });
    },
    async type(target, text, o = {}) {
      await api.click(target, o);
      if (o.clear !== false) await L(target).first().fill('');
      await L(target).first().pressSequentially(text, { delay: o.delay || 55 });
    },
    async pick(target, option, o = {}) {
      const loc = L(target).first();
      const isSelect = await loc.evaluate((e) => e.tagName === 'SELECT');
      if (!isSelect) {
        await api.click(loc, o);
        const opt = page.getByRole('option', { name: option, exact: true }).or(page.getByRole('menuitem', { name: option, exact: true })).or(page.getByText(option, { exact: true }));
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
      await page.waitForTimeout(450);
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
    async smoothTo(target, block = 'center') {
      const loc = L(target).first();
      await loc.evaluate((e, b) => e.scrollIntoView({ block: b, behavior: 'smooth' }), block);
      await page.waitForTimeout(150);
      await stableBox(loc, 60);
    },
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

async function signIn(h, email) {
  const { page } = h;
  if (!/login\.html/.test(page.url())) await page.goto('/pages/login.html');
  await page.locator('#email').fill(email);
  await page.locator('#loginBtn').click();
  await expect(page.locator('#otpGroup')).toBeVisible({ timeout: 8000 });
  await page.locator('.otp-box').first().click();
  await page.keyboard.type('123456');
  await page.locator('#loginBtn').click();
  await page.waitForURL(/dashboard\.html$/, { timeout: 15000 });
}

// ============================= the recording =============================
test('record the flow', async () => {
  test.skip(!WORK, 'set VIDEO_WORK_DIR to the work folder');
  test.setTimeout(20 * 60 * 1000);

  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: BROWSER_ARGS });
  const context = await browser.newContext({ viewport: null, deviceScaleFactor: undefined, baseURL: BASE_URL, colorScheme: 'light', locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const page = await context.newPage();
  await resetMock();
  await setupPage(page);
  const h = makeRecorder(page);
  const { mark, hold, click, type, pick, hover, smoothTo, scrollBy, highlight, unhighlight } = h;

  // ---- demo data ----
  const day = (n) => new Date(Date.parse(istToday()) + n * 86400000).toISOString().slice(0, 10);
  const companies = ['Sunrise Textiles', 'Greenleaf Foods', 'Harbor Books', 'Lime Works', 'Pine Crafts', 'Bluebird Stores'];
  const plans = ['Prime', 'Core', 'Elite', 'Core', 'Prime', 'Elite'];
  const amounts = [1752, 1156, 3516, 578, 2336, 2637];
  const payments = [0, -3, -6, -12, -18, -25, -30, -39, -51, -63, -72, -86, -95, -128, -159, -189, -215, -252, -286, -317].map((offset, i) => {
    const k = i % companies.length;
    return { payment_id: 'pay_demo_' + (1042 - i), org_name: companies[k], plan_name: plans[k], amount: amounts[k], status: 'PAID', date: day(offset) };
  });
  const orgs = [...companies, 'Sage Foods', 'Rose Books', 'Maple Cafe'].map((org_name, i) => ({
    org_name, org_id: 'DEMO-' + i, sub_status: i < 6 ? 'ACTIVE' : i < 7 ? 'EXPIRED' : 'FREE_TRIAL',
  }));

  // bulk invoice returns a demo ZIP blob (200 = success path)
  const demoZipBytes = Buffer.from('PK\x05\x06' + '\x00'.repeat(18)); // minimal ZIP end-of-central-directory marker

  await demoRoutes(page, {
    '/gen-dashboard/me': { name: 'Demo Operator', role: 'Admin', email: EMAIL },
    '/gen-dashboard/organizations': orgs,
    '/gen-dashboard/recent-payments': payments,
  });

  // serve export libs from local copies (same as C18)
  for (const uri of [
    'https://cdn.sheetjs.com/xlsx-0.20.1/package/dist/xlsx.full.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js',
  ]) {
    const local = path.join(path.dirname(WORK), 'payments-page', path.basename(uri));
    if (fs.existsSync(local)) await page.route(uri, (route) => route.fulfill({ path: local, contentType: 'application/javascript' }));
    else await page.route(uri, (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.XLSX={version:"0.20.1",read:()=>({}),utils:{sheet_to_json:()=>[]}};window.jspdf={jsPDF:function(){this.autoTable=()=>{};this.save=()=>{};this.text=()=>{};this.addPage=()=>{};},};jspdf.jsPDF.version="2.5.1";jspdf.jsPDF.API={autoTable:()=>{}};' }));
  }

  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await signIn(h, EMAIL);
  await page.goto(START_PAGE);
  await page.evaluate(() => document.fonts.ready);
  await hold(1.5);

  await expect(page.locator('h1')).toHaveText('Payments');
  await expect(page.locator('#bi-download-btn')).toBeDisabled();

  await h.start();
  await hold(0.5);

  // scene 0 - title card (no startMark, just hold)
  await hold(5.5);

  // scene 1 - sidebar
  mark('sidebar');
  await hover(page.getByRole('link', { name: 'Payments', exact: true }), { mark: 'sidebar_0' });
  await highlight(page.getByRole('link', { name: 'Payments', exact: true }));
  await hold(4.0);
  await unhighlight();

  // scene 2 - readonly
  mark('readonly');
  await hover(page.locator('.page-desc, .page-subtitle, p').first(), { mark: 'readonly_0' });
  await hold(4.0);

  // scene 3 - total tile
  mark('total');
  await smoothTo(page.locator('#s-total').first());
  await hover(page.locator('#s-total').first(), { mark: 'total_0' });
  await highlight(page.locator('.stat-tile').filter({ has: page.locator('#s-total') }));
  await hold(4.5);
  await unhighlight();

  // scene 4 - revenue
  mark('revenue');
  await hover(page.locator('#s-revenue').first(), { mark: 'revenue_0' });
  await highlight(page.locator('.stat-tile').filter({ has: page.locator('#s-revenue') }));
  await hold(4.0);
  await unhighlight();

  // scene 5 - paid+failed
  mark('paid');
  await hover(page.locator('.stat-tile').nth(2), { mark: 'paid_0' });
  await highlight(page.locator('.stat-tile').nth(2));
  await hold(4.5);
  await unhighlight();

  // scene 6 - pending
  mark('pending');
  await hover(page.locator('#s-pending').first(), { mark: 'pending_0' });
  await highlight(page.locator('.stat-tile').filter({ has: page.locator('#s-pending') }));
  await hold(4.5);
  await unhighlight();

  // scene 7 - freetrial
  mark('freetrial');
  await hover(page.locator('#s-free').first(), { mark: 'freetrial_0' });
  await highlight(page.locator('.stat-tile').filter({ has: page.locator('#s-free') }));
  await hold(5.0);
  await unhighlight();

  // scene 8 - search
  mark('search');
  await hover(page.locator('#search-input'), { mark: 'search_0' });
  await type('#search-input', 'Sun');
  await hold(1.5);
  await page.locator('#search-input').fill('');
  await hold(1.0);

  // scene 9 - filter
  mark('filter');
  await hover(page.locator('#status-filter'), { mark: 'filter_0' });
  await pick('#status-filter', 'Paid');
  await hold(1.5);
  await pick('#status-filter', 'All Status');
  await hold(0.8);

  // scene 10 - daterange
  mark('daterange');
  const dateBar = page.locator('.date-filter-bar');
  await smoothTo(dateBar);
  await hover(page.locator('#date-from'), { mark: 'daterange_0' });
  await highlight(dateBar);
  await hold(4.5);
  await unhighlight();

  // scene 11 - quick buttons
  mark('quickbtn');
  const last30btn = dateBar.getByRole('button', { name: 'Last 30D', exact: true });
  await hover(last30btn, { mark: 'quickbtn_0' });
  await highlight(last30btn);
  await hold(1.0);
  await click(last30btn);
  await hold(2.0);
  await unhighlight();

  // scene 12 - clear filters
  mark('clearfilters');
  const allBtn = dateBar.getByRole('button', { name: 'All', exact: true });
  await hover(allBtn, { mark: 'clearfilters_0' });
  await click(allBtn);
  await hold(2.0);

  // scene 13 - bar chart
  mark('barchart');
  await smoothTo(page.locator('#pay-bar-chart'));
  await hover(page.locator('#pay-bar-chart'), { mark: 'barchart_0' });
  await highlight(page.locator('.chart-card').first());
  await hold(4.5);
  await unhighlight();

  // scene 14 - 12M
  mark('12m');
  await click(page.locator('#ptab-12m'), { mark: '12m_0' });
  await hold(1.0);
  await highlight(page.locator('.chart-card').first());
  await hold(3.5);
  await unhighlight();

  // scene 15 - 6M
  mark('6m');
  await click(page.locator('#ptab-6m'), { mark: '6m_0' });
  await hold(1.0);
  await highlight(page.locator('.chart-card').first());
  await hold(3.0);
  await unhighlight();

  // scene 16 - donut
  mark('donut');
  await smoothTo(page.locator('.donut-container'));
  await hover(page.locator('.donut-container'), { mark: 'donut_0' });
  await highlight(page.locator('.donut-container'));
  await hold(4.5);
  await unhighlight();

  // scene 17 - legend
  mark('legend');
  await hover(page.locator('.donut-legend'), { mark: 'legend_0' });
  await highlight(page.locator('.donut-legend'));
  await hold(5.0);
  await unhighlight();

  // scene 18 - export
  mark('export');
  await smoothTo(page.locator('.export-wrap'));
  const exportBtn = page.locator('.export-wrap > button, button[onclick*="toggleExportMenu"]').first();
  await click(exportBtn, { mark: 'export_0' });
  await hold(1.5);
  await highlight(page.locator('#export-menu'));
  await hold(2.5);
  await unhighlight();

  // scene 19 - export excel
  mark('exportexcel');
  const excelEvent = page.waitForEvent('download', { timeout: 15000 });
  await click(page.locator('#export-menu').getByText('Excel', { exact: false }).first(), { mark: 'exportexcel_0' });
  await excelEvent.catch(() => null);
  await hold(2.0);

  // scene 20 - export pdf (re-open menu)
  mark('exportpdf');
  await click(exportBtn);
  await hold(0.8);
  const pdfEvent = page.waitForEvent('download', { timeout: 15000 });
  await click(page.locator('#export-menu').getByText('PDF', { exact: false }).first(), { mark: 'exportpdf_0' });
  await pdfEvent.catch(() => null);
  await hold(2.0);

  // scene 21 - bulk section
  mark('bulksection');
  await scrollBy(600);
  await smoothTo(page.locator('.bulk-invoice-bar'));
  await hover(page.locator('.bulk-invoice-bar'), { mark: 'bulksection_0' });
  await highlight(page.locator('.bulk-invoice-bar'));
  await hold(5.0);
  await unhighlight();

  // scene 22 - set from date
  mark('bisetfrom');
  await hover(page.locator('#bi-from-date'), { mark: 'bisetfrom_0' });
  await expect(page.locator('#bi-download-btn')).toBeDisabled();
  const fromDate = day(-30);
  await page.locator('#bi-from-date').fill(fromDate);
  await page.locator('#bi-from-date').dispatchEvent('change');
  await highlight(page.locator('#bi-download-btn'));
  await hold(3.0);
  await unhighlight();

  // scene 23 - set to date
  mark('bisetto');
  await hover(page.locator('#bi-to-date'), { mark: 'bisetto_0' });
  const toDate = istToday();
  await page.locator('#bi-to-date').fill(toDate);
  await page.locator('#bi-to-date').dispatchEvent('change');
  await expect(page.locator('#bi-download-btn')).toBeEnabled({ timeout: 3000 });
  await highlight(page.locator('#bi-download-btn'));
  await hold(3.0);
  await unhighlight();

  // scene 24 - click download
  mark('bidownload');
  await click(page.locator('#bi-download-btn'), { mark: 'bidownload_0' });
  await expect(page.locator('#bi-modal-overlay')).toHaveClass(/open/, { timeout: 5000 });
  await hold(1.5);

  // scene 25 - progress bar
  mark('biprogress');
  await highlight(page.locator('.bi-modal .progress'));
  await hold(1.0);
  mark('biprogress_0');
  await page.waitForFunction(() => document.getElementById('bi-modal-close-btn').style.display !== 'none', null, { timeout: 15000 });
  await hold(1.5);
  await unhighlight();

  // scene 26 - download ready
  mark('biready');
  await expect(page.locator('#bi-modal-title')).toHaveText('Download ready!', { timeout: 5000 });
  mark('biready_0');
  await highlight(page.locator('.bi-modal'));
  await hold(4.0);
  await unhighlight();

  // scene 27 - close modal
  mark('biclose');
  await click(page.locator('#bi-modal-close-btn'), { mark: 'biclose_0' });
  await expect(page.locator('#bi-modal-overlay')).not.toHaveClass(/open/);
  await hold(2.0);

  // scene 28 - empty case: force 404
  mark('biempty');
  await mockState('/__op/state', { force: { path: '/invoice/bulk-download', status: 404, body: { detail: 'No invoices found for the selected date range' }, times: 1 } });
  // set a range that will return empty
  await page.locator('#bi-from-date').fill(day(-2));
  await page.locator('#bi-from-date').dispatchEvent('change');
  await page.locator('#bi-to-date').fill(day(-1));
  await page.locator('#bi-to-date').dispatchEvent('change');
  await expect(page.locator('#bi-download-btn')).toBeEnabled({ timeout: 3000 });
  await click(page.locator('#bi-download-btn'));
  await expect(page.locator('#bi-modal-overlay')).toHaveClass(/open/, { timeout: 5000 });
  await page.waitForFunction(() => document.getElementById('bi-modal-close-btn').style.display !== 'none', null, { timeout: 15000 });
  mark('biempty_0');
  await expect(page.locator('#bi-modal-title')).toHaveText('Download failed');
  await highlight(page.locator('.bi-modal'));
  await hold(4.0);
  await unhighlight();

  // scene 29 - close empty modal
  mark('biemptyclose');
  await click(page.locator('#bi-modal-close-btn'), { mark: 'biemptyclose_0' });
  await expect(page.locator('#bi-modal-overlay')).not.toHaveClass(/open/);
  await hold(2.5);

  // scenes 30-36 - payment-to-plan flow narration (no UI interaction, just marks + holds)
  mark('flow1');
  await smoothTo(page.locator('h1'));
  mark('flow1_0');
  await hold(5.5);

  mark('flow2');
  mark('flow2_0');
  await hold(6.0);

  mark('flow3');
  mark('flow3_0');
  await hold(6.0);

  mark('flow4');
  mark('flow4_0');
  await hold(7.0);

  mark('flow5');
  mark('flow5_0');
  await hold(4.5);

  mark('referral');
  mark('referral_0');
  await hold(5.5);

  mark('c42');
  mark('c42_0');
  await hold(6.5);

  mark('done');
  await hold(1.5);

  await h.stop();

  expect(errors.filter((e) => !e.includes('favicon') && !e.includes('sw.js'))).toEqual([]);
  expect(h.rec.frames.length).toBeGreaterThan(100);

  const marks = h.rec.marks;
  const requiredMarks = ['sidebar', 'readonly', 'total', 'revenue', 'paid', 'pending', 'freetrial',
    'search', 'filter', 'daterange', 'quickbtn', 'clearfilters', 'barchart', '12m', '6m', 'donut', 'legend',
    'export', 'exportexcel', 'exportpdf', 'bulksection', 'bisetfrom', 'bisetto', 'bidownload',
    'biprogress', 'biready', 'biclose', 'biempty', 'biemptyclose',
    'flow1', 'flow2', 'flow3', 'flow4', 'flow5', 'referral', 'c42', 'done'];
  for (const m of requiredMarks) expect(marks[m], `mark ${m} missing`).toBeDefined();

  await browser.close();
});
