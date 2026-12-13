/* Clockyn console: Broadcasts page (pages/broadcasts.html). Marketing messages to all app clients: in-app inbox message + push notification.
 *
 * API (prefix /gen-dashboard/broadcasts, operator routes, called with plain fetch(API_BASE + ...): js/operator-session.js adds the credential
 * and ends the session on a 401, exactly like every other page):
 *   GET  /filter-options            POST /audience-preview {audience_role, filters}     POST /image (multipart "file")
 *   POST /  create {title, body, image_key?, link_url?, link_label?, audience_role, filters, send_mode: now|schedule, scheduled_at?}
 *   GET  /?status=&q=&limit=&offset=     GET /{id}      PUT /{id}      POST /{id}/cancel      DELETE /{id}      GET /{id}/recipients?state=&q=&limit=&offset=
 * The collection route is called WITH a trailing slash (`/gen-dashboard/broadcasts/`), as the contract writes it.
 * Every value that comes from the server or the operator is HTML-escaped (esc) before it goes into markup; text fields use .value / .textContent.
 */
(function () {
  'use strict';

  var BASE = '/gen-dashboard/broadcasts';
  var NONE = '__none__';
  var PAGE = 20;
  var IST_MS = 330 * 60000;
  var $ = function (id) { return document.getElementById(id); };

  /* ───────────────────────── helpers ───────────────────────── */
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function num(n) { return Number(n || 0).toLocaleString('en-IN'); }
  function plural(n, one, many) { return num(n) + ' ' + (Number(n) === 1 ? one : many); }
  function fmtIST(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) + ' IST';
  }
  function istDateStr(ms) { return new Date(ms + IST_MS).toISOString().slice(0, 10); }
  function istTimeStr(ms) { return new Date(ms + IST_MS).toISOString().slice(11, 16); }
  function istToIso(dateStr, timeStr) {                 /* "2031-03-15" + "09:30" read as Indian time -> "2031-03-15T04:00:00Z" */
    var d = dateStr.split('-').map(Number), t = timeStr.split(':').map(Number);
    return new Date(Date.UTC(d[0], d[1] - 1, d[2], t[0], t[1] || 0) - IST_MS).toISOString().replace(/\.\d{3}Z$/, 'Z');
  }
  function debounce(fn, ms) { var t; return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); }; }

  var ICONS = {
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>',
    megaphone: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
    pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
    ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
    eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    download: '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    sheet: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 13h2"/><path d="M14 13h2"/><path d="M8 17h2"/><path d="M14 17h2"/>',
    filetext: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>'
  };
  function ico(name, cls) { return '<svg class="ico ' + (cls || 'ico-sm') + '" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>'; }

  var toastTimer = null;
  function showToast(msg, ok) {
    var t = $('toast');
    t.textContent = msg;
    t.style.background = ok === false ? '#dc2626' : '#238636';
    t.style.opacity = '1'; t.style.transform = 'translateY(0)';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.style.opacity = '0'; t.style.transform = 'translateY(8px)'; }, ok === false ? 5200 : 3200);
  }

  /* ───────────────────────── API ───────────────────────── */
  function detailText(data) {
    if (!data) return '';
    if (typeof data.detail === 'string') return data.detail;
    if (Array.isArray(data.detail)) return data.detail.map(function (d) { return d && d.msg ? d.msg : ''; }).filter(Boolean).join('; ');
    if (data.detail && typeof data.detail.message === 'string') return data.detail.message;
    if (typeof data.message === 'string') return data.message;
    return '';
  }
  function api(method, path, body, signal) {
    var o = { method: method, cache: 'no-store', headers: {} };
    if (signal) o.signal = signal;
    if (typeof FormData !== 'undefined' && body instanceof FormData) o.body = body;
    else if (body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
    return fetch(API_BASE + BASE + path, o).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok) {
          var e = new Error(detailText(data) || (res.status === 403 ? 'You are not allowed to do this.' : 'The server answered with an error (' + res.status + '). Please try again.'));
          e.status = res.status;
          throw e;
        }
        return data;
      });
    }, function (err) {
      if (err && err.name === 'AbortError') throw err;
      var e = new Error('Could not reach the server. Check your connection and try again.');
      e.network = true;
      throw e;
    });
  }

  /* ───────────────────────── labels ───────────────────────── */
  var ROLE_LABEL = { admins: 'Admins only', admins_managers: 'Admins + managers', everyone: 'Everyone' };
  var ROLE_NAME = { 1: 'Admin', 2: 'Manager', 3: 'Staff' };
  var PLAN_STATE_LABEL = { trial_active: 'Trial active', trial_expired: 'Trial expired', paid_active: 'Paid active', paid_expired: 'Paid expired', no_plan: 'No plan' };
  var PLAN_STATE_HINT = { trial_active: 'Free trial is running', trial_expired: 'Free trial is over and no paid plan', paid_active: 'Paid plan is running', paid_expired: 'Had a paid plan, now over', no_plan: 'Never started a trial or plan' };
  var STATUS = {
    scheduled: { label: 'Scheduled', cls: 'badge-blue' }, sending: { label: 'Sending', cls: 'badge-orange' }, sent: { label: 'Sent', cls: 'badge-green' },
    missed: { label: 'Missed', cls: 'badge-red' }, cancelled: { label: 'Cancelled', cls: 'badge-gray' }
  };
  var ORG_STATUS_LABEL = { active: 'Active clients', inactive: 'Inactive clients', all: 'All clients (active and inactive)' };
  var TRI = { any: 'Any', yes: 'Yes', no: 'No' };

  /* ───────────────────────── state ───────────────────────── */
  var S = {
    opts: null, optsError: '', optsLoading: false,
    F: defaultFilters(), role: 'admins',
    image: { key: null, url: null, busy: false },
    edit: null,                      /* {id, status, recipientCount, readCount, unreadCount, sendCount} while editing an existing broadcast */
    pv: { state: 'idle', data: null }, pvSeq: 0, pvAbort: null,
    mode: 'now', submitting: false, tab: 'compose', prevMode: 'push',
    list: { items: [], total: 0, offset: 0, status: 'all', q: '', loaded: false, seq: 0, error: '' },
    rc: { id: null, item: null, state: 'all', q: '', offset: 0, seq: 0 }
  };

  function defaultFilters() {
    return {
      org_status: 'active', states: [], districts: [], pincodes: [], plan_states: [], plan_ids: [], ends_within_days: '', expired_within_days: '', has_paid: 'any',
      registered_from: '', registered_to: '', registered_within_days: '', active_within_days: '', inactive_for_days: '',
      staff_min: '', staff_max: '', branches_min: '', business_categories: [], has_gst: 'any', referral: 'any', field_staff: 'any',
      platforms: [], only_with_device: false, app_versions: [], install_sources: [], include_org_ids: '', exclude_org_ids: ''
    };
  }

  var GROUPS = [
    { id: 'location', title: 'Location', open: true, keys: ['states', 'districts', 'pincodes'] },
    { id: 'plan', title: 'Plan & billing', open: true, keys: ['org_status', 'plan_states', 'plan_ids', 'has_paid', 'ends_within_days', 'expired_within_days'] },
    { id: 'activity', title: 'Activity', keys: ['registered_within_days', 'registered_from', 'registered_to', 'active_within_days', 'inactive_for_days'] },
    { id: 'company', title: 'Company profile', keys: ['staff_min', 'staff_max', 'branches_min', 'business_categories', 'has_gst', 'referral', 'field_staff'] },
    { id: 'device', title: 'Device & app', keys: ['platforms', 'only_with_device', 'app_versions', 'install_sources'] },
    { id: 'advanced', title: 'Advanced', keys: ['include_org_ids', 'exclude_org_ids'] }
  ];
  var NUM_KEYS = ['ends_within_days', 'expired_within_days', 'registered_within_days', 'active_within_days', 'inactive_for_days', 'staff_min', 'staff_max', 'branches_min'];
  var DATE_KEYS = ['registered_from', 'registered_to'];
  var TRI_KEYS = ['has_paid', 'has_gst', 'referral', 'field_staff'];
  var LIST_KEYS = ['plan_states', 'platforms'];

  /* multi-select dropdowns: where their options come from */
  var MSCFG = {
    states: { label: 'State', all: 'All states', none: true, parent: null },
    districts: { label: 'District', all: 'All districts', none: true, parent: 'states', parentHint: 'Choose a state first' },
    pincodes: { label: 'Pincode', all: 'All pincodes', none: true, parent: 'districts', parentHint: 'Choose a district first' },
    business_categories: { label: 'Business category', all: 'All categories', none: false },
    app_versions: { label: 'App version', all: 'All versions', none: false },
    install_sources: { label: 'Install source', all: 'All sources', none: false }
  };

  /* ───────────────────────── filters: object <-> model ───────────────────────── */
  function parseIds(text) {
    var seen = {}, out = [];
    String(text || '').split(/[\s,;]+/).forEach(function (x) { if (x && !seen[x]) { seen[x] = 1; out.push(x); } });
    return out;
  }
  function buildFilters() {
    var F = S.F, f = {};
    if (F.org_status !== 'active') f.org_status = F.org_status;
    ['states', 'districts', 'pincodes', 'business_categories', 'app_versions', 'install_sources', 'plan_states', 'platforms'].forEach(function (k) { if (F[k].length) f[k] = F[k].slice(); });
    if (F.plan_ids.length) f.plan_ids = F.plan_ids.map(Number);
    NUM_KEYS.forEach(function (k) { if (/^\d+$/.test(String(F[k]).trim())) f[k] = parseInt(F[k], 10); });
    DATE_KEYS.forEach(function (k) { if (F[k]) f[k] = F[k]; });
    TRI_KEYS.forEach(function (k) { if (F[k] !== 'any') f[k] = F[k]; });
    if (F.only_with_device) f.only_with_device = true;
    ['include_org_ids', 'exclude_org_ids'].forEach(function (k) { var ids = parseIds(F[k]); if (ids.length) f[k] = ids; });
    return f;
  }
  function filtersFromObject(o) {
    var F = defaultFilters();
    o = o && typeof o === 'object' ? o : {};
    var arr = function (v) { return Array.isArray(v) ? v.filter(function (x) { return x !== null && x !== undefined && x !== ''; }).map(String) : []; };
    var noAll = function (v) { var a = arr(v); return a.indexOf('ALL') >= 0 ? [] : a; };
    if (['active', 'inactive', 'all'].indexOf(o.org_status) >= 0) F.org_status = o.org_status;
    ['states', 'districts', 'pincodes', 'business_categories', 'app_versions', 'install_sources', 'plan_states', 'platforms'].forEach(function (k) { F[k] = noAll(o[k]); });
    F.plan_ids = noAll(o.plan_ids);
    NUM_KEYS.forEach(function (k) { if (o[k] !== null && o[k] !== undefined && o[k] !== '') F[k] = String(o[k]); });
    DATE_KEYS.forEach(function (k) { if (o[k]) F[k] = String(o[k]); });
    TRI_KEYS.forEach(function (k) { if (['yes', 'no', 'referred', 'not_referred'].indexOf(o[k]) >= 0) F[k] = o[k]; });
    F.only_with_device = o.only_with_device === true;
    ['include_org_ids', 'exclude_org_ids'].forEach(function (k) { F[k] = arr(o[k]).join('\n'); });
    /* a child can only be set under a parent */
    if (!F.states.length) { F.districts = []; F.pincodes = []; }
    if (!F.districts.length) F.pincodes = [];
    return F;
  }
  function filterErrors() {
    var F = S.F, e = {};
    NUM_KEYS.forEach(function (k) { var v = String(F[k]).trim(); if (v !== '' && !/^\d{1,7}$/.test(v)) e[k] = 'Enter a whole number, 0 or more'; });
    if (!e.staff_min && !e.staff_max && F.staff_min !== '' && F.staff_max !== '' && Number(F.staff_min) > Number(F.staff_max)) e.staff_max = 'Maximum must not be below the minimum';
    if (F.registered_from && F.registered_to && F.registered_from > F.registered_to) e.registered_to = 'The end date must not be before the start date';
    return e;
  }

  /* option lists */
  function optList(key) {
    var o = S.opts;
    if (!o) return [];
    var F = S.F;
    function group(entries) {                /* defensive: the same key twice (should not happen) becomes one option, counts added */
      var by = {}, order = [];
      entries.forEach(function (x) {
        if (!x || x.key === undefined || x.key === null) return;
        var k = String(x.key), n = Number(x.count || 0);
        if (!by[k]) { by[k] = { key: k, label: String(x.label || k), count: 0, top: -1 }; order.push(k); }
        by[k].count += n;
        if (n > by[k].top) { by[k].top = n; by[k].label = String(x.label || k); }
      });
      return order.map(function (k) { return { key: k, label: by[k].label, count: by[k].count }; });
    }
    function stateOk(sk) {
      var real = F.states.filter(function (k) { return k !== NONE; });
      if (sk === undefined || sk === null) return true;
      if (!sk) return F.states.indexOf(NONE) >= 0;
      return real.indexOf(String(sk)) >= 0;
    }
    if (key === 'states') return group(o.states || []);
    if (key === 'districts') return group((o.districts || []).filter(function (d) { return stateOk(d.state_key); }).map(distShown));
    if (key === 'pincodes') {
      var dsel = F.districts.filter(function (k) { return k !== NONE; });
      /* a pincode belongs to a chosen district when its district_key is the district's option key ("state|district") or the bare district part */
      return group((o.pincodes || []).filter(function (p) {
        var dk = String(p.district_key), sk = String(p.state_key === undefined || p.state_key === null ? '' : p.state_key);
        return (dsel.indexOf(dk) >= 0 || dsel.indexOf(sk + '|' + dk) >= 0) && stateOk(p.state_key);
      }));
    }
    if (key === 'business_categories' || key === 'app_versions' || key === 'install_sources') return group(o[key] || []);
    return [];
  }
  /* the same district name in two states (two "Aurangabad") gets its state added so the operator can tell them apart */
  function distShown(d) {
    var same = ((S.opts && S.opts.districts) || []).filter(function (x) { return x && String(x.label || x.key) === String(d.label || d.key) && String(x.key) !== String(d.key); });
    if (!same.length) return d;
    var st = ((S.opts && S.opts.states) || []).filter(function (x) { return String(x.key) === String(d.state_key); })[0];
    var o = {}; for (var k in d) o[k] = d[k];
    o.label = String(d.label || d.key) + ' (' + (st ? st.label : d.state_key || 'no state') + ')';
    return o;
  }
  function allKnown(key) {
    var o = S.opts || {};
    if (key === 'states') return o.states || [];
    if (key === 'districts') return (o.districts || []).map(distShown);
    if (key === 'pincodes') return o.pincodes || [];
    return o[key] || [];
  }
  function labelOf(key, k) {
    if (k === NONE) return 'Not provided';
    var list = allKnown(key), best = null;
    for (var i = 0; i < list.length; i++) if (String(list[i].key) === String(k) && (!best || Number(list[i].count || 0) > Number(best.count || 0))) best = list[i];
    return best ? String(best.label || k) : String(k);
  }
  function planLabel(id) {
    var p = ((S.opts && S.opts.plans) || []).filter(function (x) { return String(x.plan_id) === String(id); })[0];
    return p ? String(p.label) : 'Plan ' + id;
  }

  /* human description of a filters object (compose summary, sent list) */
  function describeFilters(f) {
    f = f && typeof f === 'object' ? f : {};
    var out = [];
    var list = function (v) { return Array.isArray(v) ? v.filter(function (x) { return x !== 'ALL' && x !== null && x !== undefined && x !== ''; }) : []; };
    var names = function (key, v) { var l = list(v).map(function (k) { return labelOf(key, k); }); return l.length > 3 ? l.slice(0, 3).join(', ') + ' +' + (l.length - 3) : l.join(', '); };
    if (f.org_status && f.org_status !== 'active') out.push(ORG_STATUS_LABEL[f.org_status] || f.org_status);
    if (list(f.states).length) out.push(names('states', f.states));
    if (list(f.districts).length) out.push('District: ' + names('districts', f.districts));
    if (list(f.pincodes).length) out.push('Pincode: ' + names('pincodes', f.pincodes));
    if (list(f.plan_states).length) out.push(list(f.plan_states).map(function (k) { return PLAN_STATE_LABEL[k] || k; }).join(' / '));
    if (list(f.plan_ids).length) out.push('Plan: ' + list(f.plan_ids).map(planLabel).join(', '));
    if (isInt(f.ends_within_days)) out.push('plan ends within ' + f.ends_within_days + ' days');
    if (isInt(f.expired_within_days)) out.push('plan ended in last ' + f.expired_within_days + ' days');
    if (f.has_paid === 'yes') out.push('has paid before'); else if (f.has_paid === 'no') out.push('never paid');
    if (isInt(f.registered_within_days)) out.push('registered in last ' + f.registered_within_days + ' days');
    if (f.registered_from && f.registered_to) out.push('registered ' + f.registered_from + ' to ' + f.registered_to);
    else if (f.registered_from) out.push('registered from ' + f.registered_from);
    else if (f.registered_to) out.push('registered until ' + f.registered_to);
    if (isInt(f.active_within_days)) out.push('active in last ' + f.active_within_days + ' days');
    if (isInt(f.inactive_for_days)) out.push('no activity for ' + f.inactive_for_days + ' days');
    if (isInt(f.staff_min) && isInt(f.staff_max)) out.push(f.staff_min + ' to ' + f.staff_max + ' staff');
    else if (isInt(f.staff_min)) out.push(f.staff_min + '+ staff');
    else if (isInt(f.staff_max)) out.push('up to ' + f.staff_max + ' staff');
    if (isInt(f.branches_min)) out.push(f.branches_min + '+ branches');
    if (list(f.business_categories).length) out.push(names('business_categories', f.business_categories));
    if (f.has_gst === 'yes') out.push('with GST'); else if (f.has_gst === 'no') out.push('without GST');
    if (f.referral === 'referred') out.push('joined by referral'); else if (f.referral === 'not_referred') out.push('not referred');
    if (f.field_staff === 'yes') out.push('field staff only'); else if (f.field_staff === 'no') out.push('office staff only');
    if (list(f.platforms).length) out.push(list(f.platforms).map(function (p) { return p === 'ios' ? 'iOS' : p === 'android' ? 'Android' : p; }).join(' + '));
    if (f.only_with_device === true) out.push('has a device');
    if (list(f.app_versions).length) out.push('app ' + names('app_versions', f.app_versions));
    if (list(f.install_sources).length) out.push('from ' + names('install_sources', f.install_sources));
    if (list(f.include_org_ids).length) out.push(plural(list(f.include_org_ids).length, 'organisation', 'organisations') + ' added by ID');
    if (list(f.exclude_org_ids).length) out.push(plural(list(f.exclude_org_ids).length, 'organisation', 'organisations') + ' left out by ID');
    return out;
  }
  function isInt(v) { return v !== null && v !== undefined && v !== '' && isFinite(Number(v)); }

  /* ───────────────────────── modals ───────────────────────── */
  var modalStack = [];
  var FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  function visibleFocusables(root) {
    return Array.prototype.filter.call(root.querySelectorAll(FOCUSABLE), function (el) { return el.offsetWidth || el.offsetHeight || el.getClientRects().length; });
  }
  function openModal(id, opener, focusEl) {
    var ov = $(id);
    ov.classList.add('open');
    modalStack = modalStack.filter(function (m) { return m.id !== id; });
    modalStack.push({ id: id, opener: opener || document.activeElement });
    var target = focusEl || visibleFocusables(ov.querySelector('.modal-box'))[0];
    if (target) target.focus();
  }
  var modalGuards = {};
  function closeModal(id, force) {
    if (!force && modalGuards[id] && modalGuards[id]()) return false;
    var ov = $(id);
    if (!ov.classList.contains('open')) return true;
    ov.classList.remove('open');
    var rec = modalStack.filter(function (m) { return m.id === id; })[0];
    modalStack = modalStack.filter(function (m) { return m.id !== id; });
    if (rec && rec.opener && document.contains(rec.opener) && rec.opener.focus) rec.opener.focus();
    return true;
  }
  document.addEventListener('keydown', function (e) {
    if (!modalStack.length) return;
    var top = modalStack[modalStack.length - 1], ov = $(top.id);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeModal(top.id); return; }
    if (e.key === 'Tab') {
      var f = visibleFocusables(ov.querySelector('.modal-box'));
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || !ov.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !ov.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
    }
  }, true);
  ['cf-modal', 'rc-modal'].forEach(function (id) {
    $(id).addEventListener('mousedown', function (e) { if (e.target === $(id)) closeModal(id); });
  });

  /* ───────────────────────── multi-select dropdowns ───────────────────────── */
  var MS = {};                                  /* key -> {root, trigger, panel, list, search, hint, valueEl} */
  var LIST_LIMIT = 150;

  function msMarkup(key) {
    var c = MSCFG[key];
    return '<div class="bc-field"><label for="f-' + key + '" id="lbl-f-' + key + '">' + esc(c.label) + '</label>' +
      '<div class="ms" data-ms="' + key + '">' +
        '<button type="button" class="ms-trigger" id="f-' + key + '" aria-haspopup="true" aria-expanded="false" aria-controls="ms-panel-' + key + '" aria-labelledby="lbl-f-' + key + ' ms-val-' + key + '">' +
          '<span class="ms-value is-all" id="ms-val-' + key + '">' + esc(c.all) + '</span><span class="ms-caret" aria-hidden="true"></span></button>' +
        '<div class="ms-panel" id="ms-panel-' + key + '" role="group" aria-label="' + esc(c.label) + ' options" tabindex="-1" hidden>' +
          '<input type="search" class="ms-search" aria-label="Search ' + esc(c.label.toLowerCase()) + '" placeholder="Search…" autocomplete="off" />' +
          '<div class="ms-list"></div>' +
          '<div class="ms-foot"><button type="button" class="btn btn-ghost btn-sm ms-clear">Select all</button><button type="button" class="btn btn-primary btn-sm ms-done">Done</button></div>' +
        '</div></div>' +
      '<div class="ms-hint" id="ms-hint-' + key + '"></div></div>';
  }

  function msInit(key) {
    var root = document.querySelector('.ms[data-ms="' + key + '"]');
    var m = MS[key] = { key: key, root: root, trigger: root.querySelector('.ms-trigger'), panel: root.querySelector('.ms-panel'), list: root.querySelector('.ms-list'),
      search: root.querySelector('.ms-search'), valueEl: root.querySelector('.ms-value'), hint: $('ms-hint-' + key) };
    m.trigger.addEventListener('click', function () { if (root.classList.contains('open')) msClose(key, true); else msOpen(key); });
    m.trigger.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!root.classList.contains('open')) { e.stopPropagation(); msOpen(key); } }
    });
    m.search.addEventListener('input', function () { msRenderList(key); });
    m.list.addEventListener('change', function (e) {
      var cb = e.target;
      if (!cb || !cb.classList || !cb.classList.contains('ms-cb')) return;
      var k = cb.getAttribute('data-k'), sel = S.F[key].slice();
      if (k === '__all__') sel = [];
      else if (cb.checked) { if (sel.indexOf(k) < 0) sel.push(k); }
      else sel = sel.filter(function (x) { return x !== k; });
      msSet(key, sel);
    });
    root.querySelector('.ms-clear').addEventListener('click', function () { msSet(key, []); m.trigger.focus(); msClose(key, false); });
    root.querySelector('.ms-done').addEventListener('click', function () { msClose(key, true); });
    root.addEventListener('keydown', function (e) {
      if (!root.classList.contains('open')) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); msClose(key, true); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        if (!m.panel.contains(document.activeElement) && document.activeElement !== m.trigger) return;
        var items = Array.prototype.slice.call(m.panel.querySelectorAll('.ms-search:not([hidden]), .ms-cb'));
        if (!items.length) return;
        var i = items.indexOf(document.activeElement);
        e.preventDefault();
        if (e.key === 'ArrowDown') i = Math.min(items.length - 1, i + 1);
        else if (e.key === 'ArrowUp') i = Math.max(0, i - 1);
        else if (e.key === 'Home') i = 0; else i = items.length - 1;
        items[i].focus();
      }
    });
    m.panel.addEventListener('focusout', function (e) {
      if (!e.relatedTarget || (!root.contains(e.relatedTarget))) { if (e.relatedTarget) msClose(key, false); }
    });
    msRefresh(key);
  }

  function msOpen(key) {
    var m = MS[key];
    if (m.trigger.disabled) return;
    Object.keys(MS).forEach(function (k) { if (k !== key) msClose(k, false); });
    m.search.value = '';
    m.root.classList.add('open');
    m.trigger.setAttribute('aria-expanded', 'true');
    m.panel.hidden = false;
    m.panel.classList.remove('ms-right');
    msRenderList(key);
    var r = m.panel.getBoundingClientRect();
    var bound = m.root.closest('.bc-gbody') || document.body, br = bound.getBoundingClientRect();
    if (r.right > Math.min(window.innerWidth - 8, br.right)) m.panel.classList.add('ms-right');
    var first = !m.search.hidden ? m.search : m.panel.querySelector('.ms-cb');
    if (first) first.focus();
  }
  function msClose(key, restoreFocus) {
    var m = MS[key];
    if (!m || !m.root.classList.contains('open')) return;
    m.root.classList.remove('open');
    m.trigger.setAttribute('aria-expanded', 'false');
    m.panel.hidden = true;
    if (restoreFocus) m.trigger.focus();
  }
  function msOptions(key) {
    var list = optList(key), known = {};
    list.forEach(function (o) { known[o.key] = 1; });
    S.F[key].forEach(function (k) { if (k !== NONE && !known[k]) list.push({ key: k, label: labelOf(key, k), count: null }); });   /* selected earlier, no longer listed */
    return list;
  }
  function msRenderList(key) {
    var m = MS[key], c = MSCFG[key], sel = S.F[key], opts = msOptions(key);
    var q = m.search.value.trim().toLowerCase();
    m.search.hidden = opts.length <= 8;
    var shown = q ? opts.filter(function (o) { return o.label.toLowerCase().indexOf(q) >= 0 || o.key.toLowerCase().indexOf(q) >= 0; }) : opts;
    var html = '';
    var opt = function (k, label, count, special) {
      return '<label class="ms-opt' + (special ? ' is-special' : '') + '"><input type="checkbox" class="ms-cb" data-k="' + esc(k) + '"' +
        ((k === '__all__' ? !sel.length : sel.indexOf(k) >= 0) ? ' checked' : '') + ' /><span class="lbl">' + esc(label) + '</span>' +
        (count !== null && count !== undefined ? '<span class="cnt">' + esc(num(count)) + '</span>' : '') + '</label>';
    };
    if (!q) html += opt('__all__', c.all, null, true);
    shown.slice(0, LIST_LIMIT).forEach(function (o) { html += opt(o.key, o.label, o.count, false); });
    if (!q && c.none) html += opt(NONE, 'Not provided', null, true);
    if (!shown.length && !(c.none && !q)) html += '<div class="ms-note">' + (q ? 'Nothing matches “' + esc(q) + '”.' : 'No options yet.') + '</div>';
    if (shown.length > LIST_LIMIT) html += '<div class="ms-note">' + esc(num(shown.length - LIST_LIMIT)) + ' more. Type to narrow the list.</div>';
    m.list.innerHTML = html;
    m.root.querySelector('.ms-clear').textContent = 'Select all';
  }
  function msDisabled(key) {
    var c = MSCFG[key];
    if (S.optsLoading && !S.opts) return true;
    if (!S.opts && S.optsError) return true;
    if (c.parent && !S.F[c.parent].length) return true;
    return false;
  }
  function msRefresh(key) {
    var m = MS[key], c = MSCFG[key], sel = S.F[key];
    if (!m) return;
    var dis = msDisabled(key);
    m.trigger.disabled = dis;
    if (dis && m.root.classList.contains('open')) msClose(key, false);
    var text;
    if (!sel.length) text = c.all;
    else if (sel.length <= 2) text = sel.map(function (k) { return labelOf(key, k); }).join(', ');
    else text = sel.length + ' selected';
    m.valueEl.textContent = text;
    m.valueEl.classList.toggle('is-all', !sel.length);
    var hint = '';
    if (!S.opts && S.optsLoading) hint = 'Loading…';
    else if (!S.opts && S.optsError) hint = 'Lists not loaded';
    else if (c.parent && !S.F[c.parent].length) hint = c.parentHint + ' (it is “All”)';
    else if (S.opts && !optList(key).length && !msOptions(key).length && key !== 'states') hint = 'No options under this selection';
    m.hint.textContent = hint;
    if (m.root.classList.contains('open')) syncChecks(key);
  }
  function msSet(key, sel) {
    S.F[key] = sel;
    if (key === 'states') { S.F.districts = []; S.F.pincodes = []; }      /* changing a parent resets the children; "All" in a parent = children All and locked */
    if (key === 'districts') S.F.pincodes = [];
    Object.keys(MS).forEach(msRefresh);
    syncChecks(key);
    onFiltersChanged();
  }
  function syncChecks(key) {
    var m = MS[key], sel = S.F[key];
    Array.prototype.forEach.call(m.list.querySelectorAll('.ms-cb'), function (cb) {
      var k = cb.getAttribute('data-k');
      cb.checked = k === '__all__' ? !sel.length : sel.indexOf(k) >= 0;
    });
  }
  document.addEventListener('pointerdown', function (e) {
    Object.keys(MS).forEach(function (k) { if (MS[k].root.classList.contains('open') && !MS[k].root.contains(e.target)) msClose(k, false); });
  });

  /* ───────────────────────── filter panel ───────────────────────── */
  function numField(key, label, hint) {
    return '<div class="bc-field" id="fld-' + key + '"><label for="f-' + key + '">' + esc(label) + '</label>' +
      '<input type="number" id="f-' + key + '" min="0" step="1" inputmode="numeric" aria-describedby="f-' + key + '-err' + (hint ? ' f-' + key + '-hint' : '') + '" />' +
      (hint ? '<div class="form-hint" id="f-' + key + '-hint">' + esc(hint) + '</div>' : '') + '<div class="field-error" id="f-' + key + '-err" role="alert"></div></div>';
  }
  function dateField(key, label) {
    return '<div class="bc-field" id="fld-' + key + '"><label for="f-' + key + '">' + esc(label) + '</label><input type="date" id="f-' + key + '" aria-describedby="f-' + key + '-err" />' +
      '<div class="field-error" id="f-' + key + '-err" role="alert"></div></div>';
  }
  function segField(key, label, items) {         /* items: [[value, text]] */
    return '<div class="bc-field"><span class="field-label" id="lbl-f-' + key + '">' + esc(label) + '</span><div class="bc-seg" role="radiogroup" aria-labelledby="lbl-f-' + key + '">' +
      items.map(function (it) { return '<label><input type="radio" name="f-' + key + '" value="' + esc(it[0]) + '" /><span>' + esc(it[1]) + '</span></label>'; }).join('') + '</div></div>';
  }
  function chipsField(key, label, items, hint, wrapId) {
    return '<div class="bc-field" id="' + (wrapId || 'fld-' + key) + '"><span class="field-label" id="lbl-f-' + key + '">' + esc(label) + '</span><div class="bc-chks" role="group" aria-labelledby="lbl-f-' + key + '">' +
      items.map(function (it) { return '<label class="bc-chk"' + (it[2] ? ' title="' + esc(it[2]) + '"' : '') + '><input type="checkbox" name="f-' + key + '" value="' + esc(it[0]) + '" /><span>' + esc(it[1]) + '</span></label>'; }).join('') + '</div>' +
      (hint ? '<div class="form-hint">' + esc(hint) + '</div>' : '') + '</div>';
  }
  function idsField(key, label) {
    return '<div class="bc-field" id="fld-' + key + '"><label for="f-' + key + '">' + esc(label) + '</label><textarea id="f-' + key + '" rows="3" spellcheck="false" autocomplete="off" placeholder="one organisation ID per line, or separated by commas"></textarea></div>';
  }
  function triField(key, label) { return segField(key, label, [['any', 'Any'], ['yes', 'Yes'], ['no', 'No']]); }

  function renderFilterPanel() {
    var html = '<div class="bc-opt-error hidden" id="bc-opt-error" role="alert"><span id="bc-opt-error-text"></span><button type="button" class="btn btn-ghost btn-sm" id="bc-opt-retry">Try again</button></div>';
    var body = {
      location: '<div class="bc-fields geo">' + msMarkup('states') + msMarkup('districts') + msMarkup('pincodes') + '</div>' +
        '<div class="form-hint" style="margin-top:-6px">Choosing “All” in one list sets every list below it to “All”. Changing a list resets the lists below it.</div>',
      plan: segField('org_status', 'Client status', [['active', 'Active clients'], ['inactive', 'Inactive clients'], ['all', 'All clients']]) +
        chipsField('plan_states', 'Plan state', Object.keys(PLAN_STATE_LABEL).map(function (k) { return [k, PLAN_STATE_LABEL[k], PLAN_STATE_HINT[k]]; }), 'Trial = free trial. Several can be ticked: a client matching any of them is included.') +
        '<div id="fld-plan_ids"></div>' + triField('has_paid', 'Has paid before') +
        '<div class="bc-fields">' + numField('ends_within_days', 'Plan or trial ends within (days)', 'Includes today') + numField('expired_within_days', 'Plan or trial ended in the last (days)') + '</div>',
      activity: '<div class="bc-fields">' + numField('registered_within_days', 'Registered in the last (days)') + dateField('registered_from', 'Registered from') + dateField('registered_to', 'Registered until') + '</div>' +
        '<div class="bc-fields">' + numField('active_within_days', 'Used the app in the last (days)', 'Organisation had app activity') + numField('inactive_for_days', 'No app activity for (days)', 'Organisation was silent') + '</div>',
      company: '<div class="bc-fields">' + numField('staff_min', 'Staff and managers, at least') + numField('staff_max', 'Staff and managers, at most') + numField('branches_min', 'Branches, at least') + '</div>' +
        '<div class="bc-fields">' + msMarkup('business_categories') + '</div>' +
        triField('has_gst', 'Has a GST number') + segField('referral', 'Signed up through a referral', [['any', 'Any'], ['referred', 'Referred'], ['not_referred', 'Not referred']]) +
        triField('field_staff', 'Field staff') + '<div class="form-hint" style="margin-top:-12px">Field staff only affects the “Everyone” audience (staff).</div>',
      device: chipsField('platforms', 'Phone platform', [['android', 'Android'], ['ios', 'iOS']], 'Recipient has the app on that platform.') +
        '<label class="bc-switch"><input type="checkbox" id="f-only_with_device" /><span>Only people who have a device<small>Skip people who would only see the message in the app inbox.</small></span></label>' +
        '<div class="bc-fields">' + msMarkup('app_versions') + msMarkup('install_sources') + '</div>',
      advanced: '<div class="bc-fields" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">' + idsField('include_org_ids', 'Always include these organisations (IDs)') + idsField('exclude_org_ids', 'Never include these organisations (IDs)') + '</div>' +
        '<div class="form-hint" style="margin-top:-6px">IDs from the Organizations page. Leaving the first box empty means no restriction.</div>'
    };
    GROUPS.forEach(function (g) {
      html += '<details class="bc-group" id="grp-' + g.id + '"' + (g.open ? ' open' : '') + '><summary id="grp-sum-' + g.id + '"><span>' + esc(g.title) + '</span><span class="bc-gcount" id="gc-' + g.id + '" hidden>0</span></summary>' +
        '<div class="bc-gbody">' + body[g.id] + '</div></details>';
    });
    $('bc-filters').innerHTML = html;
    Object.keys(MSCFG).forEach(msInit);
    renderPlanChips();
    $('bc-opt-retry').addEventListener('click', loadOptions);
  }
  function renderPlanChips() {
    var box = $('fld-plan_ids');
    if (!box) return;
    var plans = (S.opts && S.opts.plans) || [];
    if (!plans.length) { box.innerHTML = ''; return; }
    box.outerHTML = chipsField('plan_ids', 'Plan', plans.map(function (p) { return [String(p.plan_id), String(p.label)]; }), 'The plan of the latest subscription.', 'fld-plan_ids');
    syncDom();
  }

  /* model -> DOM */
  function syncDom() {
    var F = S.F;
    NUM_KEYS.concat(DATE_KEYS, ['include_org_ids', 'exclude_org_ids']).forEach(function (k) { var el = $('f-' + k); if (el && el.value !== F[k]) el.value = F[k]; });
    TRI_KEYS.concat(['org_status']).forEach(function (k) {
      Array.prototype.forEach.call(document.querySelectorAll('input[name="f-' + k + '"]'), function (r) { r.checked = r.value === F[k]; });
    });
    LIST_KEYS.concat(['plan_ids']).forEach(function (k) {
      Array.prototype.forEach.call(document.querySelectorAll('input[name="f-' + k + '"]'), function (c) { c.checked = F[k].indexOf(c.value) >= 0; });
    });
    var ow = $('f-only_with_device'); if (ow) ow.checked = !!F.only_with_device;
    Object.keys(MS).forEach(function (k) { msRefresh(k); if (MS[k].root.classList.contains('open')) syncChecks(k); });
  }
  /* DOM -> model (one delegated listener) */
  function onFilterInput(e) {
    var t = e.target;
    if (!t || t.closest('.ms')) return;
    var name = t.name || '', id = t.id || '', F = S.F;
    if (name.indexOf('f-') === 0) {
      var k = name.slice(2);
      if (t.type === 'radio') F[k] = t.value;
      else if (t.type === 'checkbox') F[k] = Array.prototype.filter.call(document.querySelectorAll('input[name="f-' + k + '"]'), function (c) { return c.checked; }).map(function (c) { return c.value; });
    } else if (id === 'f-only_with_device') F.only_with_device = t.checked;
    else if (id.indexOf('f-') === 0) F[id.slice(2)] = t.value;
    else return;
    onFiltersChanged();
  }
  function groupCounts() {
    var f = buildFilters();
    GROUPS.forEach(function (g) {
      var n = g.keys.filter(function (k) { return f[k] !== undefined; }).length;
      var el = $('gc-' + g.id);
      if (el) { el.hidden = !n; el.textContent = n; el.setAttribute('aria-label', n + ' active'); }
    });
  }
  function showFilterErrors() {
    var errs = filterErrors();
    NUM_KEYS.concat(DATE_KEYS).forEach(function (k) {
      var e = $('f-' + k + '-err'), fld = $('fld-' + k);
      if (e) e.textContent = errs[k] || '';
      if (fld) fld.classList.toggle('has-error', !!errs[k]);
      var inp = $('f-' + k); if (inp) { if (errs[k]) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid'); }
    });
    return errs;
  }
  function renderFilterSummary() {
    var parts = describeFilters(buildFilters()), el = $('bc-fsummary');
    el.classList.toggle('none', !parts.length);
    el.textContent = parts.length ? parts.join(' · ') : 'No filters: every active client in the audience above.';
    $('bc-clear-filters').disabled = !parts.length;
  }
  function onFiltersChanged() {
    showFilterErrors();
    groupCounts();
    renderFilterSummary();
    schedulePreview();
    renderBanner();
  }
  function clearFilters() {
    S.F = defaultFilters();
    Object.keys(MS).forEach(function (k) { msClose(k, false); });
    syncDom();
    onFiltersChanged();
  }

  /* ───────────────────────── filter options ───────────────────────── */
  function loadOptions() {
    S.optsLoading = true; S.optsError = '';
    $('bc-opt-error').classList.add('hidden');
    Object.keys(MS).forEach(msRefresh);
    return api('GET', '/filter-options').then(function (o) {
      S.opts = o && typeof o === 'object' ? o : {};
      S.optsLoading = false;
    }, function (e) {
      S.optsLoading = false; S.optsError = e.message;
      $('bc-opt-error-text').textContent = 'Could not load the lists for the dropdowns: ' + e.message;
      $('bc-opt-error').classList.remove('hidden');
    }).then(function () {
      renderPlanChips();
      Object.keys(MS).forEach(function (k) { msRefresh(k); if (MS[k].root.classList.contains('open')) msRenderList(k); });
      renderFilterSummary();
      renderSentList();
    });
  }

  /* ───────────────────────── audience summary ───────────────────────── */
  var pvTimer = null;
  function isSentEdit() { return !!(S.edit && S.edit.status === 'sent'); }
  function schedulePreview(immediate) {
    clearTimeout(pvTimer);
    if (isSentEdit()) { renderSummary(); updateSendButton(); return; }
    if (Object.keys(filterErrors()).length) {
      if (S.pvAbort) S.pvAbort.abort();
      S.pv = { state: 'invalid', data: null }; renderSummary(); updateSendButton(); return;
    }
    S.pv = { state: 'loading', data: S.pv.data };
    renderSummary(); updateSendButton();
    pvTimer = setTimeout(function () { runPreview().catch(function () { /* shown in the summary */ }); }, immediate ? 0 : 400);
  }
  function runPreview() {
    clearTimeout(pvTimer);
    if (S.pvAbort) S.pvAbort.abort();
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    S.pvAbort = ctl;
    var seq = ++S.pvSeq;
    S.pv = { state: 'loading', data: S.pv.data };
    renderSummary();
    return api('POST', '/audience-preview', { audience_role: S.role, filters: buildFilters() }, ctl ? ctl.signal : undefined).then(function (d) {
      if (seq !== S.pvSeq) return null;
      S.pv = { state: 'ready', data: d || {} };
      renderSummary(); updateSendButton();
      return S.pv.data;
    }, function (e) {
      if (e && e.name === 'AbortError') return null;
      if (seq !== S.pvSeq) return null;
      S.pv = { state: 'error', data: null, message: e.message };
      renderSummary(); updateSendButton();
      throw e;
    });
  }
  function renderSummary() {
    var box = $('bc-summary'), card = $('bc-sum'), live = $('bc-sum-live'), pv = S.pv;
    card.classList.toggle('is-loading', pv.state === 'loading');
    card.classList.toggle('is-ready', pv.state === 'ready' || isSentEdit());
    if (isSentEdit()) {
      var e = S.edit;
      live.textContent = 'Same people as before';
      box.innerHTML = '<div class="bc-sum-body"><div class="bc-sum-big"><div><span class="v">' + esc(num(e.recipientCount)) + '</span><span class="l">Recipients</span></div>' +
        '<div><span class="v">' + esc(num(e.readCount)) + '</span><span class="l">Read so far</span></div></div>' +
        '<p class="bc-sent-note">The audience of a sent message cannot change. Saving sends the notification again to the same people.</p></div>';
      return;
    }
    live.textContent = pv.state === 'loading' ? 'Updating…' : pv.state === 'ready' ? 'Live' : '';
    if (pv.state === 'invalid') { box.innerHTML = '<div class="bc-sum-err">' + ico('alert') + '<span>Fix the highlighted filter values to see how many people this reaches.</span></div>'; return; }
    if (pv.state === 'error') {
      box.innerHTML = '<div class="bc-sum-err"><span>' + esc('Could not count the audience: ' + (pv.message || 'try again')) + '</span><button type="button" class="btn btn-ghost btn-sm" id="bc-pv-retry">Try again</button></div>';
      $('bc-pv-retry').addEventListener('click', function () { schedulePreview(true); });
      return;
    }
    var d = pv.data;
    if (!d) { box.innerHTML = '<div class="bc-sum-body"><div class="skeleton" style="height:64px"></div><div class="skeleton skeleton-line"></div><div class="skeleton skeleton-line" style="width:70%"></div></div>'; return; }
    var rec = Number(d.recipients || 0);
    if (!rec) {
      box.innerHTML = '<div class="bc-sum-empty"><span class="empty-icon">' + ico('users', 'ico') + '</span><h4>Nobody matches these filters</h4><p>No one would receive this broadcast. Loosen a filter or choose a wider “Send to”.</p></div>';
      return;
    }
    var role = d.by_role || {}, plat = d.by_platform || {};
    var roles = [[1, 'Admins'], [2, 'Managers'], [3, 'Staff']].filter(function (r) { return Number(role[r[0]] || 0) > 0; }).map(function (r) { return r[1] + ' ' + num(role[r[0]]); }).join(' · ');
    var plats = [['android', 'Android'], ['ios', 'iOS']].filter(function (p) { return Number(plat[p[0]] || 0) > 0; }).map(function (p) { return p[1] + ' ' + num(plat[p[0]]); }).join(' · ');
    var samples = Array.isArray(d.sample_orgs) ? d.sample_orgs.slice(0, 5) : [];
    box.innerHTML = '<div class="bc-sum-body"><div class="bc-sum-big"><div><span class="v" id="pv-orgs">' + esc(num(d.organizations)) + '</span><span class="l">Organisations</span></div>' +
      '<div><span class="v" id="pv-recipients">' + esc(num(rec)) + '</span><span class="l">Recipients</span></div></div>' +
      '<dl class="bc-sum-rows"><div><dt>With a device (push)</dt><dd id="pv-with">' + esc(num(d.with_device)) + '</dd></div>' +
      '<div><dt>Without a device (inbox only)</dt><dd id="pv-without">' + esc(num(d.without_device)) + '</dd></div>' +
      (roles ? '<div><dt>By role</dt><dd>' + esc(roles) + '</dd></div>' : '') + (plats ? '<div><dt>By platform</dt><dd>' + esc(plats) + '</dd></div>' : '') + '</dl>' +
      (samples.length ? '<div class="bc-sum-samples"><b>For example:</b> ' + samples.map(esc).join(', ') + '</div>' : '') + '</div>';
  }

  /* ───────────────────────── composer ───────────────────────── */
  function val(id) { return $(id).value; }
  function setErr(id, msg) { var e = $(id); if (e) e.textContent = msg || ''; }
  function counter(inputId, countId, max) {
    var n = val(inputId).length, el = $(countId);
    el.textContent = n + ' / ' + max;
    el.classList.toggle('warn', n >= max * 0.9 && n < max);
    el.classList.toggle('over', n >= max);
  }
  function pushBody(text) { text = String(text || ''); return text.length > 180 ? text.slice(0, 180).trimEnd() + '…' : text; }

  function renderPhone() {
    var title = val('bc-title').trim(), body = val('bc-body').trim(), linkUrl = val('bc-link').trim(), label = val('bc-link-label').trim();
    var screen = $('bc-screen'), pic = S.image.url;
    var now = new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
    if (S.prevMode === 'app') {
      screen.className = 'bc-screen inapp';
      screen.innerHTML = '<div class="bc-app-bar">Offers &amp; Updates</div><div class="bc-app-card">' + (pic ? '<img class="pic" src="' + esc(pic) + '" alt="" />' : '') +
        '<div class="in"><div class="bc-app-title' + (title ? '' : ' is-placeholder') + '">' + esc(title || 'Your title appears here') + '</div><div class="bc-app-date">' + esc(fmtIST(new Date().toISOString())) + '</div>' +
        '<div class="bc-app-body' + (body ? '' : ' is-placeholder') + '">' + esc(body || 'Your message appears here.') + '</div>' +
        (linkUrl ? '<span class="bc-app-link">' + esc(label || 'Open link') + '</span>' : '') + '</div></div>';
      $('bc-prev-note').textContent = 'The message inside the app inbox, with the link button.';
      return;
    }
    screen.className = 'bc-screen';
    screen.innerHTML = '<div class="bc-notch"></div><div class="bc-clock"><b>' + esc(now) + '</b><span>Notifications</span></div>' +
      '<div class="bc-notif"><div class="bc-notif-top"><img src="../assets/images/clockyn-logo.png" alt="" /><span>Clockyn</span><span class="when">now</span></div>' +
      '<div class="bc-notif-title' + (title ? '' : ' is-placeholder') + '">' + esc(title || 'Your title appears here') + '</div>' +
      '<div class="bc-notif-body' + (body ? '' : ' is-placeholder') + '">' + esc(pushBody(body) || 'Your message appears here.') + '</div>' +
      (pic ? '<img class="pic" src="' + esc(pic) + '" alt="" />' : '') + '</div>';
    $('bc-prev-note').textContent = body.length > 180 ? 'The notification shows the first 180 characters. The full text is in the app inbox.' : 'How it looks on a phone lock screen. Approximate.';
  }

  function renderImage() {
    var has = !!S.image.key;
    var th = $('bc-thumb');
    if (has && S.image.url) th.src = S.image.url; else th.removeAttribute('src');
    th.classList.toggle('on', has && !!S.image.url);
    $('bc-image-remove').classList.toggle('hidden', !has);
    $('bc-filebtn-text').textContent = S.image.busy ? 'Uploading…' : has ? 'Replace picture' : 'Choose picture';
    $('bc-filebtn').classList.toggle('is-busy', S.image.busy);
    $('bc-image-input').disabled = S.image.busy;
    updateSendButton();
    renderPhone();
  }
  function onImagePick(file) {
    setErr('bc-image-err', '');
    if (!file) return;
    if (['image/png', 'image/jpeg', 'image/webp', 'image/gif'].indexOf(file.type) < 0) { setErr('bc-image-err', 'Only PNG, JPEG, WebP or GIF pictures are allowed.'); return; }
    if (file.size > 5 * 1024 * 1024) { setErr('bc-image-err', 'This picture is larger than 5 MB. Choose a smaller one.'); return; }
    S.image.busy = true; renderImage();
    var fd = new FormData();
    fd.append('file', file, file.name);
    api('POST', '/image', fd).then(function (r) {
      if (!r || !r.image_key) throw new Error('The server did not return the picture. Try again.');
      S.image = { key: r.image_key, url: r.image_url || null, busy: false };
    }, function (e) {
      S.image.busy = false; setErr('bc-image-err', e.message);
    }).then(function () { $('bc-image-input').value = ''; renderImage(); });
  }

  function setMode(mode) {
    S.mode = mode === 'schedule' ? 'schedule' : 'now';
    Array.prototype.forEach.call(document.querySelectorAll('input[name="bc-mode"]'), function (r) { r.checked = r.value === S.mode; });
    $('bc-schedule').classList.toggle('hidden', S.mode !== 'schedule');
    if (S.mode === 'schedule' && !val('bc-date')) {
      var t = Date.now() + 86400000;
      $('bc-date').value = istDateStr(t); $('bc-time').value = '09:00';
    }
    $('bc-date').min = istDateStr(Date.now());
    setErr('bc-when-err', '');
    renderWhenEcho(); updateSendButton();
  }
  function scheduleMs() {
    var d = val('bc-date'), t = val('bc-time');
    if (!d || !t) return NaN;
    return Date.parse(istToIso(d, t));
  }
  function renderWhenEcho() {
    var ms = scheduleMs(), el = $('bc-when-echo');
    el.textContent = isNaN(ms) ? 'Indian Standard Time (IST, UTC+05:30)' : fmtIST(new Date(ms).toISOString()) + '  (' + istToIso(val('bc-date'), val('bc-time')).slice(11, 16) + ' UTC)';
  }
  function updateSendButton() {
    var b = $('bc-send'), txt = $('bc-send-text'), edit = S.edit, label;
    if (isSentEdit()) label = 'Save and send again';
    else if (edit) label = S.mode === 'schedule' ? 'Save and schedule' : 'Save and send now';
    else label = S.mode === 'schedule' ? 'Schedule' : 'Send now';
    txt.textContent = label;
    var zero = !isSentEdit() && S.pv.state === 'ready' && Number(S.pv.data && S.pv.data.recipients || 0) === 0;
    var invalid = !isSentEdit() && S.pv.state === 'invalid';
    b.disabled = S.submitting || S.image.busy || zero || invalid;
    b.classList.toggle('is-loading', S.submitting);
    if (zero) b.title = 'Nobody matches these filters'; else b.removeAttribute('title');
    $('bc-reset').disabled = S.submitting;
  }

  function renderBanner() {
    var el = $('edit-banner'), e = S.edit;
    if (!e) { el.className = 'bc-banner hidden'; el.innerHTML = ''; return; }
    var title = e.title ? '“' + e.title + '”' : 'this broadcast';
    var kind = 'info', icon = 'pencil', html;
    if (e.status === 'sent') {
      kind = 'warn'; icon = 'alert';
      html = '<b>Editing ' + esc(title) + ', which was already sent.</b> Saving will send the notification again to the same ' + esc(e.recipientCount === 1 ? '1 person' : num(e.recipientCount) + ' people') +
        ' and mark it unread. Who receives it cannot be changed.';
    } else if (e.status === 'missed') {
      kind = 'warn'; icon = 'alert';
      html = '<b>Editing ' + esc(title) + '.</b> It was never sent because the scheduled time passed. Choose “Send now” or pick a new time.';
    } else if (e.status === 'cancelled') {
      html = '<b>Editing ' + esc(title) + '.</b> It was cancelled. Choose “Send now” or schedule it again.';
    } else {
      html = '<b>Editing ' + esc(title) + '.</b> It is scheduled. Change anything you like, then keep a schedule or send now.';
    }
    el.className = 'bc-banner ' + kind;
    el.innerHTML = '<span aria-hidden="true">' + ico(icon, 'ico') + '</span><div class="bc-banner-main">' + html + '</div>';
  }

  function applyEditUi() {
    var e = S.edit, sent = isSentEdit();
    $('bc-aud-fs').disabled = sent;
    $('bc-when-box').classList.toggle('hidden', sent);
    var note = $('bc-sent-note');
    note.classList.toggle('hidden', !sent);
    note.textContent = sent ? 'This message was already sent. Saving sends it again, now, to the same people.' : '';
    $('bc-reset').classList.toggle('hidden', !e);
    $('bc-reset').textContent = 'Cancel editing';
    $('h-aud').lastChild.textContent = sent ? 'Audience (cannot be changed)' : 'Audience';
    renderBanner(); renderSummary(); updateSendButton();
  }

  function resetComposer() {
    S.edit = null;
    S.F = defaultFilters(); S.role = 'admins';
    S.image = { key: null, url: null, busy: false };
    ['bc-title', 'bc-body', 'bc-link', 'bc-link-label', 'bc-date', 'bc-time'].forEach(function (id) { $(id).value = ''; });
    ['bc-title-err', 'bc-body-err', 'bc-image-err', 'bc-link-err', 'bc-link-label-err', 'bc-when-err', 'bc-send-err'].forEach(function (id) { setErr(id, ''); });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="bc-role"]'), function (r) { r.checked = r.value === 'admins'; });
    Object.keys(MS).forEach(function (k) { msClose(k, false); });
    counter('bc-title', 'bc-title-count', 100); counter('bc-body', 'bc-body-count', 1000);
    syncDom(); setMode('now'); renderImage(); applyEditUi();
    S.pv = { state: 'idle', data: null };
    onFiltersChanged();
    schedulePreview(true);
  }

  function fillComposer(b) {
    S.edit = { id: b.broadcast_id, status: b.status, title: b.title, recipientCount: Number(b.recipient_count || 0), readCount: Number(b.read_count || 0), unreadCount: Number(b.unread_count || 0), sendCount: Number(b.send_count || 0) };
    S.F = filtersFromObject(b.filters);
    S.role = ROLE_LABEL[b.audience_role] ? b.audience_role : 'admins';
    S.image = { key: b.image_key || null, url: b.image_url || null, busy: false };
    $('bc-title').value = b.title || ''; $('bc-body').value = b.body || '';
    $('bc-link').value = b.link_url || ''; $('bc-link-label').value = b.link_label || '';
    ['bc-title-err', 'bc-body-err', 'bc-image-err', 'bc-link-err', 'bc-link-label-err', 'bc-when-err', 'bc-send-err'].forEach(function (id) { setErr(id, ''); });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="bc-role"]'), function (r) { r.checked = r.value === S.role; });
    counter('bc-title', 'bc-title-count', 100); counter('bc-body', 'bc-body-count', 1000);
    $('bc-date').value = ''; $('bc-time').value = '';
    var due = b.scheduled_at ? Date.parse(b.scheduled_at) : NaN;
    var keep = b.status === 'scheduled' && !isNaN(due) && due > Date.now() + 60000;
    if (keep) { $('bc-date').value = istDateStr(due); $('bc-time').value = istTimeStr(due); }
    Object.keys(MS).forEach(function (k) { msClose(k, false); });
    syncDom(); setMode(keep ? 'schedule' : 'now'); renderImage(); applyEditUi();
    GROUPS.forEach(function (g) { var d = $('grp-' + g.id); if (d && g.keys.some(function (k) { return buildFilters()[k] !== undefined; })) d.open = true; });
    S.pv = { state: 'idle', data: null };
    onFiltersChanged();
    schedulePreview(true);
  }

  /* validation + payload */
  function collect() {
    var errs = {}, title = val('bc-title').trim(), body = val('bc-body').trim(), link = val('bc-link').trim(), label = val('bc-link-label').trim();
    if (!title) errs.title = 'Enter a title.'; else if (title.length > 100) errs.title = 'The title can have at most 100 characters.';
    if (!body) errs.body = 'Enter the message.'; else if (body.length > 1000) errs.body = 'The message can have at most 1000 characters.';
    if (link) {
      var okUrl = false;
      try { var u = new URL(link); okUrl = u.protocol === 'https:' && !!u.hostname; } catch (e) { okUrl = false; }
      if (!okUrl) errs.link = 'Enter a full link that starts with https://';
      else if (link.length > 500) errs.link = 'The link can have at most 500 characters.';
    } else if (label) errs.link = 'Add a link for the button, or clear the button text.';
    if (label.length > 60) errs.label = 'The button text can have at most 60 characters.';
    if (S.image.busy) errs.image = 'Wait until the picture has finished uploading.';
    var when = null;
    if (!isSentEdit() && S.mode === 'schedule') {
      var ms = scheduleMs();
      if (isNaN(ms)) errs.when = 'Choose the date and the time (Indian time).';
      else if (ms < Date.now() + 60000) errs.when = 'Choose a time at least a minute from now. This time (IST) has already passed.';
      else when = istToIso(val('bc-date'), val('bc-time'));
    }
    var fe = filterErrors();
    if (!isSentEdit() && Object.keys(fe).length) errs.filters = 'Fix the highlighted filter values first.';
    var payload = { title: title, body: body };
    if (isSentEdit()) {
      payload.image_key = S.image.key || null; payload.link_url = link || null; payload.link_label = link ? (label || null) : null; payload.resend = true;
    } else {
      if (S.image.key) payload.image_key = S.image.key;
      if (link) payload.link_url = link;
      if (link && label) payload.link_label = label;
      payload.audience_role = S.role; payload.filters = buildFilters();
      payload.send_mode = S.mode;
      if (when) payload.scheduled_at = when;
      if (S.edit) {                                           /* editing: a removed picture / link must be cleared on the server */
        if (!S.image.key) payload.image_key = null;
        if (!link) { payload.link_url = null; payload.link_label = null; } else if (!label) payload.link_label = null;
      }
    }
    return { errs: errs, payload: payload, when: when };
  }
  function showErrors(errs) {
    setErr('bc-title-err', errs.title); setErr('bc-body-err', errs.body); setErr('bc-link-err', errs.link); setErr('bc-link-label-err', errs.label);
    setErr('bc-image-err', errs.image || ''); setErr('bc-when-err', errs.when); setErr('bc-send-err', errs.filters || '');
    var order = [['title', 'bc-title'], ['body', 'bc-body'], ['image', 'bc-filebtn'], ['link', 'bc-link'], ['label', 'bc-link-label'], ['when', 'bc-date'], ['filters', null]];
    for (var i = 0; i < order.length; i++) {
      if (errs[order[i][0]]) { if (order[i][1]) $(order[i][1]).focus(); else { var bad = document.querySelector('#bc-filters [aria-invalid="true"]'); if (bad) { var g = bad.closest('details'); if (g) g.open = true; bad.focus(); } } return; }
    }
  }

  /* confirm + send */
  var cfAction = null;
  function openConfirm(opts) {
    $('cf-title').textContent = opts.title;
    $('cf-body').innerHTML = opts.html;
    setErr('cf-err', '');
    var ok = $('cf-ok');
    ok.textContent = opts.ok;
    ok.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
    ok.disabled = false; ok.classList.remove('is-loading');
    $('cf-cancel').disabled = false; $('cf-cancel').textContent = opts.cancelText || 'Cancel';
    $('cf-modal').querySelector('.modal-box').setAttribute('role', opts.danger ? 'alertdialog' : 'dialog');
    cfAction = opts.run;
    openModal('cf-modal', opts.opener, opts.focus === 'ok' ? ok : $('cf-cancel'));
  }
  var cfBusy = false;
  modalGuards['cf-modal'] = function () { return cfBusy; };
  $('cf-ok').addEventListener('click', function () {
    if (cfBusy || !cfAction) return;
    cfBusy = true;
    var ok = $('cf-ok');
    ok.disabled = true; ok.classList.add('is-loading'); $('cf-cancel').disabled = true; setErr('cf-err', '');
    Promise.resolve().then(cfAction).then(function () {
      cfBusy = false; closeModal('cf-modal', true);
    }, function (e) {
      cfBusy = false; ok.disabled = false; ok.classList.remove('is-loading'); $('cf-cancel').disabled = false;
      setErr('cf-err', e && e.message ? e.message : 'Something went wrong. Please try again.');
      ok.focus();
    });
  });
  $('cf-cancel').addEventListener('click', function () { closeModal('cf-modal'); });
  $('cf-x').addEventListener('click', function () { closeModal('cf-modal'); });

  function audienceTiles(d) {
    return '<div class="cf-grid"><div><span class="v">' + esc(num(d.organizations)) + '</span><span class="l">Organisations</span></div>' +
      '<div><span class="v" id="cf-recipients">' + esc(num(d.recipients)) + '</span><span class="l">Recipients</span></div>' +
      '<div><span class="v">' + esc(num(d.with_device)) + '</span><span class="l">With a device</span></div></div>';
  }

  function onSendClick() {
    if (S.submitting) return;
    var c = collect();
    showErrors(c.errs);
    if (Object.keys(c.errs).length) return;
    var opener = $('bc-send');
    S.submitting = true; updateSendButton();
    var pvP = isSentEdit() ? Promise.resolve({ organizations: null, recipients: S.edit.recipientCount, with_device: null }) : runPreview().catch(function (e) { throw new Error('Could not check the audience: ' + e.message); });
    pvP.then(function (d) {
      S.submitting = false; updateSendButton();
      if (!d) return;
      if (!isSentEdit() && !Number(d.recipients || 0)) { setErr('bc-send-err', 'Nobody matches these filters, so nothing would be sent.'); return; }
      confirmSend(c, d, opener);
    }, function (e) {
      S.submitting = false; updateSendButton(); setErr('bc-send-err', e.message);
    });
  }
  function confirmSend(c, d, opener) {
    var p = c.payload, edit = S.edit, sent = isSentEdit();
    var msg = '<div class="cf-msg"><b>' + esc(p.title) + '</b><span>' + esc(p.body) + '</span></div>';
    var who = sent ? '' : '<p class="modal-sub"><b>To:</b> ' + esc(ROLE_LABEL[p.audience_role]) + (describeFilters(p.filters).length ? ' · ' + esc(describeFilters(p.filters).join(' · ')) : ' · all active clients') + '</p>' + audienceTiles(d);
    var no = !sent && Number(d.without_device || 0) ? '<p class="modal-note">' + esc(plural(d.without_device, 'person has', 'people have')) + ' no registered device. They see the message in the app inbox only.</p>' : '';
    var title, ok, html;
    if (sent) {
      title = 'Send this message again?'; ok = 'Save and send again';
      html = msg + '<p class="modal-sub">The notification is sent again to the same <b>' + esc(edit.recipientCount === 1 ? '1 person' : num(edit.recipientCount) + ' people') + '</b> and the message becomes unread for all of them.</p>';
    } else if (c.when) {
      title = edit ? 'Save and schedule?' : 'Schedule this broadcast?'; ok = edit ? 'Save and schedule' : 'Schedule';
      html = msg + '<p class="modal-sub"><b>Will be sent on:</b> ' + esc(fmtIST(c.when)) + '</p>' + who + no +
        '<p class="modal-note">The audience is worked out again when it is sent, so the numbers may change slightly.</p>';
    } else {
      title = edit ? 'Save and send now?' : 'Send this broadcast now?'; ok = edit ? 'Save and send now' : 'Send now';
      html = msg + who + no + '<p class="modal-note">Sending starts straight away. A notification that has reached a phone cannot be taken back.</p>';
    }
    openConfirm({ title: title, ok: ok, html: html, opener: opener, run: function () { return submit(c); } });
  }
  function submit(c) {
    var edit = S.edit;
    var call = edit ? api('PUT', '/' + encodeURIComponent(edit.id), c.payload) : api('POST', '', c.payload);
    return call.then(function (b) {
      var st = b && b.status;
      var n = b && b.recipient_count;
      var text;
      if (edit && edit.status === 'sent') text = 'Saved. The notification is being sent again.';
      else if (c.when) text = (edit ? 'Saved. Scheduled for ' : 'Scheduled for ') + fmtIST(c.when);
      else text = st === 'sent' ? 'Sent to ' + plural(n, 'person', 'people') : 'Sending started. You can follow it in Sent & scheduled.';
      showToast(text, true);
      resetComposer();
      showTab('sent', true);
      loadList();
    });
  }

  /* ───────────────────────── tabs ───────────────────────── */
  function showTab(tab, focus) {
    S.tab = tab === 'sent' ? 'sent' : 'compose';
    ['compose', 'sent'].forEach(function (t) {
      $('pane-' + t).classList.toggle('hidden', t !== S.tab);
      var b = $('tab-' + t);
      b.classList.toggle('active', t === S.tab);
      b.setAttribute('aria-selected', t === S.tab ? 'true' : 'false');
      b.tabIndex = t === S.tab ? 0 : -1;
    });
    try { history.replaceState(null, '', S.tab === 'sent' ? '#sent' : location.pathname + location.search); } catch (e) { /* file:// or sandbox */ }
    if (S.tab === 'sent') { loadList(); } else clearTimeout(pollTimer);
    if (focus) { try { $('tab-' + S.tab).focus(); } catch (e) { /* ignore */ } }
  }

  /* ───────────────────────── sent & scheduled ───────────────────────── */
  var pollTimer = null;
  function statusBadge(s) {
    var m = STATUS[s] || { label: s || 'Unknown', cls: 'badge-gray' };
    return '<span class="badge badge-dot ' + m.cls + '">' + esc(m.label) + '</span>';
  }
  function whenBlock(b) {
    var t = '', sub = '';
    if (b.status === 'scheduled') t = 'Scheduled for ' + fmtIST(b.scheduled_at);
    else if (b.status === 'sending') t = 'Sending now…';
    else if (b.status === 'sent') { t = 'Sent ' + fmtIST(b.last_sent_at || b.scheduled_at); if (Number(b.send_count) > 1) sub = 'Sent ' + b.send_count + ' times (edited and sent again)'; }
    else if (b.status === 'missed') { t = 'Was due ' + fmtIST(b.scheduled_at); sub = 'Not sent: the time passed or nobody matched. Edit it to send or reschedule.'; }
    else if (b.status === 'cancelled') { t = 'Will not be sent'; sub = b.scheduled_at ? 'Was scheduled for ' + fmtIST(b.scheduled_at) : ''; }
    return '<div class="bc-whenc">' + statusBadge(b.status) + '<div class="bc-time">' + esc(t) + '</div>' + (sub ? '<div class="bc-sub">' + esc(sub) + '</div>' : '') +
      (b.created_by ? '<div class="bc-sub">Created by ' + esc(b.created_by) + '</div>' : '') + '</div>';
  }
  function statsBlock(b) {
    var rec = Number(b.recipient_count || 0);
    if (b.status === 'scheduled' || b.status === 'missed' || b.status === 'cancelled') {
      if (!rec) return '<div class="bc-sub">' + esc(b.status === 'scheduled' ? 'The audience is counted when it is sent.' : 'Nothing was delivered.') + '</div>';
    }
    var read = Number(b.read_count || 0), unread = Number(b.unread_count != null ? b.unread_count : Math.max(0, rec - read));
    var pct = rec ? Math.round(100 * read / rec) : 0;
    var bits = [];
    if (Number(b.push_failed)) bits.push('<span class="bc-issues">' + esc(num(b.push_failed)) + ' push failed</span>');
    if (Number(b.no_device)) bits.push(esc(num(b.no_device)) + ' no device');
    return '<div class="bc-nums"><div><span class="n">' + esc(num(rec)) + '</span><span class="l">Recipients</span></div>' +
      '<div class="read"><span class="n">' + esc(num(read)) + '</span><span class="l">Read</span></div><div><span class="n">' + esc(num(unread)) + '</span><span class="l">Unread</span></div></div>' +
      '<div class="bc-bar" role="progressbar" aria-label="Read rate" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></div>' +
      '<div class="bc-sub">' + esc(pct + '% read') + (bits.length ? ' · ' + bits.join(' · ') : '') + '</div>';
  }
  function itemHtml(b) {
    var id = esc(b.broadcast_id), rec = Number(b.recipient_count || 0), busy = b.status === 'sending';
    var parts = [ROLE_LABEL[b.audience_role] || b.audience_role || ''].concat(describeFilters(b.filters));
    var aud = '<b>' + esc(parts[0]) + '</b>' + (parts.length > 1 ? ' · ' + esc(parts.slice(1).join(' · ')) : ' · all active clients');
    var snippet = String(b.body || '');
    return '<li class="bc-item" data-id="' + id + '" data-status="' + esc(b.status) + '"><div class="bc-main">' +
      (b.image_url ? '<img class="bc-thumb-sm" src="' + esc(b.image_url) + '" alt="" loading="lazy" />' : '') +
      '<div style="min-width:0"><div class="bc-title">' + esc(b.title) + '</div><div class="bc-snippet">' + esc(snippet) + '</div><div class="bc-aud">' + aud + '</div></div></div>' +
      '<div>' + whenBlock(b) + '</div><div>' + statsBlock(b) + '</div>' +
      '<div class="bc-actions">' +
      (rec || b.status === 'sent' || b.status === 'sending' ? '<button type="button" class="btn btn-ghost" data-act="recipients" data-id="' + id + '">' + ico('eye') + 'View recipients</button>' : '') +
      (rec || b.status === 'sent' ? '<div class="export-wrap"><button type="button" class="btn btn-ghost" data-act="export-toggle" data-id="' + id + '" aria-haspopup="true" aria-expanded="false"' + (busy ? ' disabled title="It is being sent right now. Export it when sending has finished."' : '') + '>' + ico('download') + 'Export' + ico('chevron') + '</button>' +
        '<div class="export-menu" role="menu"><button type="button" role="menuitem" data-act="export-xlsx" data-id="' + id + '">' + ico('sheet') + 'Excel (.xlsx)</button>' +
        '<button type="button" role="menuitem" data-act="export-pdf" data-id="' + id + '">' + ico('filetext') + 'PDF</button></div></div>' : '') +
      '<button type="button" class="btn btn-ghost" data-act="edit" data-id="' + id + '"' + (busy ? ' disabled title="It is being sent right now. Edit it when sending has finished."' : '') + '>' + ico('pencil') + 'Edit</button>' +
      (b.status === 'scheduled' ? '<button type="button" class="btn btn-ghost" data-act="cancel" data-id="' + id + '">' + ico('ban') + 'Cancel schedule</button>' : '') +
      '<button type="button" class="btn btn-ghost btn-danger-ghost" data-act="delete" data-id="' + id + '">' + ico('trash') + 'Delete</button></div></li>';
  }
  function skeletonList() {
    return '<div class="sk-stack">' + [100, 92, 96, 88].map(function (w) { return '<div class="skeleton skeleton-line" style="width:' + w + '%"></div>'; }).join('') + '</div>';
  }
  function emptyHtml(title, text, icon, retry) {
    return '<div class="empty-state"><div class="empty-icon' + (icon === 'alert' ? ' is-error' : '') + '">' + ico(icon, '') + '</div><h3>' + esc(title) + '</h3>' + (text ? '<p>' + esc(text) + '</p>' : '') +
      (retry ? '<button type="button" class="btn btn-ghost btn-sm" id="sent-retry" style="margin-top:8px">Try again</button>' : '') + '</div>';
  }
  function renderSentList() {
    var L = S.list, box = $('sent-body');
    if (!L.loaded && !L.error) { box.innerHTML = skeletonList(); $('sent-pager').classList.add('hidden'); return; }
    if (L.error && !L.items.length) { box.innerHTML = emptyHtml('Could not load the broadcasts', L.error, 'alert', true); $('sent-retry').addEventListener('click', function () { loadList(); }); $('sent-pager').classList.add('hidden'); return; }
    if (!L.items.length) {
      var filtered = L.q || L.status !== 'all';
      box.innerHTML = emptyHtml(filtered ? 'No matching broadcasts' : 'No broadcasts yet', filtered ? 'Try another status or search.' : 'Write your first message in the Compose tab.', 'megaphone');
      $('sent-pager').classList.add('hidden');
      return;
    }
    box.innerHTML = '<ul class="bc-list">' + L.items.map(itemHtml).join('') + '</ul>';
    var from = L.offset + 1, to = L.offset + L.items.length;
    $('sent-range').textContent = 'Showing ' + num(from) + '–' + num(to) + ' of ' + num(L.total);
    $('sent-prev').disabled = L.offset <= 0;
    $('sent-next').disabled = to >= L.total;
    $('sent-pager').classList.toggle('hidden', L.total <= PAGE);
  }
  function loadList(opts) {
    var L = S.list, silent = opts && opts.silent;
    var seq = ++L.seq;
    if (!silent && !L.items.length) { L.loaded = false; L.error = ''; renderSentList(); }
    var qs = 'status=' + encodeURIComponent(L.status) + '&q=' + encodeURIComponent(L.q) + '&limit=' + PAGE + '&offset=' + L.offset;
    return api('GET', '?' + qs).then(function (d) {
      if (seq !== L.seq) return;
      L.items = d && Array.isArray(d.items) ? d.items : [];
      L.total = d && d.total != null ? Number(d.total) : L.items.length;
      if (!L.items.length && L.offset > 0 && L.total > 0) { L.offset = Math.max(0, L.offset - PAGE); return loadList(opts); }
      L.loaded = true; L.error = '';
      var n = $('sent-count'); n.hidden = false; n.textContent = num(L.total);
      renderSentList();
    }, function (e) {
      if (seq !== L.seq) return;
      L.loaded = true; L.error = e.message;
      if (silent && L.items.length) return;
      L.items = []; renderSentList();
    }).then(function () { if (seq === L.seq) schedulePoll(); });
  }
  function schedulePoll() {
    clearTimeout(pollTimer);
    var items = S.list.items, sending = items.some(function (b) { return b.status === 'sending'; });
    $('sent-live').hidden = !sending;
    if (S.tab !== 'sent') return;
    var soon = items.some(function (b) { return b.status === 'scheduled' && b.scheduled_at && Date.parse(b.scheduled_at) - Date.now() < 120000; });
    if (sending || soon) pollTimer = setTimeout(function () { if (!document.hidden && S.tab === 'sent') loadList({ silent: true }); else schedulePoll(); }, sending ? 3000 : 10000);
  }
  function findItem(id) { return S.list.items.filter(function (b) { return b.broadcast_id === id; })[0]; }

  /* ───────────────────────── export (Excel / PDF) ─────────────────────────
   * One file per sent message: the message, the filters that were used, the result counts and EVERY recipient with their notification
   * and read state. Built in the browser (SheetJS + jsPDF + AutoTable, like the other console pages) from GET /{id} and the paged
   * GET /{id}/recipients, so it always matches what the recipients window shows. */
  var EXPORT_PAGE = 500, EXPORT_MAX = 200000;
  var PUSH_LABEL = { sent: 'Sent', failed: 'Failed', no_device: 'No device' };
  var exporting = {};

  function closeExportMenus(except) {
    Array.prototype.forEach.call(document.querySelectorAll('.export-menu.open'), function (m) {
      if (m === except) return;
      m.classList.remove('open');
      var t = m.parentNode && m.parentNode.querySelector('[data-act="export-toggle"]');
      if (t) t.setAttribute('aria-expanded', 'false');
    });
  }
  function toggleExportMenu(btn) {
    var menu = btn.parentNode.querySelector('.export-menu'), open = !menu.classList.contains('open');
    closeExportMenus(open ? menu : null);
    menu.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { var first = menu.querySelector('button'); if (first) first.focus(); }
  }
  document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('.export-wrap')) closeExportMenus(); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var open = document.querySelector('.export-menu.open');
    if (!open) return;
    var t = open.parentNode.querySelector('[data-act="export-toggle"]');
    closeExportMenus();
    if (t) t.focus();
  });

  function fetchAllRecipients(id, onProgress) {
    var items = [], total = null;
    function next() {
      return api('GET', '/' + encodeURIComponent(id) + '/recipients?state=all&limit=' + EXPORT_PAGE + '&offset=' + items.length).then(function (d) {
        var page = (d && Array.isArray(d.items)) ? d.items : [];
        if (total === null) total = Number(d && d.total || 0);
        items = items.concat(page);
        if (onProgress) onProgress(items.length, total);
        if (page.length && items.length < total && items.length < EXPORT_MAX) return next();
        return { items: items, total: total };
      });
    }
    return next();
  }

  /* a readable name for a stored filter key (a district key is "state|district": never show the raw key) */
  function exportLabel(key, k) {
    var l = labelOf(key, k);
    if (String(l) === String(k) && String(k).indexOf('|') > 0) l = String(k).split('|').slice(1).join('|');
    return l;
  }
  /* EVERY filter that was used, in full (the on-screen summary shortens long lists) */
  function filterRowsFull(f) {
    f = f && typeof f === 'object' ? f : {};
    var rows = [];
    var list = function (v) { return Array.isArray(v) ? v.filter(function (x) { return x !== 'ALL' && x !== null && x !== undefined && x !== ''; }) : []; };
    var names = function (key, v) { return list(v).map(function (k) { return exportLabel(key, k); }).join(', '); };
    rows.push(['Clients', ORG_STATUS_LABEL[f.org_status || 'active'] || String(f.org_status)]);
    if (list(f.states).length) rows.push(['State', names('states', f.states)]);
    if (list(f.districts).length) rows.push(['District', names('districts', f.districts)]);
    if (list(f.pincodes).length) rows.push(['Pincode', names('pincodes', f.pincodes)]);
    if (list(f.plan_states).length) rows.push(['Plan state', list(f.plan_states).map(function (k) { return PLAN_STATE_LABEL[k] || k; }).join(', ')]);
    if (list(f.plan_ids).length) rows.push(['Plan', list(f.plan_ids).map(planLabel).join(', ')]);
    if (isInt(f.ends_within_days)) rows.push(['Plan ends within', f.ends_within_days + ' days']);
    if (isInt(f.expired_within_days)) rows.push(['Plan ended in the last', f.expired_within_days + ' days']);
    if (f.has_paid === 'yes') rows.push(['Payments', 'Has paid before']); else if (f.has_paid === 'no') rows.push(['Payments', 'Never paid']);
    if (isInt(f.registered_within_days)) rows.push(['Registered in the last', f.registered_within_days + ' days']);
    if (f.registered_from) rows.push(['Registered from', f.registered_from]);
    if (f.registered_to) rows.push(['Registered until', f.registered_to]);
    if (isInt(f.active_within_days)) rows.push(['Active in the last', f.active_within_days + ' days']);
    if (isInt(f.inactive_for_days)) rows.push(['No activity for', f.inactive_for_days + ' days']);
    if (isInt(f.staff_min) && isInt(f.staff_max)) rows.push(['Number of staff', f.staff_min + ' to ' + f.staff_max]);
    else if (isInt(f.staff_min)) rows.push(['Number of staff', f.staff_min + ' or more']);
    else if (isInt(f.staff_max)) rows.push(['Number of staff', 'up to ' + f.staff_max]);
    if (isInt(f.branches_min)) rows.push(['Branches', f.branches_min + ' or more']);
    if (list(f.business_categories).length) rows.push(['Business category', names('business_categories', f.business_categories)]);
    if (f.has_gst === 'yes') rows.push(['GST', 'With GST number']); else if (f.has_gst === 'no') rows.push(['GST', 'Without GST number']);
    if (f.referral === 'referred') rows.push(['Referral', 'Joined by referral']); else if (f.referral === 'not_referred') rows.push(['Referral', 'Not referred']);
    if (f.field_staff === 'yes') rows.push(['Staff type', 'Field staff only']); else if (f.field_staff === 'no') rows.push(['Staff type', 'Office staff only']);
    if (list(f.platforms).length) rows.push(['Platform', list(f.platforms).map(function (p) { return p === 'ios' ? 'iOS' : p === 'android' ? 'Android' : p; }).join(', ')]);
    if (f.only_with_device === true) rows.push(['Device', 'Has a device that can get notifications']);
    if (list(f.app_versions).length) rows.push(['App version', names('app_versions', f.app_versions)]);
    if (list(f.install_sources).length) rows.push(['Installed from', names('install_sources', f.install_sources)]);
    if (list(f.include_org_ids).length) rows.push(['Only these organisation IDs', list(f.include_org_ids).join(', ')]);
    if (list(f.exclude_org_ids).length) rows.push(['Left out organisation IDs', list(f.exclude_org_ids).join(', ')]);
    if (rows.length === 1) rows.push(['Other filters', 'None: ' + (f.org_status === 'inactive' ? 'every inactive client' : f.org_status === 'all' ? 'every client' : 'every active client') + ' matched']);
    return rows;
  }

  function exportModel(b, recips) {
    var rows = recips.items, total = rows.length;
    var read = 0, cnt = { sent: 0, failed: 0, no_device: 0, pending: 0 };
    rows.forEach(function (r) {
      if (r.read_at) read++;
      if (r.push_status === 'sent' || r.push_status === 'failed' || r.push_status === 'no_device') cnt[r.push_status]++; else cnt.pending++;
    });
    var st = STATUS[b.status] ? STATUS[b.status].label : String(b.status || '');
    var message = [
      ['Title', b.title || ''],
      ['Message', b.body || ''],
      ['Link', b.link_url || 'None'],
      ['Link button label', b.link_url ? (b.link_label || 'Open link') : 'None'],
      ['Picture', b.image_url || b.image_key ? 'Yes' : 'No'],
      ['Sent to', ROLE_LABEL[b.audience_role] || b.audience_role || ''],
      ['Status', st],
      ['Created by', b.created_by || ''],
      ['Scheduled for', b.scheduled_at ? fmtIST(b.scheduled_at) : 'Sent straight away'],
      ['Last sent', b.last_sent_at ? fmtIST(b.last_sent_at) : 'Not sent'],
      ['Times sent', Number(b.send_count || 0) > 1 ? b.send_count + ' (edited and sent again)' : String(Number(b.send_count || 0))]
    ];
    var complete = total >= Number(recips.total || 0);
    var result = [
      ['Recipients', total], ['Read', read], ['Unread', total - read], ['Read rate', (total ? Math.round(100 * read / total) : 0) + '%'],
      ['Notification sent', cnt.sent], ['Failed', cnt.failed], ['No device', cnt.no_device], ['Pending', cnt.pending]
    ];
    var cols = ['#', 'Company', 'Name', 'Role', 'Mobile', 'Email', 'Notification', 'Sent at (IST)', 'Read status', 'Read at (IST)'];
    var ist = function (v) { return fmtIST(v).replace(/ IST$/, ''); };            /* the column headings already say (IST) */
    var line = function (r, i) {
      return [i + 1, r.org_name || '', r.name || '', ROLE_NAME[r.role_id] || '', r.mobile_number || '', r.email || '', PUSH_LABEL[r.push_status] || 'Pending',
        ist(r.pushed_at), r.read_at ? 'Read' : 'Unread', ist(r.read_at)];
    };
    return { b: b, message: message, result: result, filters: filterRowsFull(b.filters), cols: cols, complete: complete, total: Number(recips.total || 0),
      all: rows.map(line), read: rows.filter(function (r) { return r.read_at; }).map(line), unread: rows.filter(function (r) { return !r.read_at; }).map(line), counts: result };
  }
  function exportFileName(b) {
    var t = String(b.title || 'message').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'message';
    return 'Broadcast - ' + t + ' - ' + istDateStr(Date.now());
  }

  function buildExcel(m) {
    var now = fmtIST(new Date().toISOString());
    var summary = [['Clockyn broadcast report'], ['Exported on', now], [], ['MESSAGE']].concat(m.message).concat([[], ['RESULT']]).concat(m.result)
      .concat(m.complete ? [] : [['Note', 'Only the first ' + num(EXPORT_MAX) + ' of ' + num(m.total) + ' recipients are in this file.']])
      .concat([[], ['FILTERS USED']]).concat(m.filters);
    var wb = XLSX.utils.book_new();
    var ws = XLSX.utils.aoa_to_sheet(summary);
    ws['!cols'] = [{ wch: 30 }, { wch: 100 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Summary');
    var widths = [{ wch: 5 }, { wch: 30 }, { wch: 24 }, { wch: 10 }, { wch: 15 }, { wch: 30 }, { wch: 14 }, { wch: 24 }, { wch: 12 }, { wch: 24 }];
    [['All recipients', m.all], ['Read', m.read], ['Unread', m.unread]].forEach(function (sh) {
      var rows = sh[1].map(function (r, i) { var c = r.slice(); c[0] = i + 1; return c; });
      var s = XLSX.utils.aoa_to_sheet([m.cols].concat(rows));
      s['!cols'] = widths;
      s['!autofilter'] = { ref: 'A1:' + String.fromCharCode(64 + m.cols.length) + Math.max(1, rows.length + 1) };
      XLSX.utils.book_append_sheet(wb, s, sh[0]);
    });
    XLSX.writeFile(wb, exportFileName(m.b) + '.xlsx');
  }

  /* the PDF fonts only know Latin letters: smart quotes, dashes and the rupee sign are mapped, anything else (emoji, Tamil, Hindi ...) becomes "?" */
  function pdfSafe(s, flag) {
    var o = String(s == null ? '' : s).replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '\uFFFD').replace(/[\u00a0\u2007\u2009\u202f]/g, ' ').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/\u20b9/g, 'Rs.').replace(/\u2022/g, '-');
    var unsupported = /[^\x09\x0A\x0D\x20-\x7E\xA1-\xFF]/g;
    if (flag && unsupported.test(o)) flag.changed = true;
    return o.replace(unsupported, '?');
  }
  function buildPdf(m) {
    var doc = new jspdf.jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    var W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 40, flag = { changed: false };
    var t = function (s) { return pdfSafe(s, flag); };
    var head = { fillColor: [30, 40, 60], textColor: 255, fontStyle: 'bold' };
    var margin = { left: M, right: M, bottom: 54 };
    doc.setFontSize(17); doc.setTextColor(30, 30, 30); doc.text('Broadcast report', M, 42);
    doc.setFontSize(10); doc.setTextColor(110, 110, 110);
    doc.text(doc.splitTextToSize(t(m.b.title || '') + '   |   Exported ' + fmtIST(new Date().toISOString()), W - 2 * M), M, 58);
    var y = 72;
    var kv = function (title, rows) {
      doc.autoTable({ startY: y, head: [[{ content: title, colSpan: 2 }]], body: rows.map(function (r) { return [t(r[0]), t(r[1])]; }), theme: 'grid',
        styles: { fontSize: 9, cellPadding: 4, overflow: 'linebreak', lineColor: [220, 224, 230] }, headStyles: head,
        columnStyles: { 0: { cellWidth: 150, fontStyle: 'bold', fillColor: [245, 247, 250] } }, margin: margin });
      y = doc.lastAutoTable.finalY + 14;
    };
    kv('Message', m.message);
    doc.autoTable({ startY: y, head: [m.counts.map(function (r) { return t(r[0]); })], body: [m.counts.map(function (r) { return t(r[1]); })], theme: 'grid',
      styles: { fontSize: 11, cellPadding: 6, halign: 'center', lineColor: [220, 224, 230] }, headStyles: head, margin: margin });
    y = doc.lastAutoTable.finalY + 14;
    kv('Filters used', m.filters);
    if (y > H - 130) { doc.addPage(); y = 44; }
    doc.setFontSize(12); doc.setTextColor(30, 30, 30);
    doc.text('Recipients (' + num(m.all.length) + (m.complete ? '' : ' of ' + num(m.total)) + ')', M, y + 6);
    doc.autoTable({ startY: y + 14, head: [m.cols.map(t)], body: m.all.map(function (r) { return r.map(function (c, i) { return i === 0 ? c : t(c) || '-'; }); }),
      styles: { fontSize: 7.5, cellPadding: 3.5, overflow: 'linebreak' }, headStyles: head, alternateRowStyles: { fillColor: [245, 247, 250] }, margin: margin,
      columnStyles: { 0: { cellWidth: 24 }, 1: { cellWidth: 108 }, 2: { cellWidth: 88 }, 3: { cellWidth: 44 }, 4: { cellWidth: 60 }, 5: { cellWidth: 126 }, 6: { cellWidth: 52 }, 7: { cellWidth: 84 }, 8: { cellWidth: 50 }, 9: { cellWidth: 84 } }, showHead: 'everyPage',
      didParseCell: function (d) {
        if (d.section === 'body' && d.column.index === 8) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.textColor = d.cell.raw === 'Read' ? [22, 128, 60] : [180, 83, 9]; }
      } });
    var n = doc.internal.getNumberOfPages();
    for (var i = 1; i <= n; i++) {
      doc.setPage(i); doc.setFontSize(8); doc.setTextColor(130, 130, 130);
      doc.text('Clockyn broadcast report', M, H - 18);
      doc.text('Page ' + i + ' of ' + n, W - M, H - 18, { align: 'right' });
      if (i === n && (flag.changed || !m.complete)) {
        var note = (flag.changed ? 'Some characters (emoji or non-Latin letters) cannot be shown in a PDF and appear as "?". The Excel file has the full text. ' : '') +
          (m.complete ? '' : 'Only the first ' + num(EXPORT_MAX) + ' of ' + num(m.total) + ' recipients are listed.');
        doc.text(doc.splitTextToSize(note, W - 2 * M), M, H - 34);
      }
    }
    doc.save(exportFileName(m.b) + '.pdf');
  }

  function runExport(item, kind, menuBtn) {
    var id = item.broadcast_id;
    if (exporting[id]) return;
    var lib = kind === 'xlsx' ? (typeof XLSX !== 'undefined') : (typeof jspdf !== 'undefined' && jspdf && jspdf.jsPDF && typeof jspdf.jsPDF.API.autoTable === 'function');
    closeExportMenus();
    if (!lib) { showToast('The export tool could not be loaded. Check your internet connection, reload the page and try again.', false); return; }
    var toggle = menuBtn.closest('.export-wrap').querySelector('[data-act="export-toggle"]');
    exporting[id] = true; toggle.disabled = true; toggle.classList.add('is-loading');
    showToast('Preparing the ' + (kind === 'xlsx' ? 'Excel' : 'PDF') + ' file…', true);
    var optsP = S.opts ? Promise.resolve() : loadOptions();
    optsP.then(function () { return api('GET', '/' + encodeURIComponent(id)); }).then(function (b) {
      b = b || {};
      if (!b.broadcast_id) b.broadcast_id = id;
      return fetchAllRecipients(id, function (have, total) { if (total > EXPORT_PAGE) showToast('Preparing the file… ' + num(have) + ' of ' + num(total) + ' recipients', true); })
        .then(function (r) {
          var m = exportModel(b, r);
          if (kind === 'xlsx') buildExcel(m); else buildPdf(m);
          showToast((kind === 'xlsx' ? 'Excel' : 'PDF') + ' file downloaded (' + plural(m.all.length, 'recipient', 'recipients') + ').', true);
        });
    }).catch(function (e) {
      showToast(e && e.status === 404 ? 'This broadcast no longer exists.' : 'Could not create the file: ' + (e && e.message ? e.message : 'unknown error'), false);
      if (e && e.status === 404) loadList({ silent: true });
    }).then(function () { delete exporting[id]; toggle.disabled = false; toggle.classList.remove('is-loading'); });
  }

  function onListClick(e) {
    var btn = e.target.closest ? e.target.closest('button[data-act]') : null;
    if (!btn || btn.disabled) return;
    var act = btn.getAttribute('data-act'), id = btn.getAttribute('data-id'), item = findItem(id);
    if (!item) return;
    if (act === 'recipients') openRecipients(item, btn);
    else if (act === 'export-toggle') toggleExportMenu(btn);
    else if (act === 'export-xlsx') runExport(item, 'xlsx', btn);
    else if (act === 'export-pdf') runExport(item, 'pdf', btn);
    else if (act === 'edit') startEdit(id, btn);
    else if (act === 'cancel') confirmCancel(item, btn);
    else if (act === 'delete') confirmDelete(item, btn);
  }
  function startEdit(id, btn) {
    btn.disabled = true; btn.classList.add('is-loading');
    api('GET', '/' + encodeURIComponent(id)).then(function (b) {
      b = b || {};
      if (!b.broadcast_id) b.broadcast_id = id;
      if (b.status === 'sending') { showToast('This broadcast is being sent right now. Edit it when sending has finished.', false); return loadList({ silent: true }); }
      fillComposer(b);
      showTab('compose', false);
      window.scrollTo({ top: 0 });
      $('bc-title').focus();
    }, function (e) {
      showToast(e.message, false);
      if (e.status === 404) loadList({ silent: true });
    }).then(function () { btn.disabled = false; btn.classList.remove('is-loading'); });
  }
  function confirmCancel(item, opener) {
    openConfirm({
      title: 'Cancel this scheduled broadcast?', ok: 'Cancel schedule', cancelText: 'Keep it', opener: opener, danger: true,
      html: '<div class="cf-msg"><b>' + esc(item.title) + '</b><span>Scheduled for ' + esc(fmtIST(item.scheduled_at)) + '</span></div><p class="modal-sub">It will not be sent. You can still edit it later and send it or schedule it again.</p>',
      run: function () { return api('POST', '/' + encodeURIComponent(item.broadcast_id) + '/cancel').then(function () { showToast('Broadcast cancelled', true); loadList({ silent: true }); }); }
    });
  }
  function confirmDelete(item, opener) {
    var sentLike = item.status === 'sent' || item.status === 'sending';
    openConfirm({
      title: 'Delete this broadcast?', ok: 'Delete', cancelText: 'Keep it', opener: opener, danger: true,
      html: '<div class="cf-msg"><b>' + esc(item.title) + '</b><span>' + esc(item.body) + '</span></div>' +
        '<p class="modal-sub">' + (sentLike ? 'It disappears from the app inbox of everyone who got it, and from this list.' : 'It is removed from this list and will not be sent.') + '</p>' +
        (sentLike ? '<p class="modal-note"><b>A notification that has already reached a phone cannot be recalled</b>: people may still see it there, but it no longer opens a message in the app.</p>' : '') +
        (item.status === 'sending' ? '<p class="modal-note">Sending stops after the batch that is in progress.</p>' : ''),
      run: function () { return api('DELETE', '/' + encodeURIComponent(item.broadcast_id)).then(function () { showToast('Broadcast deleted', true); loadList({ silent: true }); }); }
    });
  }

  /* ───────────────────────── recipients ───────────────────────── */
  var RC_TABS = [['all', 'All', 'recipient_count'], ['read', 'Read', 'read_count'], ['unread', 'Unread', 'unread_count'], ['failed', 'Failed', 'push_failed'], ['no_device', 'No device', 'no_device']];
  function openRecipients(item, opener) {
    var R = S.rc;
    R.id = item.broadcast_id; R.item = item; R.state = 'all'; R.q = ''; R.offset = 0;
    $('rc-title').textContent = 'Recipients: ' + item.title;
    $('rc-search').value = '';
    renderRcTabs();
    openModal('rc-modal', opener, $('rc-search'));
    loadRecipients();
  }
  function renderRcTabs() {
    var R = S.rc, it = R.item || {};
    $('rc-tabs').innerHTML = RC_TABS.map(function (t) {
      var on = R.state === t[0];
      return '<button type="button" class="tab' + (on ? ' active' : '') + '" role="tab" id="rc-tab-' + t[0] + '" data-state="' + t[0] + '" aria-selected="' + on + '" aria-controls="rc-panel"' + (on ? '' : ' tabindex="-1"') + '>' + esc(t[1]) +
        '<span class="tab-n">' + esc(num(it[t[2]] != null ? it[t[2]] : 0)) + '</span></button>';
    }).join('');
  }
  function rcSkeleton() { return '<div class="sk-stack">' + [100, 90, 95].map(function (w) { return '<div class="skeleton skeleton-line" style="width:' + w + '%"></div>'; }).join('') + '</div>'; }
  function loadRecipients() {
    var R = S.rc, seq = ++R.seq, panel = $('rc-panel');
    panel.innerHTML = rcSkeleton();
    var qs = 'state=' + encodeURIComponent(R.state) + '&q=' + encodeURIComponent(R.q) + '&limit=' + PAGE + '&offset=' + R.offset;
    api('GET', '/' + encodeURIComponent(R.id) + '/recipients?' + qs).then(function (d) {
      if (seq !== R.seq) return;
      var items = d && Array.isArray(d.items) ? d.items : [], total = d && d.total != null ? Number(d.total) : items.length;
      if (!items.length) {
        var names = { all: 'No recipients yet', read: 'Nobody has read it yet', unread: 'Everyone has read it', failed: 'No failed notifications', no_device: 'Everyone has a device' };
        panel.innerHTML = emptyHtml(R.q ? 'No matching recipients' : names[R.state] || 'Nothing here', R.q ? 'Try another search.' : '', 'users');
        return;
      }
      panel.innerHTML = '<div class="rc-wrap"><table class="rc-table"><thead><tr><th>Name</th><th>Organisation</th><th>Contact</th><th>Push</th><th>Read</th></tr></thead><tbody>' + items.map(rcRow).join('') + '</tbody></table></div>' +
        '<div class="bc-pager" style="border-top:0;padding:12px 0 0"><span>' + esc('Showing ' + num(R.offset + 1) + '–' + num(R.offset + items.length) + ' of ' + num(total)) + '</span>' +
        '<span class="btns"><button type="button" class="btn btn-ghost btn-sm" id="rc-prev"' + (R.offset <= 0 ? ' disabled' : '') + '>Previous</button><button type="button" class="btn btn-ghost btn-sm" id="rc-next"' + (R.offset + items.length >= total ? ' disabled' : '') + '>Next</button></span></div>';
      var prev = $('rc-prev'), next = $('rc-next');
      prev.addEventListener('click', function () { R.offset = Math.max(0, R.offset - PAGE); loadRecipients(); });
      next.addEventListener('click', function () { R.offset += PAGE; loadRecipients(); });
    }, function (e) {
      if (seq !== R.seq) return;
      panel.innerHTML = emptyHtml('Could not load the recipients', e.message, 'alert', true);
      $('sent-retry').addEventListener('click', loadRecipients);
    });
  }
  function rcRow(r) {
    var ps = r.push_status, pcls = ps === 'sent' ? 'badge-green' : ps === 'failed' ? 'badge-red' : 'badge-gray', plabel = ps === 'sent' ? 'Sent' : ps === 'failed' ? 'Failed' : ps === 'no_device' ? 'No device' : 'Not sent';
    return '<tr><td><div class="rc-name">' + esc(r.name || '(no name)') + '</div><div class="rc-sub">' + esc(ROLE_NAME[r.role_id] || '') + '</div></td><td>' + esc(r.org_name || '') + '</td>' +
      '<td class="c-contact">' + esc(r.mobile_number || '') + (r.email ? '<div class="rc-sub">' + esc(r.email) + '</div>' : '') + '</td>' +
      '<td class="c-push"><span class="badge ' + pcls + '">' + esc(plabel) + '</span></td>' +
      '<td class="c-read">' + (r.read_at ? '<span class="badge badge-green">Read</span><div class="rc-sub">' + esc(fmtIST(r.read_at)) + '</div>' : '<span class="badge badge-gray">Unread</span>') + '</td></tr>';
  }

  /* ───────────────────────── sidebar (mobile) + init ───────────────────────── */
  window.toggleSidebar = function () { document.querySelector('.sidebar').classList.toggle('open'); $('sidebar-overlay').classList.toggle('open'); };
  window.closeSidebar = function () { document.querySelector('.sidebar').classList.remove('open'); $('sidebar-overlay').classList.remove('open'); };
  window.handleLogout = function () { showLogoutModal(); };

  function init() {
    renderFilterPanel();
    $('bc-filters').addEventListener('input', onFilterInput);
    $('bc-filters').addEventListener('change', onFilterInput);
    $('bc-clear-filters').addEventListener('click', clearFilters);

    $('bc-title').addEventListener('input', function () { counter('bc-title', 'bc-title-count', 100); setErr('bc-title-err', ''); renderPhone(); });
    $('bc-body').addEventListener('input', function () { counter('bc-body', 'bc-body-count', 1000); setErr('bc-body-err', ''); renderPhone(); });
    $('bc-link').addEventListener('input', function () { setErr('bc-link-err', ''); renderPhone(); });
    $('bc-link-label').addEventListener('input', function () { setErr('bc-link-label-err', ''); renderPhone(); });
    $('bc-image-input').addEventListener('change', function (e) { onImagePick(e.target.files && e.target.files[0]); });
    $('bc-image-remove').addEventListener('click', function () { S.image = { key: null, url: null, busy: false }; setErr('bc-image-err', ''); renderImage(); $('bc-filebtn').focus(); });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="bc-role"]'), function (r) {
      r.addEventListener('change', function () { S.role = r.value; schedulePreview(); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="bc-mode"]'), function (r) { r.addEventListener('change', function () { setMode(r.value); }); });
    ['bc-date', 'bc-time'].forEach(function (id) { $(id).addEventListener('input', function () { setErr('bc-when-err', ''); renderWhenEcho(); }); });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="bc-prev"]'), function (r) { r.addEventListener('change', function () { S.prevMode = r.value; renderPhone(); }); });
    $('bc-send').addEventListener('click', onSendClick);
    $('bc-reset').addEventListener('click', function () { resetComposer(); showTab('sent', false); });

    /* tabs */
    ['compose', 'sent'].forEach(function (t) {
      $('tab-' + t).addEventListener('click', function () { showTab(t, false); });
      $('tab-' + t).addEventListener('keydown', function (e) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') { e.preventDefault(); showTab(t === 'compose' ? 'sent' : 'compose', true); }
      });
    });
    $('sent-new').addEventListener('click', function () { resetComposer(); showTab('compose', false); $('bc-title').focus(); });

    /* sent list */
    var onSearch = debounce(function () { S.list.q = $('sent-search').value.trim(); S.list.offset = 0; loadList(); }, 350);
    $('sent-search').addEventListener('input', onSearch);
    $('sent-status').addEventListener('change', function () { S.list.status = $('sent-status').value; S.list.offset = 0; loadList(); });
    $('sent-refresh').addEventListener('click', function () { loadList(); });
    $('sent-body').addEventListener('click', onListClick);
    $('sent-prev').addEventListener('click', function () { S.list.offset = Math.max(0, S.list.offset - PAGE); loadList(); });
    $('sent-next').addEventListener('click', function () { S.list.offset += PAGE; loadList(); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && S.tab === 'sent' && S.list.loaded) loadList({ silent: true }); });

    /* recipients modal */
    $('rc-x').addEventListener('click', function () { closeModal('rc-modal'); });
    $('rc-tabs').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-state]') : null;
      if (!b) return;
      S.rc.state = b.getAttribute('data-state'); S.rc.offset = 0; renderRcTabs(); $('rc-tab-' + S.rc.state).focus(); loadRecipients();
    });
    $('rc-tabs').addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      var ids = RC_TABS.map(function (t) { return t[0]; }), i = ids.indexOf(S.rc.state);
      i = e.key === 'ArrowRight' ? (i + 1) % ids.length : (i + ids.length - 1) % ids.length;
      e.preventDefault(); S.rc.state = ids[i]; S.rc.offset = 0; renderRcTabs(); $('rc-tab-' + ids[i]).focus(); loadRecipients();
    });
    $('rc-search').addEventListener('input', debounce(function () { S.rc.q = $('rc-search').value.trim(); S.rc.offset = 0; loadRecipients(); }, 300));

    counter('bc-title', 'bc-title-count', 100); counter('bc-body', 'bc-body-count', 1000);
    setMode('now'); renderImage(); applyEditUi();
    onFiltersChanged();
    syncDom();
    loadOptions();
    schedulePreview(true);
    renderSentList();
    if (location.hash === '#sent') showTab('sent', false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
