'use strict';
/* BROADCASTS MOCK for e2e/console/broadcasts.spec.js (admin console page pages/broadcasts.html). Hooked into operator-mock.js with one line.
 * An in-memory, faithful copy of the contract (marketing broadcasts v1, section 3 "Console (operator) API"):
 *   GET  /gen-dashboard/broadcasts/filter-options        -> built from the seed organisations (spelling variants merged, "Tamil Nadu" + "Tamilnadu" -> tamilnadu)
 *   POST /gen-dashboard/broadcasts/audience-preview      -> REALLY counts from the seed with the contract's filter semantics
 *   POST /gen-dashboard/broadcasts/image                 -> multipart field "file" (png/jpeg/webp/gif, max 5 MB) -> {image_key, image_url}
 *   POST /gen-dashboard/broadcasts[/]                    -> create (now | schedule); 400 when the audience has 0 recipients
 *   GET  /gen-dashboard/broadcasts[/]?status=&q=&limit=&offset=
 *   GET/PUT/DELETE /gen-dashboard/broadcasts/{id} ; POST /{id}/cancel ; GET /{id}/recipients?state=&q=&limit=&offset=
 * The collection route has NO trailing slash (a trailing slash answers 404 here, so a UI that adds one fails the tests).
 * District option keys are "<state_key>|<district_key>"; a pincode's district_key is the bare district part.
 * Control (operator route): POST /gen-dashboard/__broadcasts/state
 *   { reset: true, hold: bool (a new send stays "sending" until finish), finish: true (finish every held send), noSeed: true (start with an empty list),
 *     markRead: {id, count}, evil: true (adds an organisation + user whose names are HTML) , failed: {id, count} }
 *   GET /gen-dashboard/__broadcasts/log -> [{method, path, query, body}] of every broadcast call (image uploads: {file:{name,type,size}})
 * Today is the real clock: seeds use "days ago" offsets so the spec never goes stale. */
const zlib = require('node:zlib');

const IST = 330 * 60000;
const istDay = (d) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
const daysAgoIst = (n) => istDay(new Date(Date.now() - n * 86400000));
const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');

/* ── a small valid PNG (gradient) so the previews show a real picture ── */
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function makePng(w, h) {
  const rows = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3);
    for (let x = 0; x < w; x++) { row[1 + x * 3] = 30 + Math.round(180 * x / w); row[2 + x * 3] = 120 + Math.round(100 * y / h); row[3 + x * 3] = 200 - Math.round(120 * x / w); }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
const PNG = makePng(240, 120);

