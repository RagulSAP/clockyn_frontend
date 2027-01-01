'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { chromium } = require('playwright-core');

const WORK = process.env.VIDEO_WORK_DIR;
const OUT = `${WORK}/live`;
const API = 'http://127.0.0.1:' + (process.env.CONSOLE_API_PORT || 8891);
const REPO = path.resolve(__dirname, '..', '..');

const START_PAGE = '/pages/organizations.html';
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

async function setupPage(page) {
  let FONT_CSS = null;
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    if (/fonts\.googleapis\.com/.test(route.request().url())) {
      if (!FONT_CSS) {
        const dir = path.join(REPO, 'node_modules', '@expo-google-fonts', 'outfit');
        const faces = [[400, '400Regular'], [500, '500Medium'], [600, '600SemiBold'], [700, '700Bold'], [800, '800ExtraBold']];
        FONT_CSS = faces.map(([w, d]) => {
          const f = path.join(dir, d, `Outfit_${d}.ttf`);
          if (!fs.existsSync(f)) return '';
          return `@font-face{font-family:'Outfit';font-weight:${w};font-style:normal;src:url(data:font/ttf;base64,${fs.readFileSync(f).toString('base64')}) format('truetype')}`;
        }).join('\n');
      }
      return route.fulfill({ status: 200, contentType: 'text/css', body: FONT_CSS });
    }
    if (process.env.VIDEO_ALLOW_NET === '1') return route.continue();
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
  const setMark = (name, t = now()) => { const prev = Math.max(0, ...Object.values(rec.marks)); rec.marks[name] = Math.max(t, prev + 0.001); };
  const stableBox = async (loc, tries = 40) => {
    await loc.scrollIntoViewIfNeeded().catch(() => undefined);
    let prev = await loc.boundingBox();
    for (let i = 0; i < tries; i++) {
      await page.waitForTimeout(40);
      const cur = await loc.boundingBox();
      if (prev && cur && Math.abs(cur.x - prev.x) < 0.5 && Math.abs(cur.y - prev.y) < 0.5 && Math.abs(cur.height - prev.height) < 0.5) return cur;
      prev = cur;
    }
    if (!prev) throw new Error('element has no box');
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
      if (viewport.width !== 1280 || viewport.height !== 720 || f0.w !== 1920 || f0.h !== 1080) throw new Error(`Not 1280x720@1.5x`);
      console.log(`RECORDED ${rec.frames.length} frames; marks ${JSON.stringify(rec.marks)}`);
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
          const s = `${r.left-pad}|${r.top-pad}|${r.width+2*pad}|${r.height+2*pad}`;
          if (s !== last) { last = s; d.style.left=r.left-pad+'px'; d.style.top=r.top-pad+'px'; d.style.width=r.width+2*pad+'px'; d.style.height=r.height+2*pad+'px'; }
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
  await expect(page.locator('#otpGroup')).toBeVisible();
  await page.locator('.otp-box').first().click();
  await page.keyboard.type('123456');
  await page.locator('#loginBtn').click();
  await page.waitForURL(/dashboard\.html$/);
}

test('record C12 deactivate-activate-delete-organization', async () => {
  test.setTimeout(600000);
  fs.mkdirSync(OUT, { recursive: true });

  // Switch on the org-delete mock and expiry mock before the page loads
  await resetMock();
  await mockState('/gen-dashboard/__orgdel/state', { on: true });
  await mockState('/gen-dashboard/__expiry/state', { on: true, today: istToday() });

  const browser = await chromium.launch({ args: BROWSER_ARGS, headless: true });
  const ctx = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  await setupPage(page);
  const h = makeRecorder(page);

  // Sign in before recording
  await signIn(h, EMAIL);
  await page.goto(START_PAGE);
  await expect(page.locator('#orgs-tbody')).toBeVisible({ timeout: 10000 });
  await h.hold(0.8);

  await h.start();

  // Scene 2: open Organizations - already there, pan to show the page
  h.mark('s2_nav');
  await h.hover('.nav-item[href*="organizations"]');
  await h.hold(1.0);

  // Scene 3: scenario
  h.mark('s3_scenario');
  await h.hold(2.5);

  // Scene 4: search for Acme
  h.mark('s4_search');
  await h.type('#search-input', 'Acme');
  await h.hold(1.0);

  // Scene 5: check contact
  h.mark('s5_contact');
  const firstRow = page.locator('#orgs-tbody tr').first();
  await h.hover(firstRow.locator('td').nth(1)); // contact column
  await h.hold(1.5);

  // Scene 6: check location
  h.mark('s6_location');
  await h.hover(firstRow.locator('td').nth(2)); // location column
  await h.hold(1.5);

  // Scene 7: can't edit
  h.mark('s7_noedit');
  await h.hold(2.0);

  // Scene 8: actions column
  h.mark('s8_actions');
  await h.hover(firstRow.locator('.act-btn').last()); // hover near actions area
  await h.hold(1.0);

  // Scene 9: hover deactivate button
  h.mark('s9_deactivate_btn');
  const deactivateBtn = firstRow.locator('.act-btn.toggle-inactive');
  await h.hover(deactivateBtn);
  await h.hold(1.2);

  // Click deactivate - opens dialog
  await h.click(deactivateBtn);
  await expect(page.locator('#status-modal.open')).toBeVisible({ timeout: 5000 });

  // Scene 10: dialog is open, name shown
  h.mark('s10_dialog_open');
  await h.hover('#status-title');
  await h.hold(1.5);

  // Scene 11: scope - company and staff marked inactive
  h.mark('s11_scope');
  await h.hover('#status-lead');
  await h.hold(2.0);

  // Scene 12: billing not affected
  h.mark('s12_billing');
  await h.hold(2.5);

  // Scene 13: Clockyn records email
  h.mark('s13_record');
  await h.hold(2.0);

  // Scene 14: click Deactivate in dialog
  h.mark('s14_confirm');
  await h.click('#btn-confirm-status', { mark: 's14_clicked' });
  await expect(page.locator('#status-modal.open')).not.toBeVisible({ timeout: 6000 });
  // Wait for toast or row update
  await h.hold(1.2);

  // Scene 15: row now shows Activate (check icon)
  h.mark('s15_deactivated');
  const activateBtn = firstRow.locator('.act-btn.toggle-active');
  await h.hover(activateBtn);
  await h.hold(1.5);

  // Scene 16: status badge unchanged
  h.mark('s16_status');
  await h.hover(firstRow.locator('.badge').first()); // plan status badge
  await h.hold(1.5);

  // Scene 17: activate warning - restores everyone including removed
  h.mark('s17_activate_warning');
  await h.hold(2.5);

  // Scene 18: check with customer first
  h.mark('s18_check_customer');
  await h.hold(2.0);

  // Scene 19: click Activate button
  h.mark('s19_activate_btn');
  await h.click(activateBtn);
  await expect(page.locator('#status-modal.open')).toBeVisible({ timeout: 5000 });
  await h.hold(0.8);

  // Scene 20: Activate dialog - confirm
  h.mark('s20_activate_dialog');
  await h.click('#btn-confirm-status', { mark: 's20_activated' });
  await expect(page.locator('#status-modal.open')).not.toBeVisible({ timeout: 6000 });
  await h.hold(1.2);

  // Power icon (deactivate) is back
  await h.hover(firstRow.locator('.act-btn.toggle-inactive'));
  await h.hold(1.0);

  // Scene 21: delete intro
  h.mark('s21_delete_intro');
  await h.hover(firstRow.locator('.act-btn.del'));
  await h.hold(2.0);

  // Scene 22: soft vs deactivate difference
  h.mark('s22_soft_vs_deactivate');
  await h.hold(2.5);

  // Scene 23: find Beta Works - clear search and type Beta
  h.mark('s23_find_beta');
  await h.type('#search-input', 'Beta');
  await h.hold(1.0);
  const betaRow = page.locator('#orgs-tbody tr').first();
  await h.hover(betaRow.locator('.act-btn.del'));
  await h.hold(0.8);

  // Click Delete on Beta Works
  await h.click(betaRow.locator('.act-btn.del'));
  await expect(page.locator('#delete-org-modal.open')).toBeVisible({ timeout: 5000 });

  // Scene 24: delete dialog open - Soft/Hard choice
  h.mark('s24_delete_modal');
  await h.hover('#del-options');
  await h.hold(1.5);

  // Scene 25: Soft delete option (default)
  h.mark('s25_soft_option');
  await h.hover('input[name="del-mode"][value="soft"]');
  await h.hold(2.0);

  // Scene 26: nothing removed, restorable
  h.mark('s26_soft_restore');
  await h.hold(2.0);

  // Scene 27: Hard delete option - click to highlight it
  h.mark('s27_hard_option');
  await h.click('input[name="del-mode"][value="hard"]');
  await h.hover('.del-option.danger');
  await h.hold(2.0);

  // Scene 28: Hard delete cannot be undone
  h.mark('s28_hard_warning');
  await h.hold(2.0);

  // Scene 29: cannot toggle soft-deleted company (mention)
  h.mark('s29_cannot_toggle');
  await h.hold(2.0);

  // Scene 30: type org name - switch back to soft and type name
  h.mark('s30_name_input');
  await h.click('input[name="del-mode"][value="soft"]'); // switch back to soft
  await h.hold(0.5);
  // Get the expected company name from the dialog
  const orgName = await page.locator('#del-lead').textContent();
  // The del-lead text has the org name; for the demo mock it's "Beta Works"
  await h.type('#del-confirm-input', 'Beta Works');
  await h.hold(1.0);
  // Button should now be enabled
  await h.hover('#btn-confirm-delete');
  await h.hold(1.0);

  // Scene 31: stop here, C45 covers the rest
  h.mark('s31_stop');
  await h.hold(2.5);

  // Scene 32: cancel
  h.mark('s32_cancel');
  const cancelBtn = page.locator('#delete-org-modal').getByRole('button', { name: 'Cancel' });
  await h.click(cancelBtn, { mark: 's32_dismissed' });
  await expect(page.locator('#delete-org-modal.open')).not.toBeVisible({ timeout: 5000 });
  await h.hold(1.0);

  h.mark('s33_end');
  await h.hold(0.5);

  await h.stop();
  await browser.close();
});
