'use strict';
/* Admin web console: the Video Hub > Videos page (pages/videos.html) card fields: the length and thumbnail the browser reads from a chosen file at
 * upload time, the optional description, editing them later, and what the list shows. Runs against e2e/console/operator-mock.js +
 * videos-mock.js (the guide-video routes and a stand-in for the presigned S3 PUT; see videos-mock.js for the contract).
 *
 * The headless Chromium used here cannot be relied on to decode a real video, so an init script replaces the media layer of
 * <video> elements with a fake (window.__fake: width, height, duration): src on a video "loads" at once, reports that size and
 * length, and every seek completes. The page's own code (hidden <video>, canvas, toBlob, uploads, requests) runs unchanged, and the
 * picture it uploads is a real JPEG made by a real canvas. What these tests do NOT prove: decoding a real mp4 / mov, and S3 CORS. */
const { test, expect } = require('@playwright/test');

const API = 'http://127.0.0.1:' + (process.env.CONSOLE_API_PORT || 8891);

const FAKE_MEDIA = `(() => {
  const fake = window.__fake = { width: 360, height: 640, duration: 83.4 };
  const P = HTMLMediaElement.prototype;
  const srcs = new WeakMap();
  const orig = Object.getOwnPropertyDescriptor(P, 'src');
  Object.defineProperty(P, 'src', { configurable: true,
    get() { return this.tagName === 'VIDEO' ? (srcs.get(this) || '') : orig.get.call(this); },
    set(v) {
      if (this.tagName !== 'VIDEO') { orig.set.call(this, v); return; }
      const url = String(v); srcs.set(this, url);
      setTimeout(() => { if (srcs.get(this) === url) this.dispatchEvent(new Event('loadedmetadata')); }, 0);
    } });
  P.load = function () { srcs.delete(this); };
  P.play = function () { return Promise.resolve(); };
  Object.defineProperty(P, 'duration', { configurable: true, get() { return srcs.has(this) ? fake.duration : NaN; } });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get() { return srcs.has(this) ? fake.width : 0; } });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get() { return srcs.has(this) ? fake.height : 0; } });
  let t = 0;
  Object.defineProperty(P, 'currentTime', { configurable: true, get() { return t; },
    set(v) { t = v; window.__seeks = (window.__seeks || []).concat([v]); setTimeout(() => this.dispatchEvent(new Event('seeked')), 0); } });
})();`;

async function vState(request, body) { expect((await request.post(API + '/gen-dashboard/__videos/state', { data: body })).ok()).toBeTruthy(); }
async function vLog(request) { return (await request.get(API + '/gen-dashboard/__videos/log')).json(); }
const apiCalls = (log, method, path) => log.filter((e) => e.kind === 'api' && e.method === method && (!path || e.path === path));
const s3Puts = (log) => log.filter((e) => e.kind === 's3');
const UPLOAD_URL = '/gen-dashboard/support-videos/upload-url';
const VIDEOS = '/gen-dashboard/support-videos';

async function login(page, email = 'admin@clockyn.test') {
  await page.goto('/pages/login.html');
  await page.locator('#email').fill(email);
  await page.locator('#loginBtn').click();
  await expect(page.locator('#otpGroup')).toBeVisible();
  await page.locator('.otp-box').first().click();
  await page.keyboard.type('123456');
  await page.locator('#loginBtn').click();
  await page.waitForURL(/dashboard\.html$/);
}

/* signs in as a super admin, opens the page and waits for the three seeded videos; returns the page errors seen */
async function openPage(page, request) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  expect((await request.post(API + '/__op/state', { data: { reset: true } })).ok()).toBeTruthy();
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: '' }));
  await page.addInitScript(FAKE_MEDIA);
  await login(page);
  await page.goto('/pages/videos.html');
  await expect(page.locator('#videos-tbody .vname')).toHaveCount(3);
  return errors;
}

const row = (page, name) => page.locator('#videos-tbody tr', { hasText: name });
const mp4 = (name = 'tour.mp4') => ({ name, mimeType: 'video/mp4', buffer: Buffer.from('not really a video') });
const png = (name = 'cover.png', bytes = 200) => ({ name, mimeType: 'image/png', buffer: Buffer.alloc(bytes, 1) });

async function chooseVideo(page, file = mp4()) {
  await page.locator('#upload-btn').click();
  await expect(page.locator('#upload-modal')).toHaveClass(/\bopen\b/);
  await page.locator('#u-file').setInputFiles(file);
  await expect(page.locator('#u-cover')).toBeVisible();
}