/* ── seed organisations (state / district / pincode are free text, like org_info) ── */
function org(id, name, o) {
  return Object.assign({
    org_id: id, name, status: 1, state: 'Tamil Nadu', district: 'Chennai', pincode: '600001', plan_state: 'paid_active', plan_id: 2,
    ends_in_days: 200, ended_days_ago: null, reg_days_ago: 400, staff: 5, branches: 1, category: 'Retail', gst: true, paid: true, referral: false,
    last_event_days_ago: 1, install_source: 'play_store', users: [],
  }, o);
}
function user(id, name, role, o) {
  return Object.assign({ user_id: id, name, role_id: role, status: 1, mobile_number: '98' + String(id).replace(/\D/g, '').padStart(8, '0').slice(-8), email: name.toLowerCase().replace(/\W+/g, '.') + '@example.test', devices: ['android'], app_version: '2.4.0', is_field_staff: false }, o);
}
function seedOrgs() {
  const O = [
    org('o01', 'Sharma Traders', { reg_days_ago: 10, plan_state: 'trial_active', plan_id: null, paid: false, ends_in_days: 4, staff: 3, users: [user('u0101', 'Anita Sharma', 1), user('u0102', 'Ravi Manager', 2, { devices: [] }), user('u0103', 'Kumar Staff', 3, { is_field_staff: true })] }),
    org('o02', 'Green Mart', { district: 'Chennai', pincode: '600002', plan_state: 'paid_active', ends_in_days: 12, staff: 12, branches: 3, category: 'Grocery', referral: true, users: [user('u0201', 'Gita Green', 1, { devices: ['android', 'ios'] }), user('u0202', 'Mani Manager', 2, { devices: ['ios'], app_version: '2.5.0' })] }),
    org('o03', 'Blue Logistics', { district: 'Coimbatore', pincode: '641001', plan_state: 'paid_expired', plan_id: 3, ended_days_ago: 6, ends_in_days: null, staff: 40, branches: 5, category: 'Logistics', users: [user('u0301', 'Bala Blue', 1, { devices: ['ios'], app_version: '2.5.0' }), user('u0302', 'Lakshmi Lead', 2)] }),
    org('o04', 'Madurai Silks', { state: 'Tamilnadu', district: 'Madurai', pincode: '625001', plan_state: 'trial_expired', plan_id: null, paid: false, ends_in_days: null, ended_days_ago: 3, reg_days_ago: 40, category: 'Textile', gst: false, users: [user('u0401', 'Meena Silk', 1)] }),
    org('o05', 'Coimbatore Pumps', { district: 'Coimbatore', pincode: '641002', plan_state: 'paid_active', plan_id: 3, ends_in_days: 90, staff: 25, branches: 2, category: 'Manufacturing', users: [user('u0501', 'Chandran Pump', 1), user('u0502', 'Deepa Manager', 2), user('u0503', 'Eswar Staff', 3, { devices: [] })] }),
    org('o06', 'Chennai Cafe', { district: 'Chennai', pincode: '600001', plan_state: 'no_plan', plan_id: null, paid: false, ends_in_days: null, reg_days_ago: 2, staff: 1, category: 'Food', gst: false, last_event_days_ago: null, install_source: 'instagram', users: [user('u0601', 'Charu Cafe', 1, { devices: [] })] }),
    org('o07', 'Bengaluru Bytes', { state: 'Karnataka', district: 'Bengaluru Urban', pincode: '560001', plan_state: 'paid_active', plan_id: 3, ends_in_days: 25, staff: 60, branches: 4, category: 'IT services', install_source: 'referral', referral: true, users: [user('u0701', 'Bhanu Bytes', 1, { devices: ['android'] }), user('u0702', 'Kiran Manager', 2, { devices: ['android'], app_version: '2.5.0' }), user('u0703', 'Latha Staff', 3)] }),
    org('o08', 'Karnataka Coffee', { state: 'KARNATAKA', district: 'Bengaluru Urban', pincode: '560002', plan_state: 'trial_active', plan_id: null, paid: false, ends_in_days: 9, reg_days_ago: 5, staff: 6, category: 'Food', last_event_days_ago: 45, users: [user('u0801', 'Kavya Coffee', 1, { devices: ['ios'] })] }),
    org('o09', 'Pune Print', { state: 'Maharashtra', district: 'Pune', pincode: '411001', plan_state: 'paid_expired', plan_id: 2, ended_days_ago: 30, ends_in_days: null, category: 'Printing', users: [user('u0901', 'Pooja Print', 1), user('u0902', 'Prakash Manager', 2)] }),
    org('o10', 'Aurangabad Auto (MH)', { state: 'Maharashtra', district: 'Aurangabad', pincode: '431001', plan_state: 'paid_active', plan_id: 2, category: 'Automobile', users: [user('u1001', 'Amit Auto', 1)] }),
    org('o11', 'Aurangabad Agro (BR)', { state: 'Bihar', district: 'Aurangabad', pincode: '824101', plan_state: 'paid_active', plan_id: 2, category: 'Agriculture', users: [user('u1101', 'Arun Agro', 1, { devices: [] })] }),
    org('o12', 'Kochi Spices', { state: 'Kerala', district: 'Ernakulam', pincode: '682001', plan_state: 'paid_active', plan_id: 3, ends_in_days: 150, category: 'Grocery', gst: true, users: [user('u1201', 'Joseph Spice', 1, { devices: ['ios'] }), user('u1202', 'Sini Manager', 2, { devices: ['android'] })] }),
    org('o13', 'Old Closed Shop', { status: 0, plan_state: 'paid_expired', ended_days_ago: 200, ends_in_days: null, reg_days_ago: 800, category: 'Retail', last_event_days_ago: 300, users: [user('u1301', 'Closed Owner', 1, { status: 0 })] }),
    org('o14', 'No Location Co', { state: '', district: '', pincode: '', plan_state: 'no_plan', plan_id: null, paid: false, ends_in_days: null, reg_days_ago: 1, category: 'Retail', gst: false, users: [user('u1401', 'Nina Nolocation', 1, { devices: ['android'], app_version: '2.5.0' })] }),
    org('o15', 'State Only Co', { state: 'Kerala', district: '', pincode: '', plan_state: 'trial_active', plan_id: null, paid: false, ends_in_days: 2, reg_days_ago: 20, category: 'Food', users: [user('u1501', 'Sam State', 1)] }),
  ];
  return O;
}

