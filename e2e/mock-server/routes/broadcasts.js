'use strict';
/**
 * Marketing broadcasts ("Offers & Updates"), APP side (contract section 4): inbox, unread count, mark read, mark all read. Plus the
 * console-side behaviour the tests need (`inject`, `edit`, `remove`, `clear`, `dump`, driven by `/__test/broadcasts/*`, see index.js).
 * Every role may call the app endpoints; the caller's `user_id` must be a known active user (403 otherwise, like the auth layer).
 * Data model and seed: ../broadcastSeed.js.
 */
const { fail } = require('../lib/http');
const D = require('../domain');
const T = require('../lib/time');
const { addBroadcast, audienceUserIds, emptyBroadcasts } = require('../broadcastSeed');

const ok = (extra) => ({ success: true, ...extra });
const MAX_LIMIT = 50;

function caller(c, userId) {
  const u = userId ? D.user(c.s, userId) : null;
  if (!u || u.status !== 1) fail(403, 'Forbidden');
  return u;
}

/** The user's recipient rows whose message still exists, newest first. */
function inboxRows(c, userId) {
  const b = c.s.broadcasts;
  const live = new Map(b.items.filter((x) => !x.deleted).map((x) => [x.broadcast_id, x]));
  return b.rows
    .filter((r) => r.user_id === userId && live.has(r.broadcast_id))
    .sort((x, y) => y.id - x.id)
    .map((r) => ({ row: r, item: live.get(r.broadcast_id) }));
}

function wire(c, { row, item }) {
  return {
    broadcast_id: item.broadcast_id,
    title: item.title,
    body: item.body,
    image_url: item.image_key ? D.abs(c.origin, `/files/${item.image_key}`) : null,
    link_url: item.link_url,
    link_label: item.link_label,
    sent_at: item.sent_at,
    edited: item.edited,
    read: row.read_at !== null,
  };
}

function register(r) {
  r.get('/broadcasts/inbox', (c) => {
    const u = caller(c, c.q.user_id);
    const limit = Math.min(MAX_LIMIT, Math.max(1, Number(c.q.limit) || 30));
    const before = c.q.before_id ? Number(c.q.before_id) : null;
    const rows = inboxRows(c, u.user_id).filter((x) => before === null || x.row.id < before);
    const page = rows.slice(0, limit);
    return { items: page.map((x) => wire(c, x)), next_before_id: rows.length > limit ? page[page.length - 1].row.id : null };
  });

  r.get('/broadcasts/unread-count', (c) => {
    const u = caller(c, c.q.user_id);
    return { unread: inboxRows(c, u.user_id).filter((x) => x.row.read_at === null).length };
  });

  r.put('/broadcasts/read', (c) => {
    const u = caller(c, c.b.user_id);
    const hit = inboxRows(c, u.user_id).find((x) => x.item.broadcast_id === c.b.broadcast_id);
    if (!hit) fail(404, 'Broadcast not found');
    if (hit.row.read_at === null) hit.row.read_at = T.isoNow();
    return ok();
  });

  r.put('/broadcasts/read-all', (c) => {
    const u = caller(c, c.b.user_id);
    let updated = 0;
    for (const x of inboxRows(c, u.user_id)) {
      if (x.row.read_at === null) {
        x.row.read_at = T.isoNow();
        updated += 1;
      }
    }
    return ok({ updated });
  });
}

// ─── test controls (the web console is not part of this mock) ──────────────────────────────────────────────────

/**
 * `POST /__test/broadcasts/inject` { title?, body?, image?: bool, link_url?, link_label?, edited?, audience_role? (default everyone),
 * user_ids? (overrides the audience), count? (default 1: "title 1".."title n", each newer than the previous), read?: bool }
 * -> { ok, items: [{ broadcast_id, title }], recipients }
 */
function inject(c, body) {
  const count = Math.min(200, Math.max(1, Number(body.count) || 1));
  const role = body.audience_role || 'everyone';
  const ids = Array.isArray(body.user_ids) && body.user_ids.length ? body.user_ids : audienceUserIds(c.s, role);
  const items = [];
  for (let i = 1; i <= count; i += 1) {
    const title = body.title || 'New offer from Clockyn';
    const item = addBroadcast(
      c.s,
      {
        title: count > 1 ? `${title} ${i}` : title,
        body: body.body || 'A fresh message from the Clockyn team.',
        image_key: body.image ? 'broadcasts/injected.png' : null,
        link_url: body.link_url || null,
        link_label: body.link_label || null,
        edited: !!body.edited,
        audience_role: role,
        read: !!body.read,
      },
      ids,
    );
    items.push({ broadcast_id: item.broadcast_id, title: item.title });
  }
  return { ok: true, items, recipients: ids.length };
}

/** `POST /__test/broadcasts/edit` { broadcast_id, title?, body?, image?, link_url?, link_label? }: a SENT message is edited: unread again for everybody, `edited` true. */
function edit(c, body) {
  const item = c.s.broadcasts.items.find((x) => x.broadcast_id === body.broadcast_id && !x.deleted);
  if (!item) return { ok: false, error: 'no such broadcast' };
  for (const k of ['title', 'body', 'link_url', 'link_label']) if (body[k] !== undefined) item[k] = body[k];
  if (body.image !== undefined) item.image_key = body.image ? 'broadcasts/injected.png' : null;
  item.edited = true;
  item.sent_at = T.isoNow();
  for (const row of c.s.broadcasts.rows) if (row.broadcast_id === item.broadcast_id) row.read_at = null;
  return { ok: true };
}

/** `POST /__test/broadcasts/remove` { broadcast_id }: deleted in the console, gone from every inbox. */
function remove(c, body) {
  const item = c.s.broadcasts.items.find((x) => x.broadcast_id === body.broadcast_id);
  if (!item) return { ok: false, error: 'no such broadcast' };
  item.deleted = true;
  return { ok: true };
}

/** `POST /__test/broadcasts/clear`: no messages at all (empty state). */
function clear(c) {
  c.s.broadcasts = emptyBroadcasts();
  return { ok: true };
}

/** `GET /__test/broadcasts?user_id=`: the messages with the read state of one user (or every row). */
function dump(c, query) {
  const b = c.s.broadcasts;
  const rows = query.user_id ? b.rows.filter((r) => r.user_id === query.user_id) : b.rows;
  return { items: b.items.map((x) => ({ ...x })), rows: rows.map((r) => ({ ...r })) };
}

module.exports = { register, inject, edit, remove, clear, dump };
