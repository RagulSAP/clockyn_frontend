---
name: clockyn-console-video
description: Create a landscape (1920x1080) screen-recording tutorial video with voice-over and captions from the REAL Clockyn Console (ClockynConsole, the internal web admin tool for Clockyn operators) inside a desktop browser window, with a mouse pointer and click ripple. For INTERNAL operator training only: never for the app's Video Hub. Use when asked to make a console how-to video, one of the C01 to C40 videos in video-list-clockyn-console.txt, or a recorded walkthrough of a console page. For the mobile app use clockyn-screen-video instead.
---

# Clockyn Console screen-recording video

Delivers `<ID>_<slug>.mp4` (for example, `C05_console-daily-routine.mp4`): 1920x1080 landscape, 30 fps, H.264 + AAC, 3 to 5 minutes for a real console video (see "Coverage first"), with

1. an opening question card (animated title, optional badge such as "Dashboard tour"),
2. the **real console** inside a clean desktop browser window (neutral title "Clockyn Console", no URL bar), driven step by step, with a mouse pointer that travels smoothly between targets, a click ripple at every click, and the typing visible in the page,
3. a caption strip under the window (it never covers the console) and a male voice-over for each scene at normal pace, soft background music that dips under the voice and a progress bar. No step numbers anywhere: not spoken, not in the captions, not in the `pill`.

The screens are real: ClockynConsole served by the console test server (`e2e/console/server.js`) with the operator **mock API**. Nothing is drawn or mocked up per video. A video is two files you write (`config.json` and a recording spec) plus one render command. The `config.json` format is the same as in the app skill `clockyn-screen-video`.

**These are INTERNAL training videos for Clockyn operators. Do NOT upload them to the Video Hub.** Every Active video in the Video Hub is shown to customers inside the app. Keep the MP4 files in a shared internal folder (for example the team drive) and link them from the Knowledge Base later if wanted. Work folder: `C:\POC\clockyn_videos\console\<slug>\` (outside the repo). Never commit videos or work files.

## When NOT to use

- The mobile app or its web build: use `clockyn-screen-video`.
- Anything that needs the real backend, a real e-mail code, a payment gateway, a push notification or a browser permission pop-up: record everything up to that point and narrate the rest. The mock sign-in code is `123456` (a test code, not a secret).
- Real customer data. The console shows real names, e-mail addresses, phone numbers, punch photos and payments. Record only against the mock plus fake data you supply (see "Demo data" and "Privacy").
- A video whose COVERS list does not fit into 5 minutes. Say so and propose a split along natural tasks. Never rush, and never drop items to hit a duration.

## Prerequisites (check, do not assume)

| Need | Check |
|---|---|
| Windows (voice uses built-in SAPI voices), Node 20+, Python 3.10+ on PATH | `node -v`, `python --version` |
| Repo deps installed | `node_modules` exists in the repo root (includes `@playwright/test`, `playwright-core` and the Outfit font package); do not run `npm install` just for this |
| Playwright Chromium installed | `npx playwright install chromium` if the run complains |
| English voice | PowerShell: `Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() \| % { $_.VoiceInfo.Name }` |
| Internet once per work folder | the first render creates `$W\venv` and pip-installs `imageio-ffmpeg` (bundles ffmpeg) and `numpy` |
| Two free ports for the test server | defaults 8890 (web) and 8891 (mock API); set `CONSOLE_WEB_PORT` and `CONSOLE_API_PORT` to use others (Playwright starts and stops the server itself, and reuses one that is already running) |

The repo root is found automatically (`.github/skills/clockyn-console-video/scripts/` is four levels below it). If you copy the scripts elsewhere, set `VIDEO_REPO_ROOT` to the `clockyn_frontend` folder.

Scripts are started with `-ExecutionPolicy Bypass` because the machine policy may block `.ps1` files ("running scripts is disabled on this system").

## Workflow

Use the work folder `C:\POC\clockyn_videos\console\<slug>\` (call it `$W`).

For this Windows setup, publish only the verified final MP4 to `C:\POC\clockyn_videos\console\recorded-videos\`. Keep config files, recording specs, previews, logs, intermediate clips, and other work files outside that delivery folder. Never overwrite an existing final video without confirmation.

**On resume, check before starting a new run.** Look for the ID and slug in the delivery folder, `$W`, `%TEMP%\ClockynVideos` and `e2e\.artifacts-<ID>-*`. A cancelled agent can leave a completed MP4. Check for an active render first. Match the candidate to its own recording, storyboard, UI revision, narration and timings. If it matches, finish verification and delivery instead of repeating capture or encoding. Do not mix files from different attempts.

### 1. Understand the flow from the real page, before writing anything

Open the real screens and read their labels. The narration and captions must name exactly what is on screen: button text, section names, column names, what happens after a click.

- Read the entry in `video-list-clockyn-console.txt` (FLOW, COVERS, WATCH OUT, CAN RECORD), then the page `ClockynConsole/pages/<page>.html` (ids, labels, the `fetch(API_BASE + ...)` calls) and the matching Knowledge Base article in `ClockynConsole/kb/`. Use the exact labels on the screen. If the real page differs from the list, follow the real page and tell the user.
- Find selectors: the console has few `data-testid`. Use ids (`#search-input`), text (`text=Refresh`), roles (`page.getByRole('button', { name: 'Save' })`) or CSS. List ids with `grep -n 'id="' ClockynConsole/pages/<page>.html`. The sidebar is built by `ClockynConsole/js/layout.js`.
- Check which data the mock serves for that page (table below). Pages without mock data need demo data (step 3).
- Never show a broken feature as working: WATCH OUT lines in the list say what not to do.