test('list: a thumbnail (or placeholder), the length, the description; search also matches the description', async ({ page, request }) => {
  const errors = await openPage(page, request);
  await expect(page.locator('.vtable thead th')).toHaveText(['Video', 'Length', 'Status', 'Views', 'Added', 'Actions']);
  await expect(row(page, 'How to mark attendance').locator('td.len')).toHaveText('1:23');
  await expect(row(page, 'Payroll basics').locator('td.len')).toHaveText('1:02:05');        // over an hour: h:mm:ss
  await expect(row(page, 'Old export guide').locator('td.len')).toHaveText('—');
  await expect(row(page, 'How to mark attendance').locator('.vthumb img')).toHaveCount(1);
  await expect(row(page, 'Old export guide').locator('.vthumb img')).toHaveCount(0);        // placeholder: the play icon only
  await expect(row(page, 'Old export guide').locator('.vthumb svg')).toHaveCount(1);
  await expect(row(page, 'How to mark attendance').locator('.vdesc')).toHaveText('Mark attendance in two taps.');
  await expect(row(page, 'Old export guide').locator('.vdesc')).toHaveCount(0);
  await page.locator('#search-input').fill('payroll for the month');
  await expect(page.locator('#videos-tbody .vname')).toHaveText(['Payroll basics']);
  expect(errors).toEqual([]);
});

