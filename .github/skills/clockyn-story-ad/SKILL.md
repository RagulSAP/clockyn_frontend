---
name: clockyn-story-ad
description: Produce a short portrait Clockyn commercial with two illustrated shop owners, Tamil dialogue, lip animation, actual phone-sized Clockyn screens and a brand card. Use for a story ad or a variation of the Tamil textile shop pilot, not a tutorial.
---

# Clockyn story ad

Use the existing [screen recording workflow](../clockyn-screen-video/SKILL.md) for prerequisites, isolated builds, sample data, port checks, temporary spec handling, and delivery. Do not modify the app, production data, or the tutorial renderer for an ad. Work in a new folder `$W` outside the repo. Never publish or upload the result automatically.

## Story and sound

From the repo root, set `$A = '.github\skills\clockyn-story-ad\scripts'` and `$S = '.github\skills\clockyn-screen-video\scripts'`. Copy `config.example.json` from `$A` to `$W\config.json`. This is a six-line template, not a general timeline:

1. Owner describes the team, then the problem (two lines).
2. A second business owner recommends Clockyn (one line).
3. She demonstrates two features (one line per screen).
4. The first owner responds (one line), then the brand card appears.

The example is a fictional conversation, not a customer endorsement. Match the captions, spoken text, shop, badges in `badge()`, and CTA to the brief. For a different story or feature, copy the scripts outside the repo, adapt the artwork and `product()` in that copy and use the repo's app icon. Do not claim unverified prices, rankings or store availability.

Use supplied or locally generated speech. Get explicit permission **per project** before sending just the fictional lines to a speech provider. Never send app screens or code. Save each line as `$W\line0.mp3` through `line5.mp3` in scene order. For the Tamil pilot the voices were Valluvar and Pallavi, with `+3%` rate. Check rights for the intended use, especially before commercial publication.

Measure active speech. Set `starts` in seconds, leave time for replies and reserve about two seconds for the CTA. If necessary `cuts` maps a zero-based line index to one measured silent interval `[start, end]` within that MP3. Never reuse cut positions on new takes. The preparer rejects edits into speech or lines that would overlap. Mouth movement follows the measured waveform, not phoneme recognition.

## Actual phone footage

Build the current app for the isolated mock, set `VIDEO_ORG_NAME=AuroCloud`, and set `VIDEO_WORK_DIR` to a new `$W\hd` for the **recording only**. Start from the screen skill's recorder template with `loginAs(page, 'admin')`. Save the spec in `$W` first. Use `page.screenshot({path: ... , scale:'device'})` at settled states for 1170x2532 PNGs because the live CDP scroll can have a lower resolution.

- Open `/admin/overview`, assert `Staff Overview`, the sample organisation and a positive `tile-working-value`. Save `overview.png`. `mark('attendance')`, wait a second, `mark('filter')`, `tap('tile-working')`. Assert `staff-count` matches the tile and a `staff-row-` is in the viewport. Hold, `mark('attendanceEnd')`, save `working.png`.
- Open `/admin/crm`, assert `crm-stats-grid` and `View / Assign Leads`. Save `leads.png`, `mark('crm')`, hold 0.8 s, `mark('reveal')`, `scrollTo('crm-lead-row-lead-004')`. Check the row shows Kiran Textiles and Aarav Sharma and is fully visible. After scrolling settles, `mark('crmEnd')` and save `assignment.png`. Confirm the highlight in `product()` matches the measured row bounds. The pilot used `(16,374,358,92)` in the 390x844 viewport.
- Confirm the spec passed, remove only the temporary repo copy, and keep `hd\live\live.json` and its recorded frames alongside the four PNGs until verification.

## Render and verify

Use a Python environment with `numpy` and `imageio-ffmpeg` as `$py`. Run each command only after its prerequisite succeeds. Use the story preparer instead of the tutorial's `render.ps1`, which replaces `video.html`.

```powershell
& $py "$A\prepare.py" $W
& $py "$S\music.py" $W
node "$S\capture.mjs" $W '1.4,4.1,7.6,10.1,13.8,16.8,19.4'
# After preview and layout checks:
node "$S\capture.mjs" $W
$out = Join-Path $W ((Get-Content -Raw -Encoding UTF8 "$W\config.json" | ConvertFrom-Json).slug + '.mp4')
& $py "$S\mux.py" $W $out
& $py "$S\check.py" $out "$W\check"
```

Adjust preview times for revised dialogue. Verify both speakers, gestures, all captions (two lines with safe margins), filtered staff list, live scrolling, highlighted assignment, and end card. For the pilot expect exactly 600 frames, 20 s, 1080x1920, H.264 and full-length AAC. Check loudness and timing and state whether anyone actually listened. Deliver the MP4 and reusable inputs outside the repo without overwriting previous work.