| Served by the mock as it is | Needs `demoRoutes` (fake answers from your spec) |
|---|---|
| sign-in; Referrals (C2C and B2C); Broadcasts; plan lists and editing (`/plans/*`, `plan-breakdown`); Live Chat threads and the sidebar badge counts once the shell or org-chat mock is switched on (`mockState('/gen-dashboard/__shell/state', { threads: true })`) | Payments, Coupons, Users, Suggestions, Video Hub, Video views, FAQ Hub, Clickstream, organisation analytics, account-deletion requests, the Dashboard block `active-orgs`, and everything else the mock answers with `{}` or `[]` |
| Dashboard stats, monthly revenue, recent organisations and the Organizations list: only after `mockState('/gen-dashboard/__expiry/state', { on: true, today: istToday() })` | |

The control endpoints of each mock are described at the top of its file in `e2e/console/` (`operator-mock.js`, `expiry-mock.js`, `shell-mock.js`, `plans-mock.js`, `referral-mock.js`, `broadcasts-mock.js`, `orgchat-mock.js`). Do not edit them for a video.

### 2. Write `$W\config.json`

Copy `scripts/config.example.json` (a complete working example: a short "Dashboard numbers" video that matches `record-flow.template.spec.js.txt`) and edit it.

```jsonc
{
  "slug": "dashboard-numbers",                      // exact SLUG from the list, without the video ID or extension
  "question": "What do the Dashboard numbers, Active Today and the charts show?",   // big animated title (use the TITLE of the list entry)
  "introIcon": "dashboard",                         // dashboard building log-in shield chart trending-up credit-card tag gift megaphone message video help sliders book bell search pointer user-plus users clock calendar wallet map-pin receipt check play
  "badge": "Dashboard tour",                        // green chip on the opening card; "" hides it
  "watermark": "AuroCloud Technologies",            // small text on every frame (bottom of the card, right end of the window bar); "" hides it
  "windowTitle": "Clockyn Console",                 // title in the window bar (neutral: never a real site address)
  "voice": "Microsoft David Desktop",               // any installed SAPI voice (David = male US; Zira = female US)
  "rate": 0,                                        // -10 slow .. 10 fast; 0 = normal speaking pace
  "music": "generated",                             // "generated" = soft ambient bed made by music.py; a path to your own royalty-free MP3/WAV; "none"
  "musicLufs": -28,                                 // music loudness when nobody speaks (voice is -16); it also dips ~6 dB under the voice
  "scenes": [ ... ],                                // scene 1 = the opening card, scenes 2..N = what happens in the console
  "endMark": "s11_end"                              // recording mark at the very end
  // optional: "cardCaption": true  shows the caption strip on the opening card too (default: hidden, the title is the caption)
}
```

Each scene: `pill` (**always `""`**: never show "Step 1", "Step 2"...), `caption` (HTML, wrap the key words in `<em>` to colour them), `narration` (plain text, what the voice says; the same words as the caption), and for scenes 2..N `startMark` (the recording mark when that screen starts) and `anchors`: `[{ "mark": "s3_a", "at": 3.4 }]` meaning "the click or hover named s3_a must land 3.4 s after this scene starts" (put it on the words that describe it). To choose `at`: estimate by character position (position in the sentence / sentence length x scene length), render once with `-Preview` and check a still taken at that second shows the pointer on the target. `"at": "realtime"` means "as long after the scene start as it really took in the recording" (use for typing). The pointer needs about 0.5 s to travel to its first target, so do not set the first `at` of a scene below 0.5 (the render warns when a segment is re-timed by more than 2.5x).