test('upload with a thumbnail: length and frame are read, the video, then the picture, are PUT, and create carries all the fields', async ({ page, request }) => {
  const errors = await openPage(page, request);
  await chooseVideo(page);
  await expect(page.locator('#u-cover-len')).toHaveText('Length: 1:23');                    // 83.4 s
  await expect(page.locator('#u-cover-img')).toBeVisible();                                 // the frame taken from the video
  await expect(page.locator('#u-thumb-remove')).toBeVisible();
  expect(await page.evaluate(() => window.__seeks)).toEqual([1]);                           // min(1, 83.4 / 2)
  await expect(page.locator('#u-name')).toHaveValue('tour');
  await page.locator('#u-desc').fill('Two taps to mark attendance');
  await expect(page.locator('#u-desc-count')).toHaveText('27/300');
  await page.locator('#u-submit').click();
  await expect(page.locator('#u-view-done')).toBeVisible();

  const log = await vLog(request);
  const posts = apiCalls(log, 'POST');
  expect(posts.map((e) => e.path)).toEqual([UPLOAD_URL, UPLOAD_URL, VIDEOS]);
  expect(posts[0].body).toEqual({ filename: 'tour.mp4', content_type: 'video/mp4' });     // the video request is unchanged: no kind
  expect(posts[1].body).toEqual({ filename: 'thumbnail.jpg', content_type: 'image/jpeg', kind: 'thumbnail' });
  const puts = s3Puts(log);
  expect(puts).toHaveLength(2);
  expect(puts[0].key).toMatch(/^guide_videos\/(?!thumbs\/)/);
  expect(puts[0].contentType).toBe('video/mp4');
  expect(puts[1].key).toMatch(/^guide_videos\/thumbs\//);
  expect(puts[1].contentType).toBe('image/jpeg');
  expect(puts[1].size).toBeGreaterThan(0);
  expect(puts.every((p) => p.status === 200)).toBeTruthy();
  expect(posts[2].body).toEqual({ video_name: 'tour', s3_path: puts[0].key, duration_seconds: 83, thumbnail_path: puts[1].key, description: 'Two taps to mark attendance' });

  await page.locator('#u-view-done .btn-primary').click();
  await expect(page.locator('#upload-modal')).not.toHaveClass(/\bopen\b/);
  await expect(row(page, 'tour').locator('td.len')).toHaveText('1:23');
  await expect(row(page, 'tour').locator('.vthumb img')).toHaveCount(1);
  await expect(row(page, 'tour').locator('.vdesc')).toHaveText('Two taps to mark attendance');
  expect(errors).toEqual([]);
});

test('upload without a thumbnail (removed): one upload-url, no thumbnail_path, no empty description', async ({ page, request }) => {
  await openPage(page, request);
  await chooseVideo(page);
  await expect(page.locator('#u-cover-img')).toBeVisible();
  await page.locator('#u-thumb-remove').click();
  await expect(page.locator('#u-cover-img')).toBeHidden();
  await expect(page.locator('#u-thumb-remove')).toBeHidden();
  await expect(page.locator('#u-cover-hint')).toContainText('plain placeholder');
  await page.locator('#u-submit').click();
  await expect(page.locator('#u-view-done')).toBeVisible();
  const log = await vLog(request);
  expect(apiCalls(log, 'POST').map((e) => e.path)).toEqual([UPLOAD_URL, VIDEOS]);
  expect(s3Puts(log)).toHaveLength(1);
  expect(apiCalls(log, 'POST', VIDEOS)[0].body).toEqual({ video_name: 'tour', s3_path: s3Puts(log)[0].key, duration_seconds: 83 });
});

test('thumbnail upload fails after the video went up: the video is still created, without a thumbnail, and a toast says so', async ({ page, request }) => {
  await openPage(page, request);
  await vState(request, { failThumbPut: true });
  await chooseVideo(page);
  await page.locator('#u-submit').click();
  await expect(page.locator('#u-view-done')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('thumbnail was skipped');
  const log = await vLog(request);
  const create = apiCalls(log, 'POST', VIDEOS)[0].body;
  expect(create).toEqual({ video_name: 'tour', s3_path: s3Puts(log)[0].key, duration_seconds: 83 });
  expect(s3Puts(log).map((p) => p.status)).toEqual([200, 500]);
  await page.locator('#u-view-done .btn-primary').click();
  await expect(row(page, 'tour').locator('.vname')).toBeVisible();
  await expect(row(page, 'tour').locator('.vthumb img')).toHaveCount(0);
});

test('the picture cannot be signed (upload-url fails for it): same result, the video is saved without a thumbnail', async ({ page, request }) => {
  await openPage(page, request);
  await vState(request, { failThumbSlot: true });
  await chooseVideo(page);
  await page.locator('#u-submit').click();
  await expect(page.locator('#u-view-done')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('thumbnail was skipped');
  expect(apiCalls(await vLog(request), 'POST', VIDEOS)[0].body.thumbnail_path).toBeUndefined();
});

for (const [label, duration] of [['NaN', NaN], ['Infinity', Infinity]]) {
  test(`a file whose length is ${label} and whose frame cannot be drawn: a quiet hint, and the upload still works with no extras`, async ({ page, request }) => {
    await openPage(page, request);
    await page.evaluate((d) => { window.__fake.duration = d; HTMLCanvasElement.prototype.toBlob = function (cb) { cb(null); }; }, duration);
    await chooseVideo(page);
    await expect(page.locator('#u-cover-len')).toHaveText('Length: unknown');
    await expect(page.locator('#u-cover-img')).toBeHidden();
    await expect(page.locator('#u-cover-hint')).toContainText('could not be read');
    await expect(page.locator('#u-error')).toHaveText('');
    await expect(page.locator('#u-submit')).toBeEnabled();
    await page.locator('#u-submit').click();
    await expect(page.locator('#u-view-done')).toBeVisible();
    const log = await vLog(request);
    expect(apiCalls(log, 'POST').map((e) => e.path)).toEqual([UPLOAD_URL, VIDEOS]);
    expect(apiCalls(log, 'POST', VIDEOS)[0].body).toEqual({ video_name: 'tour', s3_path: s3Puts(log)[0].key });
  });
}

test('choosing another image: checks type and size, then replaces the frame and is uploaded with its own type', async ({ page, request }) => {
  await openPage(page, request);
  await chooseVideo(page);
  await page.locator('#u-thumb-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await expect(page.locator('#u-thumb-error')).toHaveText('The image must be a JPEG, PNG or WebP file.');
  await page.locator('#u-thumb-file').setInputFiles(png('big.png', 2 * 1024 * 1024 + 1));
  await expect(page.locator('#u-thumb-error')).toHaveText('The image is larger than 2 MB. Choose a smaller one.');
  await expect(page.locator('#u-cover-img')).toBeVisible();                                  // the auto frame is still there
  await page.locator('#u-thumb-file').setInputFiles(png('cover.png'));
  await expect(page.locator('#u-thumb-error')).toHaveText('');
  await expect(page.locator('#u-cover-hint')).toContainText('This image is shown');
  await page.locator('#u-submit').click();
  await expect(page.locator('#u-view-done')).toBeVisible();
  const log = await vLog(request);
  expect(apiCalls(log, 'POST', UPLOAD_URL)[1].body).toEqual({ filename: 'cover.png', content_type: 'image/png', kind: 'thumbnail' });
  expect(s3Puts(log)[1].contentType).toBe('image/png');
  expect(s3Puts(log)[1].size).toBe(200);
});

test('a description over 300 characters is refused before anything is uploaded; the counter follows the typing', async ({ page, request }) => {
  await openPage(page, request);
  await chooseVideo(page);
  await page.locator('#u-desc').fill('x'.repeat(301));
  await expect(page.locator('#u-desc-count')).toHaveText('301/300');
  await page.locator('#u-submit').click();
  await expect(page.locator('#u-error')).toContainText('up to 300');
  expect(apiCalls(await vLog(request), 'POST')).toHaveLength(0);
});

test('edit: the description is saved (and cleared with an empty value), the name is still required', async ({ page, request }) => {
  await openPage(page, request);
  await row(page, 'Old export guide').locator('[data-act="edit"]').click();
  await expect(page.locator('#edit-modal')).toHaveClass(/\bopen\b/);
  await expect(page.locator('#e-title')).toHaveText('Edit video');
  await expect(page.locator('#e-desc')).toHaveValue('');
  await page.locator('#e-name').fill('');
  await page.locator('#e-submit').click();
  await expect(page.locator('#e-error')).toHaveText('Video name is required.');
  await page.locator('#e-name').fill('Old export guide');
  await page.locator('#e-desc').fill('How to export a report');
  await expect(page.locator('#e-desc-count')).toHaveText('22/300');
  await page.locator('#e-submit').click();
  await expect(page.locator('#edit-modal')).not.toHaveClass(/\bopen\b/);
  await expect(row(page, 'Old export guide').locator('.vdesc')).toHaveText('How to export a report');
  let puts = apiCalls(await vLog(request), 'PUT');
  expect(puts).toHaveLength(1);
  expect(puts[0].path).toBe(VIDEOS + '/2');
  expect(puts[0].body).toEqual({ video_name: 'Old export guide', description: 'How to export a report' });

  await row(page, 'Old export guide').locator('[data-act="edit"]').click();
  await expect(page.locator('#e-desc')).toHaveValue('How to export a report');
  await page.locator('#e-desc').fill('');
  await page.locator('#e-submit').click();
  await expect(page.locator('#edit-modal')).not.toHaveClass(/\bopen\b/);
  await expect(row(page, 'Old export guide').locator('.vdesc')).toHaveCount(0);
  puts = apiCalls(await vLog(request), 'PUT');
  expect(puts[1].body).toEqual({ video_name: 'Old export guide', description: '' });      // '' clears it
});

test('edit: a video with no length offers Detect duration, which reads the stored copy (no picture) and saves duration_seconds', async ({ page, request }) => {
  await openPage(page, request);
  await row(page, 'Old export guide').locator('[data-act="edit"]').click();
  await expect(page.locator('#e-len')).toHaveText('Length: not set');
  await expect(page.locator('#e-detect')).toBeVisible();
  await expect(page.locator('#e-cover-hint')).toContainText('needs an image to be chosen');
  await page.locator('#e-detect').click();
  await expect(page.locator('#e-len')).toHaveText('Length: 1:23');
  await expect(page.locator('#e-detect')).toBeHidden();
  await expect(row(page, 'Old export guide').locator('td.len')).toHaveText('1:23');
  const log = await vLog(request);
  expect(apiCalls(log, 'PUT')[0].body).toEqual({ duration_seconds: 83 });
  expect(await page.evaluate(() => window.__seeks || [])).toEqual([]);                      // metadata only: nothing was seeked or drawn
  // a video that already has a length does not offer it
  await page.locator('#e-x').click();
  await row(page, 'How to mark attendance').locator('[data-act="edit"]').click();
  await expect(page.locator('#e-len')).toHaveText('Length: 1:23');
  await expect(page.locator('#e-detect')).toBeHidden();
});

test('edit: Detect duration says so when the length cannot be read, and saves nothing', async ({ page, request }) => {
  await openPage(page, request);
  await page.evaluate(() => { window.__fake.duration = Infinity; });
  await row(page, 'Old export guide').locator('[data-act="edit"]').click();
  await page.locator('#e-detect').click();
  await expect(page.locator('#e-thumb-error')).toContainText('could not be read');
  await expect(page.locator('#e-len')).toHaveText('Length: not set');
  await expect(page.locator('#e-detect')).toBeEnabled();
  expect(apiCalls(await vLog(request), 'PUT')).toHaveLength(0);
});

test('edit: remove the thumbnail (null) and replace one (uploaded with kind thumbnail, then thumbnail_path)', async ({ page, request }) => {
  await openPage(page, request);
  // remove
  await row(page, 'How to mark attendance').locator('[data-act="edit"]').click();
  await expect(page.locator('#e-cover-img')).toBeVisible();
  await page.locator('#e-thumb-remove').click();
  await expect(page.locator('#e-cover-img')).toBeHidden();
  await expect(page.locator('#e-cover-hint')).toContainText('removed when you save');
  await page.locator('#e-submit').click();
  await expect(page.locator('#edit-modal')).not.toHaveClass(/\bopen\b/);
  await expect(row(page, 'How to mark attendance').locator('.vthumb img')).toHaveCount(0);
  let puts = apiCalls(await vLog(request), 'PUT');
  expect(puts[0].body).toEqual({ video_name: 'How to mark attendance', thumbnail_path: null });
  // replace (Payroll basics has none): a bad file first
  await row(page, 'Payroll basics').locator('[data-act="edit"]').click();
  await page.locator('#e-thumb-file').setInputFiles({ name: 'x.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') });
  await expect(page.locator('#e-thumb-error')).toHaveText('The image must be a JPEG, PNG or WebP file.');
  await page.locator('#e-thumb-file').setInputFiles(png('new.png'));
  await expect(page.locator('#e-thumb-error')).toHaveText('');
  await expect(page.locator('#e-cover-img')).toBeVisible();
  await page.locator('#e-submit').click();
  await expect(page.locator('#edit-modal')).not.toHaveClass(/\bopen\b/);
  await expect(row(page, 'Payroll basics').locator('.vthumb img')).toHaveCount(1);
  const log = await vLog(request);
  expect(apiCalls(log, 'POST', UPLOAD_URL)[0].body).toEqual({ filename: 'new.png', content_type: 'image/png', kind: 'thumbnail' });
  const key = s3Puts(log)[0].key;
  expect(key).toMatch(/^guide_videos\/thumbs\//);
  puts = apiCalls(log, 'PUT');
  expect(puts[1].path).toBe(VIDEOS + '/3');
  expect(puts[1].body).toEqual({ video_name: 'Payroll basics', thumbnail_path: key });
});

test('edit: if the new picture cannot be uploaded nothing is saved and the dialog stays open with the reason', async ({ page, request }) => {
  await openPage(page, request);
  await vState(request, { failThumbPut: true });
  await row(page, 'Payroll basics').locator('[data-act="edit"]').click();
  await page.locator('#e-desc').fill('Changed');
  await page.locator('#e-thumb-file').setInputFiles(png('new.png'));
  await page.locator('#e-submit').click();
  await expect(page.locator('#e-error')).toContainText('Nothing was saved');
  await expect(page.locator('#edit-modal')).toHaveClass(/\bopen\b/);
  await expect(page.locator('#e-submit')).toBeEnabled();
  expect(apiCalls(await vLog(request), 'PUT')).toHaveLength(0);
});

test('dialogs close only with their X, Cancel or Escape, never on a click outside', async ({ page, request }) => {
  await openPage(page, request);
  await page.locator('#upload-btn').click();
  await page.locator('#upload-modal').click({ position: { x: 4, y: 4 } });                 // the dimmed area
  await expect(page.locator('#upload-modal')).toHaveClass(/\bopen\b/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#upload-modal')).not.toHaveClass(/\bopen\b/);
  await row(page, 'Old export guide').locator('[data-act="edit"]').click();
  await page.locator('#edit-modal').click({ position: { x: 4, y: 4 } });
  await expect(page.locator('#edit-modal')).toHaveClass(/\bopen\b/);
  await page.locator('#e-cancel').click();
  await expect(page.locator('#edit-modal')).not.toHaveClass(/\bopen\b/);
});

test('phone width (390px): the list and both dialogs do not overflow sideways', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page, request);
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await over()).toBeLessThanOrEqual(1);
  await chooseVideo(page);
  expect(await page.evaluate(() => { const b = document.querySelector('#upload-modal .modal-box'); return b.scrollWidth - b.clientWidth; })).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await row(page, 'Old export guide').locator('[data-act="edit"]').click();
  expect(await page.evaluate(() => { const b = document.querySelector('#edit-modal .modal-box'); return b.scrollWidth - b.clientWidth; })).toBeLessThanOrEqual(1);
});
