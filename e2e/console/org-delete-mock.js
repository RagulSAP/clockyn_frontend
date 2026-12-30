'use strict';
/* Organizations part of the operator mock, for e2e/console/org-delete.spec.js (hooked into operator-mock.js with ONE line).
 * It only answers while it is switched on, so every other console spec keeps getting the generic mock answers.
 *   POST /gen-dashboard/__orgdel/state   { reset: true } | { on: true }     switch off / on with the seed below
 *   GET  /gen-dashboard/__orgdel/calls   -> [{method, path, body}]          the delete / restore calls the page made, in order
 * While on it serves:
 *   GET    /gen-dashboard/organizations            the main list (deleted organisations are NOT in it, like the real route)
 *   GET    /gen-dashboard/organizations/deleted    the Deleted tab
 *   DELETE /gen-dashboard/organizations/:id        body {changed_by, mode: 'soft'|'hard'}: soft moves it to the Deleted tab, hard removes it
 *   POST   /gen-dashboard/organizations/:id/restore  moves it back
 *   POST   .../activate | .../deactivate           answered {success:true} */

let st = { on: false, active: [], deleted: [], calls: [] };

const active = (id, name) => ({
  org_id: id, org_name: name, org_address: 'Main Road', gst_number: '', state: 'Tamil Nadu', district: 'Chennai', pincode: '600001',
  email: id + '@example.com', mobile: '919000000' + id.slice(-1), emp_count: 3, attendance_activity_count: 0, sub_status: 'ACTIVE', plan_name: 'Pro',
  joined: '01 Jan 2026', start_date: '2026-01-01', end_date: '2027-01-01', free_trial_end_date: null, free_trial_end: null, payment_status: 'paid', org_status: 1,
});
const deleted = (id, name) => ({
  org_id: id, org_name: name, org_address: 'Old Road', gst_number: '29ABCDE1234F1Z5', state: 'Tamil Nadu', district: 'Madurai', pincode: '625001',
  email: id + '@example.com', mobile: '919100000' + id.slice(-1), staff_count: 4, sub_status: 'ACTIVE', plan_name: 'Pro', plan_end: '2027-02-01',
  total_paid: 11800, payments: 2, joined: '05 Feb 2026', deleted_at: '30 Dec 2026, 10:15', deleted_by: '9000000009',
});
function seed() {
  return { on: true, calls: [], active: [active('o1', 'Acme Traders'), active('o2', 'Beta Works')], deleted: [deleted('d1', 'Old Madurai Co')] };
}

function handle(method, path, _search, body) {
  if (path === '/gen-dashboard/__orgdel/state' && method === 'POST') {
    st = body && body.on ? seed() : { on: false, active: [], deleted: [], calls: [] };
    return [200, { ok: true }];
  }
  if (!st.on) return null;
  if (path === '/gen-dashboard/__orgdel/calls' && method === 'GET') return [200, st.calls];
  if (path === '/gen-dashboard/organizations' && method === 'GET') return [200, st.active];
  if (path === '/gen-dashboard/organizations/deleted' && method === 'GET') return [200, st.deleted];
  let m = path.match(/^\/gen-dashboard\/organizations\/([^/]+)\/(activate|deactivate|restore)$/);
  if (m && method === 'POST') {
    st.calls.push({ method, path, body });
    if (m[2] === 'restore') {
      const i = st.deleted.findIndex((o) => o.org_id === m[1]);
      if (i < 0) return [400, { detail: 'This organization is not deleted.' }];
      const o = st.deleted.splice(i, 1)[0];
      st.active.push(active(o.org_id, o.org_name));
    }
    return [200, { success: true }];
  }
  m = path.match(/^\/gen-dashboard\/organizations\/([^/]+)$/);
  if (m && method === 'DELETE') {
    st.calls.push({ method, path, body });
    const mode = body && body.mode;
    if (mode !== 'soft' && mode !== 'hard') return [422, { detail: 'mode must be soft or hard' }];
    const ai = st.active.findIndex((o) => o.org_id === m[1]);
    const di = st.deleted.findIndex((o) => o.org_id === m[1]);
    if (ai < 0 && di < 0) return [404, { detail: 'Organization not found' }];
    if (mode === 'soft') {
      if (ai < 0) return [409, { detail: 'This organization is already deleted.' }];
      const o = st.active.splice(ai, 1)[0];
      st.deleted.unshift(deleted(o.org_id, o.org_name));
    } else if (ai >= 0) st.active.splice(ai, 1);
    else st.deleted.splice(di, 1);
    return [200, { success: true }];
  }
  return null;
}

module.exports = { handle, active: () => st.on };