Writing rules for the script:
- Scene 1 is the question card, then one scene per action or screen.
- **Coverage first (3 to 5 minutes).** After watching, the operator can do the task and has seen every option the entry lists. Cover everything in the entry's COVERS list (every item must be shown or said). Count the words before recording: 400 to 650 spoken words is 3 to 5 minutes at normal pace (the voice speaks about 150 words a minute; with the pauses between scenes plan on about 130). If it will not fit in 5 minutes, say so and propose a split (the list already splits big pages, for example Broadcasts = C25 to C29) instead of rushing or dropping items.
- **No step numbers.** Do not say "Step one", do not write them in captions, keep `pill` empty. Each scene starts with its action; the order and the progress bar show the sequence.
- 8 to 16 words per scene (split longer ones). Plain words, one action per sentence. Keep a caption to one line (about 85 characters) when you can; two lines are allowed and the strip shrinks the text to fit.
- Say the exact on-screen names. Do not promise anything the screen does not show. No jargon without a one-line explanation, no ids, no "simply"/"just". End with the outcome the operator cares about.
- **Do not state values that may change unless they are shown on screen.** No prices, discount percentages, limits or support hours from memory: say "the percent shown on the screen" or read the number that is visible.
- Company and organisation names are fake sample names (generic: "Sunrise Textiles", "Greenleaf Foods"); the company name of this team is "AuroCloud Technologies" (watermark only).

### 3. Write the recording spec

Copy `scripts/record-flow.template.spec.js.txt` to `e2e/console/zz-record-<slug>.spec.js` in the repo (it is temporary) and edit the SETTINGS block and everything between the `FLOW` banners (and the demo-data block above it). Keep the recorder and helpers as they are. Build the flow from the helpers only; never call `locator.click()` or `page.mouse` directly in the flow, or the pointer will not show it.

SETTINGS (top of the file): `START_PAGE` (first screen), `SIGN_IN = 'before'` (most videos: sign in before the recording starts) or `'on-camera'` (video C01: the sign-in itself is recorded and takes the marks `signin_email`, `signin_sent`, `signin_code`, `signin_done`), `STAFF = true` for a Staff operator (role 2).