const MAX_IMG = 5 * 1024 * 1024;
const IMG_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

function createBroadcastMock() {
  let S;
  let apiBase = 'http://127.0.0.1:8891';
  function fresh(opts) {
    S = { orgs: seedOrgs(), items: [], seq: 0, imgSeq: 0, images: {}, hold: false, held: [], log: [], now: () => Date.now() };
    if (!(opts && opts.noSeed)) seedBroadcasts();
  }

  /* ── filter-options ── */
  function mostFrequent(list) {
    const c = {};
    list.forEach((x) => { c[x] = (c[x] || 0) + 1; });
    return Object.keys(c).sort((a, b) => c[b] - c[a] || a.localeCompare(b))[0];
  }
  function filterOptions() {
    const pick = (fn) => { const g = {}; S.orgs.forEach((o) => { const k = fn(o); if (k) (g[k.key] = g[k.key] || []).push({ o, k }); }); return g; };
    const states = pick((o) => (norm(o.state) ? { key: norm(o.state), raw: o.state } : null));
    const stateList = Object.keys(states).map((k) => ({ key: k, label: mostFrequent(states[k].map((x) => x.k.raw)), count: states[k].length })).sort((a, b) => a.label.localeCompare(b.label));
    const dist = {};
    S.orgs.forEach((o) => { if (norm(o.district) && norm(o.state)) { const k = norm(o.state) + '|' + norm(o.district); (dist[k] = dist[k] || []).push(o); } });
    const districts = Object.keys(dist).map((k) => ({ key: k, label: mostFrequent(dist[k].map((o) => o.district)), state_key: norm(dist[k][0].state), count: dist[k].length }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const pin = {};
    S.orgs.forEach((o) => { if (norm(o.pincode) && norm(o.district) && norm(o.state)) { const k = norm(o.state) + '|' + norm(o.district) + '|' + norm(o.pincode); (pin[k] = pin[k] || []).push(o); } });
    const pincodes = Object.keys(pin).map((k) => ({ key: norm(pin[k][0].pincode), label: pin[k][0].pincode, state_key: norm(pin[k][0].state), district_key: norm(pin[k][0].district), count: pin[k].length }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const grp = (fn, label) => {
      const g = {}; S.orgs.forEach((o) => { const v = fn(o); if (v) (g[norm(v)] = g[norm(v)] || []).push(v); });
      return Object.keys(g).map((k) => ({ key: k, label: label ? label(g[k][0]) : mostFrequent(g[k]), count: g[k].length })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    };
    const vers = {};
    S.orgs.forEach((o) => { const seen = new Set(); o.users.forEach((u) => { if (u.app_version && !seen.has(u.app_version)) { seen.add(u.app_version); vers[u.app_version] = (vers[u.app_version] || 0) + 1; } }); });
    return {
      states: stateList, districts, pincodes,
      business_categories: grp((o) => o.category),
      plans: [{ plan_id: 1, label: 'Core' }, { plan_id: 2, label: 'Prime' }, { plan_id: 3, label: 'Elite' }],
      install_sources: grp((o) => o.install_source),
      app_versions: Object.keys(vers).sort().reverse().map((v) => ({ key: v, label: v, count: vers[v] })),
      platforms: ['android', 'ios'],
    };
  }

  /* ── filter semantics (contract section 2) ── */
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x !== null && x !== undefined && x !== '') : []);
  const constraint = (v) => { const a = list(v); return a.length && a.indexOf('ALL') < 0 ? a : null; };
  const geo = (arr, key) => { const c = constraint(arr); if (!c) return true; return (key ? c.indexOf(key) >= 0 : c.indexOf('__none__') >= 0); };
  const intOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  function orgMatches(o, f) {
    const os = f.org_status || 'active';
    if (os === 'active' && o.status !== 1) return false;
    if (os === 'inactive' && o.status === 1) return false;
    if (!geo(f.states, norm(o.state))) return false;
    if (!geo(f.districts, norm(o.state) && norm(o.district) ? norm(o.state) + '|' + norm(o.district) : '')) return false;
    if (!geo(f.pincodes, norm(o.pincode))) return false;
    const ps = constraint(f.plan_states); if (ps && ps.indexOf(o.plan_state) < 0) return false;
    const pi = constraint(f.plan_ids); if (pi && pi.map(Number).indexOf(o.plan_id) < 0) return false;
    const ew = intOrNull(f.ends_within_days); if (ew !== null && !(o.ends_in_days !== null && o.ends_in_days >= 0 && o.ends_in_days <= ew)) return false;
    const xw = intOrNull(f.expired_within_days); if (xw !== null && !(o.ended_days_ago !== null && o.ended_days_ago >= 1 && o.ended_days_ago <= xw)) return false;
    const reg = daysAgoIst(o.reg_days_ago);
    if (f.registered_from && reg < f.registered_from) return false;
    if (f.registered_to && reg > f.registered_to) return false;
    const rw = intOrNull(f.registered_within_days); if (rw !== null && o.reg_days_ago > rw) return false;
    const smin = intOrNull(f.staff_min); if (smin !== null && o.staff < smin) return false;
    const smax = intOrNull(f.staff_max); if (smax !== null && o.staff > smax) return false;
    const bmin = intOrNull(f.branches_min); if (bmin !== null && o.branches < bmin) return false;
    const bc = constraint(f.business_categories); if (bc && bc.map((x) => String(x).toLowerCase()).indexOf(String(o.category || '').toLowerCase()) < 0) return false;
    if (f.has_gst === 'yes' && !o.gst) return false;
    if (f.has_gst === 'no' && o.gst) return false;
    if (f.has_paid === 'yes' && !o.paid) return false;
    if (f.has_paid === 'no' && o.paid) return false;
    const aw = intOrNull(f.active_within_days); if (aw !== null && !(o.last_event_days_ago !== null && o.last_event_days_ago <= aw)) return false;
    const iw = intOrNull(f.inactive_for_days); if (iw !== null && !(o.last_event_days_ago === null || o.last_event_days_ago > iw)) return false;
    const src = constraint(f.install_sources); if (src && src.indexOf(norm(o.install_source)) < 0 && src.indexOf(o.install_source) < 0) return false;
    if (f.referral === 'referred' && !o.referral) return false;
    if (f.referral === 'not_referred' && o.referral) return false;
    const inc = list(f.include_org_ids); if (inc.length && inc.indexOf(o.org_id) < 0) return false;
    const exc = list(f.exclude_org_ids); if (exc.length && exc.indexOf(o.org_id) >= 0) return false;
    return true;
  }
  const ROLES = { admins: [1], admins_managers: [1, 2], everyone: [1, 2, 3] };
  function recipientsFor(role, f) {
    const out = [];
    S.orgs.forEach((o) => {
      if (!orgMatches(o, f)) return;
      o.users.forEach((u) => {
        if (ROLES[role].indexOf(u.role_id) < 0) return;
        if (!(u.status === 1 || (o.status !== 1 && u.status === 0))) return;
        if (u.role_id === 3 && f.field_staff === 'yes' && !u.is_field_staff) return;
        if (u.role_id === 3 && f.field_staff === 'no' && u.is_field_staff) return;
        const pl = constraint(f.platforms); if (pl && !u.devices.some((d) => pl.indexOf(d) >= 0)) return;
        if (f.only_with_device === true && !u.devices.length) return;
        const av = constraint(f.app_versions); if (av && av.indexOf(u.app_version) < 0) return;
        out.push({ o, u });
      });
    });
    return out;
  }
  function preview(role, f) {
    const r = recipientsFor(role, f || {});
    const orgs = new Set(r.map((x) => x.o.org_id));
    const by = { 1: 0, 2: 0, 3: 0 }, plat = { android: 0, ios: 0 };
    let withDev = 0;
    r.forEach(({ u }) => { by[u.role_id] += 1; if (u.devices.length) withDev += 1; u.devices.forEach((d) => { plat[d] += 1; }); });
    return { organizations: orgs.size, recipients: r.length, with_device: withDev, without_device: r.length - withDev, by_role: by, by_platform: plat,
      sample_orgs: Array.from(new Set(r.map((x) => x.o.name))).slice(0, 5) };
  }

  /* ── broadcasts ── */
  const nowIso = () => new Date(S.now()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  function view(b) {
    const read = b.recipients.filter((r) => r.read_at).length;
    return {
      broadcast_id: b.broadcast_id, title: b.title, body: b.body, image_url: b.image_key ? apiBase + '/gen-dashboard/__broadcasts/img/' + b.image_key + '.png' : null, image_key: b.image_key,
      link_url: b.link_url, link_label: b.link_label, audience_role: b.audience_role, filters: b.filters, status: b.status, scheduled_at: b.scheduled_at, last_sent_at: b.last_sent_at,
      send_count: b.send_count, recipient_count: b.recipients.length, read_count: read, unread_count: b.recipients.length - read,
      push_sent: b.recipients.filter((r) => r.push_status === 'sent').length, push_failed: b.recipients.filter((r) => r.push_status === 'failed').length,
      no_device: b.recipients.filter((r) => r.push_status === 'no_device').length, created_by: b.created_by, created_at: b.created_at, updated_at: b.updated_at,
    };
  }
  function snapshot(b) {
    b.recipients = recipientsFor(b.audience_role, b.filters).map(({ o, u }) => ({
      user_id: u.user_id, name: u.name, role_id: u.role_id, org_id: o.org_id, org_name: o.name, mobile_number: u.mobile_number, email: u.email,
      push_status: null, pushed_at: null, read_at: null, _dev: u.devices.length > 0,
    }));
  }
  function pushRound(b) {
    const t = nowIso();
    b.recipients.forEach((r) => { r.push_status = r._dev ? 'sent' : 'no_device'; r.pushed_at = t; r.read_at = null; });
  }
  function startSend(b) {
    b.send_started_at = nowIso();
    if (b.status !== 'sent' && !b.recipients.length) snapshot(b);
    if (S.hold) { b.status = 'sending'; S.held.push(b.broadcast_id); return; }
    finishSend(b);
  }
  function finishSend(b) { pushRound(b); b.status = 'sent'; b.last_sent_at = nowIso(); b.send_count += 1; b.updated_at = nowIso(); }
  function seedBroadcast(o) {
    const b = Object.assign({ broadcast_id: 'b' + String(++S.seq).padStart(4, '0') + '-0000-4000-8000-000000000000', title: '', body: '', image_key: null, link_url: null, link_label: null,
      audience_role: 'admins', filters: {}, status: 'sent', scheduled_at: null, last_sent_at: null, send_count: 0, recipients: [], created_by: 'admin@clockyn.test', created_at: nowIso(), updated_at: nowIso(), deleted: false }, o);
    S.items.push(b);
    return b;
  }
  function seedBroadcasts() {
    const day = (n) => new Date(Date.now() + n * 86400000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const sent = seedBroadcast({ title: 'Happy New Year from Clockyn', body: 'Wishing you a year of on-time shifts and happy teams.\nThank you for trusting Clockyn.', audience_role: 'admins', filters: { states: ['tamilnadu'] }, scheduled_at: day(-3), created_at: day(-4) });
    snapshot(sent); pushRound(sent); sent.send_count = 1; sent.last_sent_at = day(-3);
    sent.recipients.slice(0, 2).forEach((r, i) => { r.read_at = day(-2.9 + i * 0.01); });
    sent.recipients[3].push_status = 'failed';
    const sch = seedBroadcast({ title: 'New offers on Prime plans', body: 'Upgrade to Prime this month and get two extra months free.', status: 'scheduled', audience_role: 'admins_managers', filters: { plan_states: ['trial_active', 'trial_expired'] }, scheduled_at: day(3) });
        seedBroadcast({ title: 'We are now on Instagram', body: 'Follow us for tips and updates.', status: 'missed', link_url: 'https://instagram.com/clockyn', link_label: 'Join us', audience_role: 'everyone', filters: { org_status: 'all' }, scheduled_at: day(-1) });
    seedBroadcast({ title: 'Cancelled promo', body: 'This promo was cancelled before it went out.', status: 'cancelled', filters: { has_paid: 'no' }, scheduled_at: day(5) });
  }

  function validate(b, partial) {
    const bad = (m) => [400, { detail: m }];
    if (!partial || 'title' in b) { const t = String(b.title == null ? '' : b.title).trim(); if (!t) return bad('Title is required'); if (t.length > 100) return bad('Title can be at most 100 characters'); }
    if (!partial || 'body' in b) { const t = String(b.body == null ? '' : b.body).trim(); if (!t) return bad('Message is required'); if (t.length > 1000) return bad('Message can be at most 1000 characters'); }
    if (b.link_url) { if (!/^https:\/\/[^\s]+$/.test(b.link_url)) return bad('Link must start with https://'); if (b.link_url.length > 500) return bad('Link is too long'); }
    if (b.link_label && String(b.link_label).length > 60) return bad('Link label can be at most 60 characters');
    if (b.audience_role !== undefined && !ROLES[b.audience_role]) return bad('audience_role must be admins, admins_managers or everyone');
    if (b.image_key && !S.images[b.image_key]) return bad('Unknown image. Upload it again.');
    return null;
  }
  function parseSchedule(b) {
    if (!b.scheduled_at) return [400, { detail: 'scheduled_at is required to schedule' }];
    const raw = String(b.scheduled_at), ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : raw + '+05:30');
    if (isNaN(ms)) return [400, { detail: 'scheduled_at is not a valid date' }];
    if (ms < S.now() + 60000) return [400, { detail: 'Scheduled time must be at least 1 minute in the future' }];
    return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  }

  function parseMultipart(buf, ctype) {
    const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(ctype || '');
    if (!m) return null;
    const text = buf.toString('latin1'), bound = '--' + (m[1] || m[2]);
    const parts = text.split(bound).slice(1, -1);
    for (const p of parts) {
      const head = p.slice(0, p.indexOf('\r\n\r\n'));
      if (/name="file"/.test(head)) {
        const fn = /filename="([^"]*)"/.exec(head), ct = /Content-Type:\s*([^\r\n]+)/i.exec(head);
        const bodyLen = p.length - head.length - 4 - 2;
        return { name: fn ? fn[1] : '', type: ct ? ct[1].trim() : '', size: Math.max(0, bodyLen) };
      }
    }
    return null;
  }

  /* returns [status, body] | [200, Buffer, 'image/png'] | null */
  function handle(method, path, q, raw, ctype, origin) {
    if (origin) apiBase = origin;
    const base = '/gen-dashboard/broadcasts';
    let body = {};
    if (path === '/gen-dashboard/__broadcasts/state' && method === 'POST') {
      try { body = raw && raw.length ? JSON.parse(raw.toString('utf8')) : {}; } catch { body = {}; }
      if (body.reset) fresh({ noSeed: !!body.noSeed });
      if ('hold' in body) S.hold = !!body.hold;
      if (body.finish) { S.held.forEach((id) => { const b = S.items.find((x) => x.broadcast_id === id); if (b && b.status === 'sending') finishSend(b); }); S.held = []; }
      if (body.markRead) { const b = S.items.find((x) => x.broadcast_id === body.markRead.id); if (b) b.recipients.slice(0, body.markRead.count).forEach((r) => { r.read_at = nowIso(); }); }
      if (body.failed) { const b = S.items.find((x) => x.broadcast_id === body.failed.id); if (b) b.recipients.slice(0, body.failed.count).forEach((r) => { r.push_status = 'failed'; }); }
      if (body.evil) {
        S.orgs.push(org('o99', '<img src=x onerror="window.__xss=1">Evil & Co "Ltd"', { state: '<b>Tamil Nadu</b>', district: 'Chennai', pincode: '600099', users: [user('u9901', '<script>window.__xss=2</script>Mallory', 1)] }));
      }
      return [200, { ok: true, ids: S.items.map((b) => b.broadcast_id) }];
    }
    if (path === '/gen-dashboard/__broadcasts/log') return [200, S.log];
    const mimg = /^\/gen-dashboard\/__broadcasts\/img\/(.+)\.png$/.exec(path);
    if (mimg) return [200, PNG, 'image/png'];
    if (path.indexOf(base) !== 0) return null;
    let rest = path.slice(base.length);
    if (rest === '/') return [404, { detail: 'Not Found' }];   /* the real routes have NO trailing slash */

    if (rest === '/image' && method === 'POST') {
      const f = parseMultipart(raw, ctype);
      S.log.push({ method, path, query: Object.fromEntries(q), body: { file: f } });
      if (!f) return [400, { detail: 'file is required' }];
      if (IMG_TYPES.indexOf(f.type) < 0) return [415, { detail: 'Only png, jpeg, webp or gif pictures are allowed' }];
      if (f.size > MAX_IMG) return [413, { detail: 'The picture is larger than 5 MB' }];
      const key = 'img' + (++S.imgSeq);
      S.images[key] = f;
      return [200, { image_key: key, image_url: apiBase + '/gen-dashboard/__broadcasts/img/' + key + '.png' }];
    }
    if (raw && raw.length && ctype && /json/i.test(ctype)) { try { body = JSON.parse(raw.toString('utf8')); } catch { body = {}; } }
    S.log.push({ method, path, query: Object.fromEntries(q), body });

    if (rest === '/filter-options' && method === 'GET') return [200, filterOptions()];
    if (rest === '/audience-preview' && method === 'POST') {
      if (!ROLES[body.audience_role]) return [400, { detail: 'audience_role must be admins, admins_managers or everyone' }];
      return [200, preview(body.audience_role, body.filters || {})];
    }
    if (rest === '' && method === 'POST') {
      const err = validate(body, false); if (err) return err;
      if (['now', 'schedule'].indexOf(body.send_mode) < 0) return [400, { detail: 'send_mode must be now or schedule' }];
      const role = body.audience_role || 'admins';
      let sch = nowIso();
      if (body.send_mode === 'schedule') { sch = parseSchedule(body); if (Array.isArray(sch)) return sch; }
      if (!preview(role, body.filters || {}).recipients) return [400, { detail: 'No recipients match these filters' }];
      const b = seedBroadcast({ title: body.title.trim(), body: body.body.trim(), image_key: body.image_key || null, link_url: body.link_url || null, link_label: body.link_label || null,
        audience_role: role, filters: body.filters || {}, status: 'scheduled', scheduled_at: sch });
      if (body.send_mode === 'now') startSend(b);
      return [200, view(b)];
    }
    if (rest === '' && method === 'GET') {
      const st = q.get('status') || 'all', text = String(q.get('q') || '').toLowerCase();
      const limit = Number(q.get('limit') || 50), offset = Number(q.get('offset') || 0);
      const all = S.items.filter((b) => !b.deleted && (st === 'all' || b.status === st) && (!text || (b.title + ' ' + b.body).toLowerCase().indexOf(text) >= 0))
        .sort((a, b) => (b.created_at < a.created_at ? -1 : b.created_at > a.created_at ? 1 : S.items.indexOf(b) - S.items.indexOf(a)));
      return [200, { items: all.slice(offset, offset + limit).map(view), total: all.length }];
    }
    const m = /^\/([^/]+)(\/cancel|\/recipients)?$/.exec(rest);
    if (!m) return [404, { detail: 'Not Found' }];
    const b = S.items.find((x) => x.broadcast_id === m[1] && !x.deleted);
    if (!b) return [404, { detail: 'Broadcast not found' }];

    if (m[2] === '/recipients' && method === 'GET') {
      const state = q.get('state') || 'all', text = String(q.get('q') || '').toLowerCase();
      const limit = Number(q.get('limit') || 50), offset = Number(q.get('offset') || 0);
      const f = { all: () => true, read: (r) => !!r.read_at, unread: (r) => !r.read_at, failed: (r) => r.push_status === 'failed', no_device: (r) => r.push_status === 'no_device' }[state];
      if (!f) return [400, { detail: 'state must be all, read, unread, failed or no_device' }];
      const all = b.recipients.filter((r) => f(r) && (!text || [r.name, r.org_name, r.mobile_number, r.email].some((x) => String(x || '').toLowerCase().indexOf(text) >= 0)));
      return [200, { items: all.slice(offset, offset + limit).map(({ _dev, ...r }) => r), total: all.length }];
    }
    if (m[2] === '/cancel' && method === 'POST') {
      if (b.status !== 'scheduled') return [409, { detail: 'Only a scheduled broadcast can be cancelled' }];
      b.status = 'cancelled'; b.updated_at = nowIso();
      return [200, view(b)];
    }
    if (!m[2] && method === 'GET') return [200, view(b)];
    if (!m[2] && method === 'DELETE') { b.deleted = true; return [200, { success: true }]; }
    if (!m[2] && method === 'PUT') {
      if (b.status === 'sending') return [409, { detail: 'This broadcast is being sent right now. Try again in a minute.' }];
      const err = validate(body, true); if (err) return err;
      if (b.status === 'sent' && ('audience_role' in body || 'filters' in body)) return [400, { detail: 'The audience of a sent broadcast cannot be changed' }];
      const before = JSON.stringify([b.title, b.body, b.link_url, b.link_label, b.image_key]);
      ['title', 'body', 'link_url', 'link_label'].forEach((k) => { if (k in body) b[k] = body[k] === null ? null : String(body[k]).trim() || null; });
      if ('image_key' in body) b.image_key = body.image_key || null;
      const changed = before !== JSON.stringify([b.title, b.body, b.link_url, b.link_label, b.image_key]);
      if (b.status !== 'sent') {
        if ('audience_role' in body) b.audience_role = body.audience_role;
        if ('filters' in body) b.filters = body.filters || {};
      }
      b.updated_at = nowIso();
      if (b.status === 'sent') { if (!changed && body.resend !== true) return [200, view(b)]; b.recipients.forEach((r) => { r.read_at = null; }); finishSend(b); return [200, view(b)]; }
      if (body.send_mode === 'now') {
        if (!preview(b.audience_role, b.filters).recipients) return [400, { detail: 'No recipients match these filters' }];
        b.recipients = []; b.scheduled_at = nowIso(); startSend(b);
      } else if (body.send_mode === 'schedule') {
        const sch = parseSchedule(body); if (Array.isArray(sch)) return sch;
        b.scheduled_at = sch; b.status = 'scheduled';
      }
      return [200, view(b)];
    }
    return [404, { detail: 'Not Found' }];
  }

  fresh();
  return { handle, reset: () => fresh() };
}

module.exports = { createBroadcastMock };
