'use strict';
/* VIDEO HUB MOCK for e2e/console/videos.spec.js (admin console page pages/videos.html). Hooked into operator-mock.js.
 * A copy of the contract of the guide-video routes (table support_video) INCLUDING the new card fields:
 *   GET    /gen-dashboard/support-videos                -> [Row...]  Row = {id, video_name, s3_path, url, status, view_count, created_at,
 *                                                          duration_seconds|null, thumbnail_path|null, thumbnail_url|null, description|null}
 *   POST   /gen-dashboard/support-videos/upload-url     body {filename, content_type, kind?: 'video' (default) | 'thumbnail'}
 *                                                       -> {upload_url, s3_path, content_type, expires_in}; a thumbnail accepts image/jpeg|png|webp only
 *                                                          and its key lives under guide_videos/thumbs/
 *   POST   /gen-dashboard/support-videos                body {video_name, s3_path, duration_seconds?: int 0..86400, thumbnail_path?, description?: <= 300}
 *   PUT    /gen-dashboard/support-videos/{id}           body any of {video_name, status, duration_seconds, thumbnail_path (null clears), description ('' or null clears)}
 *   DELETE /gen-dashboard/support-videos/{id}
 *   PUT    /__s3/<key>   stands in for the presigned S3 PUT (no auth, like S3): the Content-Type must be the one that was signed.
 *   GET    /__s3/<key>   a 1x1 png (so thumbnails load in <img>) or some bytes.
 * Writes need a super admin (role_id 1: x-admin-id admin@clockyn.test); anyone else gets 403.
 * Control (operator route): POST /gen-dashboard/__videos/state
 *   { reset: true, empty: bool, failVideoPut: bool, failThumbPut: bool (the PUT of the picture answers 500), failThumbSlot: bool (the upload-url
 *     request for the picture answers 500), failCreate: {status, detail}, failUpdate: {status, detail} }
 *   GET /gen-dashboard/__videos/log -> [{kind:'api', method, path, body, who} | {kind:'s3', method:'PUT', key, contentType, size, status}] in order. */
const FORBIDDEN = 'Only role_id=1 admins can perform this action';
const EMAIL_ROLE = { 'admin@clockyn.test': 1, 'staff@clockyn.test': 2 };
const IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

function seed() {
  const t = (d) => '2026-12-' + d + 'T08:30:00+00:00';
  return [
    { id: 1, video_name: 'How to mark attendance', s3_path: 'guide_videos/seed-attendance.mp4', status: 1, view_count: 12, created_at: t('01'),
      duration_seconds: 83, thumbnail_path: 'guide_videos/thumbs/seed-attendance.jpg', description: 'Mark attendance in two taps.' },
    { id: 2, video_name: 'Old export guide', s3_path: 'guide_videos/seed-export.mp4', status: 1, view_count: 3, created_at: t('02'),
      duration_seconds: null, thumbnail_path: null, description: null },
    { id: 3, video_name: 'Payroll basics', s3_path: 'guide_videos/seed-payroll.mp4', status: 0, view_count: 0, created_at: t('03'),
      duration_seconds: 3725, thumbnail_path: null, description: 'Run payroll for the month.' },
  ];
}