| Helper | Use |
|---|---|
| `click(target, opts)` | every click: pointer travels, rests, ripples, clicks. `target` = `'#id'`, CSS, `'text=Label'` or a Playwright locator such as `page.getByRole('button', { name: 'Save' })` |
| `type(target, text, opts)` | click a field, clear it, type visibly (55 ms per key). `{ clear: false }` keeps the old text |
| `pick(target, option, opts)` | choose from a **native `<select>`** (a look-alike list is drawn because the browser's own list is not in a screencast, the pointer clicks the option, then the real select changes and its handlers run) or from a **custom dropdown/menu** (clicks the trigger, then the option: role option, menuitem or exact text; `{ option: locator }` to name it yourself) |
| `hover(target, opts)` | pointer rests on an element, no click (tooltips, hover states, "look at this"). The real mouse moves, so hover effects appear |
| `smoothTo(target, 'center' \| 'start')` | smooth scroll until the element is in place, returns when it stopped. Prefer `'center'`: `'start'` can hide the element under the sticky top bar |
| `scrollBy(dy)` | smooth scroll the main area by `dy` pixels (negative = up), returns when it stopped |
| `highlight(target)` / `unhighlight()` | optional green ring around an element, drawn inside the page so it follows the element and cannot drift. Remove it before navigating. `VIDEO_HIGHLIGHT=0` turns all rings off without editing the spec |
| `mark(name)` | name a moment that `config.json` refers to (startMark, anchors, endMark) |
| `hold(seconds)` | stay still |
| options of click/hover/type/pick | `{ mark: 'name' }` takes the mark exactly when the pointer arrives (hover) or clicks (click/pick); `{ position: { x, y } }` aims inside the element in page pixels (use it so the pointer does not cover the number or label); `{ dwell: ms }` rests before the click (default 260) |
| `signIn(h, email, { onCamera, remember })` | the real sign-in: e-mail, Send OTP, six code boxes, Verify OTP. Used by the template for you |
| `page`, `expect` | for waits and checks in the flow: `await page.waitForURL(/organizations\.html/)`, `await expect(page.getByText('Saved')).toBeVisible()` |

Recording facts: a 1280x720 browser window at device scale 1.5 (browser flags `--force-device-scale-factor=1.5 --window-size=1280,720`), so the CDP screencast frames are 1920x1080 real pixels and text is sharp. The spec stops with an error if the frames are not 1920x1080. It launches its own Chromium through `playwright-core` for this; do not replace that with the `browser` fixture of the test runner (it adds a device scale that conflicts). The Outfit font (the console loads it from Google Fonts) is served from `node_modules`, and every other outside request is answered empty, so recordings look the same online and offline. Export videos (C10 and similar) need the real export libraries: run with `VIDEO_ALLOW_NET=1`.

#### Demo data (pages the mock has no data for) and the Staff operator

`demoRoutes(page, routes)` gives the console your own fake API answers without touching the repo's mocks. Call it before the page loads (the template does it right after `setupPage`).

```js
await demoRoutes(page, {
  '/company/deletion-requests': [{ id: 1, org_name: 'Sunrise Textiles' }, { id: 2, org_name: 'Greenleaf Foods' }],  // exact path, any method: JSON = 200
  'POST /company/delete-account': { status: 200, body: { success: true } },                  // choose method and status
  '/gen-dashboard/recent-payments*': ({ query }) => ({ data: [ /* rows */ ] }),              // trailing * = prefix; a function gets { method, url, query, body }
  're:^/plans/coupons/\\d+$': { status: 200, body: {} },                                     // "re:" = regular expression on the path
  '/gen-dashboard/monthly-revenue': () => (failIt ? { status: 500, body: { detail: 'x' } } : ROWS),   // flip a variable inside the flow to show an error state
});
```

A function may return `undefined` to let the request go on to the real mock; calls you did not list also go to the mock. The newest `demoRoutes` call wins when two keys match. CORS headers are added for you.

How to find the real endpoint and the shape a page needs:
1. In the page's own script (`ClockynConsole/pages/<page>.html`) search `fetch(API_BASE` : it shows the path, the method and what the code reads from the answer (for example `d.total_orgs`, `json.data`, `r.role_id`).
2. `ClockynConsole/kb/maintainers/api-map.md` lists every route per page with the tables behind it.
3. Test the shape by recording a few seconds and looking at a still. A page that shows "Couldn't load ..." or an empty state got the wrong shape or no data. Fill every field the page renders, with realistic fake values (invented names, e-mails like `asha@example.test`, phone numbers like `9000000001`, no real person or company; for photos use a plain generated image, never a real face).

**Staff operator (role 2)** for the videos about what is hidden from Staff (C03, C21 to C23, C33, C35): set `STAFF = true` in the SETTINGS block. The console decides the role in two places: `localStorage.clockyn_admin_role` (set from the `role_id` of the sign-in answer; pages such as Referrals, FAQ Hub, Video Hub and Settings hide super-admin buttons with it) and `GET /gen-dashboard/me` (`role: 'Admin' | 'Staff'`; the name and role in the top bar, the Settings users panel). The template's `staffOperator(page)` turns both into Staff (name "Demo Staff") whatever e-mail signs in, and the mock already maps `staff@clockyn.test` to role 2 for the server-side checks. To show a super admin and a Staff operator in one video, record two spec runs (two work folders or two clips) and say so in the narration; one recording is one role.

Other helpers: `mockState(path, body)` posts a control message to the mock; `resetMock()` puts every part of the mock back to its start (the template calls it first); `istToday()` is today's date in India (the console counts days in India time).

Pacing rules (the voice-over runs about 12 words per 5 s; the recording is re-timed to it, so keep each segment's real speed within 0.5x to 2x):
- Start with the first screen already settled (the template waits 1.8 s before recording).
- One `mark()` per scene start; a click or hover the narration mentions gets its own `{ mark }` and an anchor.
- Pace each flow block to its sentence: `hold()` so the block lasts about as long as the scene. Leave 1 to 2 s of calm before a click so the pointer can travel, and 3 to 5 s after the final result so the outcome stays on screen.
- Wait for the real result (`expect(...).toBeVisible()`) after a click that loads data, then `hold`.
- Never type real people's data. Use the fake data from the mock or your `demoRoutes`.

### 4. Record

```powershell
cd C:\POC\clockyn_frontend
$env:VIDEO_WORK_DIR = "C:\POC\clockyn_videos\console\<slug>"
# optional, to keep clear of other runs:  $env:CONSOLE_WEB_PORT = "19071"; $env:CONSOLE_API_PORT = "19072"
npx playwright test -c e2e/console/playwright.config.js e2e/console/zz-record-<slug>.spec.js
```

It must end with `RECORDED <n> frames (first frame 1920x1080); <n> clicks; <n> hovers; marks {...}` and `1 passed`. Every mark named in `config.json` must be in that list. A red `NativeCommandError ... NO_COLOR` line from PowerShell is only a Node warning. Recording takes about as long as the video plus start-up. If it fails on a selector or timing, fix the spec and run again; do not weaken the flow into something the screen does not do. Work files are about 3 MB per recorded second.

### 5. Preview, then render

Before a full render, check coverage (including warnings), caption/narration agreement, layout and anchor speeds. For timing-only corrections, adjust `at` and rerun `build_src.py` against the existing capture and timing first. Change the recorded holds and recapture only if the existing flow cannot be paced correctly. When comparing previews with decoded frames, use the same frame timestamp on both sides: a seek between frames can sample the opposite side of a click or modal transition.

```powershell
$S = "C:\POC\clockyn_frontend\.github\skills\clockyn-console-video\scripts"
powershell -ExecutionPolicy Bypass -File $S\render.ps1 -Work $W -Preview "1.5,7,12,20"   # seconds into the video: fast stills, no video yet
```

Look at every `$W\preview-*.png` (open the images). Check: nothing overlaps or is cut off, the caption fits and never hides what the words are about, the pointer is on the thing being described, the right screen is showing when the words describe it, no real name or photo appears, no step number. The render prints the scene lengths (make the flow blocks about that long) and the **playback speed per segment**; a warning means the recording pace and the narration disagree: change `at`, the `hold()` pauses or the sentence length. Include preview seconds taken just after each anchor.

When the previews are right:

```powershell
powershell -ExecutionPolicy Bypass -File $S\render.ps1 -Work $W          # about 2.7 s per video second (a 4-minute video takes about 11 minutes): run it in the background
```

Working render: `$W\<slug>.mp4`. Add the video ID only when publishing the verified copy. Reuse `-SkipTts` when only visuals changed (not when the narration changed).

### 6. Verify the finished file (do not skip, do not claim success from the render log)

```powershell
& "$W\venv\Scripts\python.exe" $S\check.py "$W\<slug>.mp4" "$W\check"
```

- It prints PASS/FAIL for: 1920x1080, 30 fps, H.264, yuv420p, AAC, audio mean level between -30 and -10 dB (a silent file reads about -91 dB), audio runs to the last frame, size under 500 MB; then it writes stills. **Open the stills** and compare them with the storyboard (opening card, each scene's screen, the final result). Look for leftover real names, numbers or photos.
- Size is a few MB per minute. The length must match the plan (3 to 5 minutes for a real console video).
- You cannot hear the audio. Say that you checked loudness and timing but did not listen.

### 7. Clean up and hand over

- Copy the verified `$W\<slug>.mp4` directly to `C:\POC\clockyn_videos\console\recorded-videos\<ID>_<slug>.mp4`. Use the exact ID from the list (including the leading zero), one underscore, then the unchanged SLUG. For example, C05 + `console-daily-routine` becomes `C05_console-daily-routine.mp4`. Do not leave an unprefixed copy in the delivery folder.
- Verify the delivered copy matches the source by SHA-256 before cleanup. Give the user the prefixed file path.
- Delete `e2e/console/zz-record-<slug>.spec.js`. `git status` must show no leftover spec, no work files, no video in the repo.
- Keep the spec as `$W\record-flow.spec.js.txt` next to the video so it can be re-recorded after a UI change.
- When the MP4 is approved you may delete `$W\live\` and `$W\frames\` (hundreds of MB); keep `config.json`, the spec and the MP4.
- Tell the user: the file path, length and size, what the screens show, which data was fake, and the caveats below. Update the STATUS line of the entry in `video-list-clockyn-console.txt` to DONE once the video is handed over. Do not upload to the Video Hub.

## Privacy and sample data rules

- Only fake data. The console shows real customers in production: never point the recording at a real backend, never use real names, e-mail addresses, phone numbers, punch photos, GST numbers or payments. The mock and your `demoRoutes` data are the only sources.
- Organisation and person names are invented and generic. Phone numbers and e-mails use obviously fake values (`9000000001`, `name@example.test`).
- Look at every still of the finished video for leftover real names, numbers or photos (also in tooltips, the sidebar footer and the top bar: the mock operator is "Test Operator, admin@clockyn.test"; override `/gen-dashboard/me` with `demoRoutes` for a nicer name).
- The date shown on the Dashboard is today's date (a video recorded now shows now). Say "today", not a calendar date.
- The mock sign-in code `123456` is a test code; no real operator e-mail is ever typed.

## Caveats to always state

- Voice is a Windows built-in SAPI voice (Microsoft David, male US): clear, but a little robotic and US-accented. This PC has no Indian English voice (add one in Windows: Settings > Time & language > Speech > Add voices). A cloud neural voice sounds far more natural but sends the narration text to an online service: ask first. Either way only the `scene<N>.wav` files change (render with `-SkipTts` after replacing them).
- It is the console's static pages in a 1280x720 window with sample data, not a production session. Tooltips and hover states are real; the browser's own pop-ups (native select lists, permission prompts, file dialogs) are not part of a recording (the look-alike list of `pick()` replaces the select list).
- The music is a generated soft ambient loop (no sampled audio, so no licence issue). Its level is checked with numbers (about 20 dB under the voice while speaking), not by ear.
- Videos are for internal training only (see the top of this file).

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Mark 'x' is in config.json but the recording never took it` | add `mark('x')` (or `{ mark: 'x' }`) in the spec or fix the name in `config.json` |
| `Anchors must move forward in both clocks` | a later `at` is smaller than an earlier one, or marks are taken in a different order than the scenes |
| `WARNING: a segment plays faster than 2.5x or slower than 0.4x` | the recording of that part is long or short for its sentence: change `hold()` pauses, the `at` value (first anchor of a scene at 0.5 s or later) or the sentence |
| `Recording is not 1280x720 at 1.5x ...` | another setting overrides the browser flags; use the template's own Chromium launch, do not use the `browser` fixture |
| `"deviceScaleFactor" option is not supported with null "viewport"` | the template passes `deviceScaleFactor: undefined` on purpose; keep that line |
| Frames look soft | the screencast was not 1920x1080 (the spec errors in that case); do not set a viewport or `deviceScaleFactor` in `test.use` |
| Page shows "Couldn't load ..." or an empty state | the mock has no data for it: add `demoRoutes` with the shape the page reads (step 3) |
| Dashboard shows `-` everywhere | switch the expiry mock on: `mockState('/gen-dashboard/__expiry/state', { on: true, today: istToday() })` |
| Pointer is off the target | act only through `click/type/pick/hover`; call `smoothTo` before and wait until the scroll stopped; aim with `position` |
| A native dropdown shows nothing in the video | use `pick()` (the browser's own list is not recorded) |
| Highlight ring in the wrong place | call `unhighlight()` before navigating; the ring follows its element while the page stays |
| `running scripts is disabled on this system` | start scripts with `powershell -ExecutionPolicy Bypass -File ...` |
| `Voice 'x' is not installed` | pick a name from the voice list (prerequisites) |
| `python -m venv failed` / `pip install` failed / `ffmpeg` missing | install Python 3 and put it on PATH, and allow internet once; or put ffmpeg on PATH (mux.py falls back to it) |
| Playwright port in use / flaky servers | set `CONSOLE_WEB_PORT` / `CONSOLE_API_PORT` to free ports, or stop the other `npm run e2e:console` run; never run two recordings at the same time on the same ports |
| Export or other external libraries do not load | run the spec with `$env:VIDEO_ALLOW_NET = "1"` |
| Video shows an old page | the console is served from `ClockynConsole/` as it is on disk: nothing to rebuild; re-record after a page change |

## Which video to make

`video-list-clockyn-console.txt` (repo root) is the agreed list of 44 console videos C01 to C44 (title, slug, who, role, storyboard, COVERS, WATCH OUT, what can be recorded, status). When the user says "make C09", read that entry, then follow the workflow above. One video per request. Use the TITLE as the question and `<ID>_<slug>.mp4` as the final file name. Update the STATUS line to DONE when a video is handed over.

## Files in this skill

`scripts/config.example.json` (worked example), `record-flow.template.spec.js.txt` (recording spec with the helpers, `demoRoutes`, Staff switch and sign-in), `render.ps1` (one command: voice, timing, anchors, music, frames, MP4), `music.py` (music bed), `tts.ps1`, `timing.py`, `build_src.py`, `video.html` (opening card, browser window, pointer, captions; 1920x1080), `capture.mjs` (frame renderer), `mux.py` (ffmpeg), `check.py` (verification: PASS/FAIL facts, loudness, stills).
