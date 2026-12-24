'use strict';
/* APP VERSIONS MOCK for e2e/console/app-versions.spec.js (admin console page pages/app_versions.html). Hooked into operator-mock.js.
 * A faithful copy of the contract of the three operator routes (the backend table app_version_control, one CURRENT row per platform):
 *   GET   /app-versions                (any operator; NO query parameters: the app id is the server's APP_ID setting)
 *     -> {success, app_id, current: {android: Row|null, ios: Row|null}, history: [Row...] (newest id first, 200 at most), store_urls: {android, ios}}
 *   POST  /app-versions                (role_id 1 only)  body {platforms, version, min_supported|null, force_update, message|null, allow_lower}
 *     -> {success, created: [Row...]}; atomic: if one platform fails nothing is saved. Any app_id in the body is ignored.
 *   PATCH /app-versions/{id}           (role_id 1 only)  body any of {min_supported, force_update, message} -> {success, row}
 * Row = {id, app_id, platform, latest_version, min_supported, force_update, message, status (1 current, 0 replaced), created_by, updated_at}
 * Errors are real HTTP codes with {"detail": "..."}; the texts are the backend's.
 * Control (operator route): POST /gen-dashboard/__appversions/state
 *   { reset: true, empty: bool, storeUrls: {android, ios}, fail: {get?, post?, patch?: {status, detail}}, delayMs: n (every call), delayGetOnceMs: n (the NEXT GET only),
 *     addRow: {platform, version, ...} (inserts a new CURRENT row like POST would, for sequence tests), hostile: true (one row with HTML in every text field) }
 *   GET /gen-dashboard/__appversions/log -> [{method, path, query, body, who}] of every app-versions call, in order. */
const APP_ID = 'com.clockyn.app';
const PLATFORMS = ['android', 'ios'];
const EMAIL_ROLE = { 'admin@clockyn.test': 1, 'staff@clockyn.test': 2 };
const FORBIDDEN = 'Only role_id=1 admins can perform this action';

const VER = /^\d+(\.\d+)*$/;
const parse = (v) => v.split('.').map((p) => parseInt(p, 10));
function cmp(a, b) {
  const pa = parse(a), pb = parse(b), n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x < y ? -1 : 1; }
  return 0;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function seedRows() {
  const t = (d) => '2026-12-' + d + 'T08:30:00+00:00';
  return [
    { id: 1, app_id: APP_ID, platform: 'android', latest_version: '1.0.0', min_supported: '1.0.0', force_update: false, message: null, status: 0, created_by: 'admin@clockyn.test', updated_at: t('01') },
    { id: 2, app_id: APP_ID, platform: 'ios', latest_version: '1.0.0', min_supported: '1.0.0', force_update: false, message: null, status: 0, created_by: 'admin@clockyn.test', updated_at: t('01') },
    { id: 3, app_id: APP_ID, platform: 'android', latest_version: '1.0.2', min_supported: '1.0.0', force_update: true, message: 'Please update for the latest fixes', status: 1, created_by: 'admin@clockyn.test', updated_at: t('10') },
    { id: 4, app_id: APP_ID, platform: 'ios', latest_version: '1.0.1', min_supported: '1.0.0', force_update: false, message: null, status: 1, created_by: 'admin@clockyn.test', updated_at: t('11') },
  ];
}