function createVideosMock() {
  const st = { rows: seed(), nextId: 4, seq: 0, signed: new Map(), objects: new Map(), failVideoPut: false, failThumbPut: false, failThumbSlot: false, failCreate: null, failUpdate: null, log: [] };
  const reset = () => {
    st.rows = seed(); st.nextId = 4; st.seq = 0; st.signed = new Map(); st.objects = new Map();
    st.failVideoPut = false; st.failThumbPut = false; st.failThumbSlot = false; st.failCreate = null; st.failUpdate = null; st.log = [];
    st.rows.forEach((r) => { st.objects.set(r.s3_path, { size: 1 }); if (r.thumbnail_path) st.objects.set(r.thumbnail_path, { size: 1 }); });
  };
  reset();
  const bad = (detail, status = 400) => [status, { detail }];
  const isInt = (n) => typeof n === 'number' && Number.isInteger(n);

  /* the card fields shared by create and update; returns an error answer or null, and writes into `into` */
  function applyCard(b, into) {
    if ('duration_seconds' in b && b.duration_seconds != null) {
      if (!isInt(b.duration_seconds) || b.duration_seconds < 0 || b.duration_seconds > 86400) return bad('duration_seconds must be a whole number from 0 to 86400', 422);
      into.duration_seconds = b.duration_seconds;
    } else if ('duration_seconds' in b) into.duration_seconds = null;
    if ('thumbnail_path' in b) {
      if (b.thumbnail_path === null) into.thumbnail_path = null;
      else if (typeof b.thumbnail_path !== 'string' || b.thumbnail_path.indexOf('guide_videos/thumbs/') !== 0) return bad('thumbnail_path must be a key returned by upload-url with kind thumbnail', 422);
      else if (!st.objects.has(b.thumbnail_path)) return bad('thumbnail_path was never uploaded', 422);
      else into.thumbnail_path = b.thumbnail_path;
    }
    if ('description' in b) {
      if (b.description != null && typeof b.description !== 'string') return bad('description must be text', 422);
      if (typeof b.description === 'string' && b.description.length > 300) return bad('description is too long (300 characters at most)', 422);
      into.description = b.description ? b.description : null;
    }
    return null;
  }

  const view = (r, base) => Object.assign({}, r, {
    url: base + '/__s3/' + r.s3_path + '?sig=video',
    thumbnail_url: r.thumbnail_path ? base + '/__s3/' + r.thumbnail_path + '?sig=thumb' : null,
  });

  function uploadUrl(b, base) {
    const kind = b.kind == null ? 'video' : b.kind;
    if (kind !== 'video' && kind !== 'thumbnail') return bad("kind must be 'video' or 'thumbnail'", 422);
    if (typeof b.filename !== 'string' || !b.filename) return bad('filename is required', 422);
    const ct = String(b.content_type || '');
    if (kind === 'thumbnail') {
      if (st.failThumbSlot) return bad('Could not sign the upload', 500);
      if (IMG_TYPES.indexOf(ct) < 0) return bad('A thumbnail must be image/jpeg, image/png or image/webp', 400);
    } else if (ct.indexOf('video/') !== 0) return bad('Only video files can be uploaded', 400);
    st.seq += 1;
    const safe = b.filename.replace(/[^A-Za-z0-9._-]+/g, '_');
    const key = (kind === 'thumbnail' ? 'guide_videos/thumbs/' : 'guide_videos/') + st.seq + '-' + safe;
    st.signed.set(key, ct);
    return [200, { upload_url: base + '/__s3/' + key + '?sig=put', s3_path: key, content_type: ct, expires_in: 3600 }];
  }

  function create(b) {
    if (st.failCreate) return bad(st.failCreate.detail || 'Failed', st.failCreate.status || 500);
    const name = typeof b.video_name === 'string' ? b.video_name.trim() : '';
    if (!name) return bad('video_name is required', 422);
    if (name.length > 150) return bad('video_name is too long (150 characters at most)', 422);
    if (typeof b.s3_path !== 'string' || b.s3_path.indexOf('guide_videos/') !== 0 || b.s3_path.indexOf('guide_videos/thumbs/') === 0) return bad('s3_path must be a key returned by upload-url', 422);
    if (!st.objects.has(b.s3_path)) return bad('The video was never uploaded', 422);
    const row = { id: st.nextId++, video_name: name, s3_path: b.s3_path, status: 1, view_count: 0, created_at: new Date().toISOString(),
      duration_seconds: null, thumbnail_path: null, description: null };
    const e = applyCard(b, row);
    if (e) { st.nextId -= 1; return e; }
    st.rows.push(row);
    return [200, { success: true, video: row }];
  }

  function update(id, b) {
    if (st.failUpdate) return bad(st.failUpdate.detail || 'Failed', st.failUpdate.status || 500);
    const row = st.rows.find((r) => String(r.id) === String(id));
    if (!row) return bad('Video not found', 404);
    const keys = ['video_name', 'status', 'duration_seconds', 'thumbnail_path', 'description'].filter((k) => k in b);
    if (!keys.length) return bad('Nothing to change', 400);
    const next = Object.assign({}, row);
    if ('video_name' in b) {
      const name = typeof b.video_name === 'string' ? b.video_name.trim() : '';
      if (!name || name.length > 150) return bad('video_name must be 1 to 150 characters', 422);
      next.video_name = name;
    }
    if ('status' in b) { if (b.status !== 0 && b.status !== 1) return bad('status must be 0 or 1', 422); next.status = b.status; }
    const e = applyCard(b, next);
    if (e) return e;
    Object.assign(row, next);
    return [200, { success: true, video: row }];
  }

  /* [status, body] for the routes of this mock, null for a path that is not ours. `role` 1 = super admin. */
  function handle(method, path, params, body, who, role, base) {
    if (path === '/gen-dashboard/__videos/log') return [200, st.log];
    if (path === '/gen-dashboard/__videos/state' && method === 'POST') {
      const b = body || {};
      if (b.reset) reset();
      if (b.empty === true) st.rows = [];
      if ('failVideoPut' in b) st.failVideoPut = !!b.failVideoPut;
      if ('failThumbPut' in b) st.failThumbPut = !!b.failThumbPut;
      if ('failThumbSlot' in b) st.failThumbSlot = !!b.failThumbSlot;
      if ('failCreate' in b) st.failCreate = b.failCreate || null;
      if ('failUpdate' in b) st.failUpdate = b.failUpdate || null;
      return [200, { ok: true }];
    }
    const m = /^\/gen-dashboard\/support-videos(\/upload-url|\/([^/]+))?$/.exec(path);
    if (!m) return null;
    st.log.push({ kind: 'api', method, path, body: method === 'GET' ? null : body, who });
    if (method === 'GET' && !m[1]) return [200, st.rows.map((r) => view(r, base))];
    if (role !== 1) return bad(FORBIDDEN, 403);
    if (method === 'POST' && m[1] === '/upload-url') return uploadUrl(body || {}, base);
    if (method === 'POST' && !m[1]) return create(body || {});
    if (method === 'PUT' && m[2]) return update(m[2], body || {});
    if (method === 'DELETE' && m[2]) {
      const i = st.rows.findIndex((r) => String(r.id) === String(m[2]));
      if (i < 0) return bad('Video not found', 404);
      st.rows.splice(i, 1);
      return [200, { success: true }];
    }
    return bad('Method Not Allowed', 405);
  }

  /* the stand-in for the presigned S3 PUT; returns the status */
  function putObject(path, contentType, size) {
    const key = decodeURIComponent(path.slice('/__s3/'.length));
    const isThumb = key.indexOf('guide_videos/thumbs/') === 0;
    let status = 200;
    if (!st.signed.has(key)) status = 403;                                              /* not a key we signed */
    else if (st.signed.get(key) !== contentType) status = 403;                          /* SignatureDoesNotMatch: the type differs from the signed one */
    else if (isThumb ? st.failThumbPut : st.failVideoPut) status = 500;
    if (status === 200) st.objects.set(key, { size });
    st.log.push({ kind: 's3', method: 'PUT', key, contentType, size, status });
    return status;
  }

  function getObject(path) {
    const key = decodeURIComponent(path.slice('/__s3/'.length));
    return key.indexOf('guide_videos/thumbs/') === 0 ? { type: 'image/png', body: PNG_1X1 } : { type: 'video/mp4', body: Buffer.from('mock video bytes') };
  }

  return { handle, putObject, getObject, reset, EMAIL_ROLE };
}

module.exports = { createVideosMock };