function createAppVersionsMock() {
  const st = { rows: seedRows(), nextId: 5, storeUrls: { android: 'https://play.google.com/store/apps/details?id=com.clockyn.app', ios: 'https://apps.apple.com/app/id6840534744' },
    fail: {}, delayMs: 0, delayGetOnceMs: 0, log: [] };
  const reset = () => { st.rows = seedRows(); st.nextId = 5; st.storeUrls = { android: 'https://play.google.com/store/apps/details?id=com.clockyn.app', ios: 'https://apps.apple.com/app/id6840534744' };
    st.fail = {}; st.delayMs = 0; st.delayGetOnceMs = 0; st.log = []; };

  const currentOf = (platform) => st.rows.find((r) => r.platform === platform && r.status === 1) || null;
  const copy = (r) => Object.assign({}, r);
  const bad = (detail, status = 400) => [status, { detail }];

  function insert(platform, version, min, force, message, who) {
    const old = currentOf(platform);
    if (old) old.status = 0;
    const row = { id: st.nextId++, app_id: APP_ID, platform, latest_version: version, min_supported: min, force_update: !!force, message: message == null ? null : message, status: 1,
      created_by: who || null, updated_at: new Date().toISOString() };
    st.rows.push(row);
    return row;
  }

  function list() {
    const history = st.rows.slice().sort((a, b) => b.id - a.id).slice(0, 200).map(copy);
    const current = { android: null, ios: null };
    PLATFORMS.forEach((p) => { const c = currentOf(p); current[p] = c ? copy(c) : null; });
    return { success: true, app_id: APP_ID, current, history, store_urls: { android: st.storeUrls.android, ios: st.storeUrls.ios } };
  }

  function post(body, who) {
    const b = body || {};
    const platforms = Array.isArray(b.platforms) ? Array.from(new Set(b.platforms)) : [];
    if (!platforms.length || platforms.some((p) => !PLATFORMS.includes(p))) return bad('platforms must be android and/or ios');
    if (typeof b.version !== 'string' || !VER.test(b.version.trim())) return bad('version must be a number like 1.0.3');
    const version = b.version.trim();
    const hasMin = b.min_supported != null && String(b.min_supported).trim() !== '';
    if (hasMin && !VER.test(String(b.min_supported).trim())) return bad('min_supported must be a number like 1.0.0');
    if (b.message != null && String(b.message).length > 500) return bad('message is too long (500 characters at most)');
    const plan = [];
    for (const p of platforms) {
      const cur = currentOf(p);
      const min = hasMin ? String(b.min_supported).trim() : (cur ? cur.min_supported : '1.0.0');
      if (cmp(min, version) > 0) return bad('min_supported must not be higher than the version');
      if (cur && cmp(version, cur.latest_version) === 0) return bad('version ' + version + ' is already the current version for ' + p, 409);
      if (cur && cmp(version, cur.latest_version) < 0 && !b.allow_lower) return bad('version ' + version + ' is lower than the current ' + cur.latest_version + ' for ' + p + '; tick allow_lower to roll back');
      plan.push([p, min]);
    }
    const created = plan.map(([p, min]) => copy(insert(p, version, min, b.force_update === true, b.message == null ? null : String(b.message), who)));
    return [200, { success: true, created }];
  }

  function patch(id, body) {
    const row = st.rows.find((r) => String(r.id) === String(id));
    if (!row) return bad('Version not found', 404);
    if (row.status !== 1) return bad('Only the current version can be edited', 409);
    const b = body || {};
    const keys = ['min_supported', 'force_update', 'message'].filter((k) => k in b);
    if (!keys.length) return bad('Nothing to change');
    if ('min_supported' in b) {
      if (typeof b.min_supported !== 'string' || !VER.test(b.min_supported.trim())) return bad('min_supported must be a number like 1.0.0');
      if (cmp(b.min_supported.trim(), row.latest_version) > 0) return bad('min_supported must not be higher than the version');
    }
    if ('force_update' in b && typeof b.force_update !== 'boolean') return bad('force_update must be true or false');
    if ('message' in b && b.message != null && String(b.message).length > 500) return bad('message is too long (500 characters at most)');
    if ('min_supported' in b) row.min_supported = b.min_supported.trim();
    if ('force_update' in b) row.force_update = b.force_update;
    if ('message' in b) row.message = b.message == null ? null : String(b.message);
    row.updated_at = new Date().toISOString();
    return [200, { success: true, row: copy(row) }];
  }

  /* Async: the operator mock awaits it, so a delay can hold the answer back. The answer is worked out BEFORE the delay (like a real
   * server that read the database and then had a slow network), so a late answer is a stale one. Returns null for a path that is not ours. */
  async function handle(method, path, params, body, who, role) {
    if (path === '/gen-dashboard/__appversions/log') return [200, st.log];
    if (path !== '/app-versions' && !/^\/app-versions\/[^/]+$/.test(path)) return null;
    st.log.push({ method, path, query: Object.fromEntries(params.entries()), body: method === 'GET' ? null : body, who });
    let wait = st.delayMs;
    if (method === 'GET' && st.delayGetOnceMs) { wait = st.delayGetOnceMs; st.delayGetOnceMs = 0; }
    let out;
    if (method === 'GET' && path === '/app-versions') {
      out = st.fail.get ? bad(st.fail.get.detail || 'Failed', st.fail.get.status || 500) : [200, list()];
    } else if (role !== 1 && (method === 'POST' || method === 'PATCH')) {
      out = bad(FORBIDDEN, 403);
    } else if (method === 'POST' && path === '/app-versions') {
      out = st.fail.post ? bad(st.fail.post.detail || 'Failed', st.fail.post.status || 500) : post(body, who);
    } else if (method === 'PATCH') {
      out = st.fail.patch ? bad(st.fail.patch.detail || 'Failed', st.fail.patch.status || 500) : patch(path.split('/').pop(), body);
    } else {
      out = bad('Method Not Allowed', 405);
    }
    if (wait) await sleep(wait);
    return out;
  }

  function control(body) {
    const b = body || {};
    if (b.reset) reset();
    if (typeof b.empty === 'boolean') { if (b.empty) { st.rows = []; } else if (!st.rows.length) st.rows = seedRows(); }
    if (b.storeUrls) st.storeUrls = Object.assign({}, st.storeUrls, b.storeUrls);
    if ('fail' in b) st.fail = b.fail || {};
    if (typeof b.delayMs === 'number') st.delayMs = b.delayMs;
    if (typeof b.delayGetOnceMs === 'number') st.delayGetOnceMs = b.delayGetOnceMs;
    if (b.addRow) {
      const a = b.addRow;
      insert(a.platform, a.version, a.min_supported || '1.0.0', !!a.force_update, a.message == null ? null : a.message, a.created_by || 'admin@clockyn.test');
    }
    if (b.hostile) {
      const evil = '<img src=x onerror="window.__pwned=1">';
      const cur = currentOf('android');
      if (cur) cur.status = 0;
      st.rows.push({ id: st.nextId++, app_id: APP_ID, platform: 'android', latest_version: '9.9.9', min_supported: '1.0.0', force_update: false, message: evil + ' "quoted" & <b>bold</b>', status: 1,
        created_by: evil + '@x.test', updated_at: new Date().toISOString() });
      st.storeUrls.ios = 'https://x.test/?b="x"<script>window.__pwned=2</script>';
    }
    return [200, { ok: true }];
  }

  return { handle, control, reset, EMAIL_ROLE, APP_ID };
}

module.exports = { createAppVersionsMock, APP_ID };
