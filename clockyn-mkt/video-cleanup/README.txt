Clockyn Video Studio (Windows)

Double-click Start.cmd in File Explorer. The first run needs Python 3.10+
with Tk and internet access to install the dependencies in a local .venv.
The first repair that needs AI to fill gaps downloads the LaMa model (208 MB) from
https://huggingface.co/Carve/LaMa-ONNX (Apache 2.0), verifies its checksum
and caches it under .models. After setup and caching, cleanup runs offline.
No API key is needed and no video or frames are uploaded. In VS Code,
select this folder's .venv\Scripts\python.exe to run cleanup.py directly.

Open an MP4 to clean it up, add a logo, or replace a phone display. Choose
Merge to join files, or use Screens to finish a 60- or 120-second Clockyn ad.
Switching tools keeps cleanup/logo edits, the merge list, timed screens and
phone replacement separate. Opening another clip resets the phone screen track.

Projects and playback
---------------------
Project > Save project creates a .clockyn file for the entire Studio session.
Project > Open project restores the linked source, cleanup boxes, logo, merge
order and transition, Screens ad, Phone rows, scans, corner tracks, effects
and playhead. Saving a project does not render a video or copy media. Keep
the original files at their current locations. If a file is missing or its
size or modification time changed, restore the original before reopening.

Click Play beside the timeline to open an edited preview from the playhead.
Pause to inspect a frame; dragging the player slider pauses and seeks. Press
Play to resume or replay. Close the player to return to editing. It uses the
first source audio track through Windows audio, plus any background music.
The playhead starts at the first video frame. Preview and Merge skip audio
before that frame and preserve silence if the sound starts later.
Phone edits are drawn during playback. Detect assigned screens first. Other
edits, including the full Merge sequence, are prepared in a temporary folder
before playing. Merge starts at the selected clip's playhead. Longer videos
and AI cleanup may take time and disk space. Close the player to discard
the temporary preview. Playback never overwrites the source or an export.

Background music
----------------
Open a video or project, then click Add music beside Play. Choose a local
MP3, WAV, M4A or FLAC file you have permission to use. Adjust the music
volume above the timeline (15% by default). Click Play to check it against
the dialogue. Close playback to adjust again, Change music or Remove it.

One track applies across all tools until removed, including when switching
videos. It starts at the first frame, loops or trims to fit the full video,
and fades in and out. Merge plays the track continuously across joins.
Save project remembers the linked music file and its volume.

Export from the active tool as usual. To add only music, use Clean up with
no boxes or logo, then Export MP4. This copies the video without re-encoding.
With music selected, Studio mixes the first audio track and music into
stereo AAC instead of copying original audio. Silent videos get music alone.
Without music the normal audio rules below apply.

Merge
-----
Click Add MP4s and select two or more videos. You can add more later.
Select a clip to preview it and scrub its timeline. Use Move up and Move
down to set the order, then Merge MP4 to save a new file. Remove and
Clear all change the list only; they never delete files.

Merge works with MP4s of any duration, portrait or landscape. Choose a
Transition for all joins: Straight cut (default), Soft dissolve, Fade
through black or Wipe left. Select a clip and click Preview join to see a
short, silent preview with the next clip. Selecting the last clip previews
the final join. Change the effect and preview again before exporting.

Transitions take about 0.4 seconds around each cut, without shortening
the video or overlapping dialogue. Short clips use a shorter transition;
joins with too few frames for an effect stay straight cuts.

Clips play end to end, top to bottom. The first clip sets the output
size and frame rate. Other shapes are padded with black, not cropped.
The first audio track of each clip is converted to stereo AAC. Missing
or short tracks get silence; an entirely silent list stays video-only.
Merge uses the files as saved. To include edits, export those clips first
and add the exported files, or open the merged MP4 to edit it as a whole.

Screens
-------
Click the round i button for instructions. Finish any cleanup, branding
and merging first. In Screens, choose Open MP4 and select the complete
9:16 portrait ad with audio. Its length selects the timeline:

  60 seconds: clockyn-flow-60s-4x15s.txt (four 15-second clips).
  18 real app screenshots on 13 cards, plus a download card.
  Preview Video Hub + FAQ at 00:09, agent reply at 00:38, download at 00:54.

The 60-second screen layer uses transparent, framed app-screen cards so
the source video remains visible around them; the full-screen brand card is
intentional at 00:54–01:00. Cards use the original full-resolution captures
in flow-120s\screens and do not redraw app UI. To rebuild the cards, preview
and Studio layer, run from this directory:

  .venv\Scripts\python.exe ..\flow-60s-4x15s\generate_screens.py

  120 seconds: the original two-minute Clockyn ad.
  25 app screens plus a download card.
  Preview Support at 00:18, agent reply at 01:14, download at 01:54.

These are fixed cues, not speech detection. Scrub to check the dialogue
matches the screens, especially if your video came from a different script.
Click Add screens once and choose a new filename. The export is a 1080 x
1920 MP4 with the original first audio track. Keep Clockyn-screens-60s.mov
and Clockyn-screens-120s.mov in assets. Do not add those files to Merge.

Phone
-----
Open the MP4 and select Phone > Auto. Choose one of two ways to add media:

* Scan shots searches the whole video for sustained phone and laptop shots.
  Select a shot to preview its midpoint and use Assign image / MP4. Done
  returns to the editable list. Review shots reopens the scan at the first
  unassigned shot. Matching rows are marked in green. Brief or obstructed
  displays may be missed or split. Correct the rows as needed. The scan
  finds display boundaries, not spoken words or which feature should appear.
* Add image / MP4 lets you add one or more files directly. Use clean still
  PNG, JPEG or WebP screenshots or MP4 recordings, not decorated cards.

Set the range to search for each screenshot using start (left) and stop
(right) in seconds. The stop is exclusive: 9 to 12 and 12 to 15 meet exactly,
and 15 is valid on a 15s clip. Times must not overlap. You can change
suggested times before detection.

For 01-09-12-video-hub.png, Studio suggests 9 to 12. For 02-05-08-working-staff.png
it suggests 5 to 8 in clip 02, or 20 to 23 in a merged 60s ad. Select only the
matching images for a single clip, or all 13 for the complete ad.

For absolute times on any video, use SSS-EEE-description with at least
three digits per time. Decimal seconds are supported. For example,
006.583333-009.041666-punch-confirmed.png covers frames 158 through 216
at 24 fps (counting from zero). Invalid or out-of-bounds times stay blank.

For sample-video-silk.mp4, use Add image / MP4 with all four PNGs from
the flow-30s-silk folder next to video-cleanup. Or add only the first two
PNGs and 020-030-clockyn-phone.mp4. The recording replaces BOTH final
stills, showing attendance, leave and payroll before the download card
at 27 to 30 seconds. Do not add the overlapping stills and MP4 together.

Click Detect screens & preview. Auto looks for one display with a dark bezel.
For small phones, a flat grey screen with contrasting tracking marks near
all four corners helps Auto follow fast lifts and distinguish the glass
from camera cutouts and reflections. Check the fit during motion blur and
dissolves: Studio replaces only one display at a time.
For plain grey screens it can recover a corner hidden by a hand if enough of
all four edges remain visible. It locates the inner glass to subpixel
precision and filters out movement from fingers crossing the bezel.
For a stationary or panning phone, the corners move together to avoid
wobble. Tilts and zooms can still change the shape and size of the screen.
Stabilization restarts after a cut, a gap or a change of screenshot. Preview
and export use the same stabilized corners. For previously saved tracks,
run Detect screens & preview again to apply the updated stabilization.
Use portrait captures for upright phones and landscape captures for laptops.

Studio trims each screenshot to the frames where it found the display.
If the display disappears and returns, Studio splits the screenshot into
separate editable rows. For example, a 9 to 12 row with detections only
from 9.25 to 10 and 10.5 to 11.75 becomes those two rows. The other frames
keep the original footage. Preview, export and Save project use the new
times immediately. Studio never extends a row into another shot.

If Studio cannot locate a display anywhere in a screenshot's range, it
keeps the row for review. MP4 rows also keep their times so playback stays
in sync. Only gaps in these rows trigger a warning. The preview jumps to
the first gap. Use Previous gap and Next gap above the timeline to inspect
the others. Click the gap time to return to its start after scrubbing.

Check the fit, especially at cuts between two visible displays. Studio
cannot tell which screenshot belongs on which display. If you change the
times or add/remove media, detect again. Export screen replacement renders
all detected ranges in one new MP4 with the source audio.

An MP4 inside the display starts at the beginning of its assigned range and
plays at its own speed. Longer recordings stop at the end of the range.
Shorter ones hold their last frame. Gaps do not pause the recording. Audio
from the replacement is not mixed into the original video.

Manual is a separate fallback for a single continuous shot. Choose the screen
image or recording, seek to the first clear frame, click Mark screen corners
and select the inner glass clockwise from top-left. Enter the first time to
exclude (blank = video end), then Track screen movement. Do not manually
track across a cut.
Only the selected mode is exported. To patch a gap manually, open the Auto
export as the new source.

Both modes keep proportions with dark padding where needed. Two optional
local effects are off by default. Protect fingers keeps skin-coloured regions
crossing the edge of the glass in front of the replacement. On plain grey
screens it can also preserve a light sleeve or glove crossing the edge.
This is a colour and shape estimate, not a hand model. Lighting, similar
background colours or a finger entirely inside the display can fool it.
Cinematic light uses broad brightness changes on the original glass to
shade the replacement.
Toggle either effect and preview before export; no retracking is required.
Opening a new MP4 clears the Phone setup. Save the project first.

Logo
----
Choose image (PNG, JPEG or WebP), or pick the built-in Clockyn icon.
Transparent PNGs work best. Click anywhere in the video to place the
logo or drag it. Size preserves the aspect ratio; 100% is the largest
fit inside the video. Opacity combines with the image's transparency.
Center resets the position. Remove logo leaves cleanup boxes unchanged.

One logo is shown for the entire video. For a logo-only export, position
it directly without drawing cleanup boxes. No AI download is required.
For both effects, draw a cleanup box first, then use Fit over last box
in Logo. This centers and sizes the logo to cover the box where possible.
Transparent parts still show the video underneath. Cleanup runs first,
then the logo is applied. Undo last box keeps the logo in place.

Clean up
--------
For a fixed mark, leave Start at 0 and End blank. Drag a tight rectangle
around the whole mark, including a few pixels of clean margin. Avoid
faces, captions and app text. Undo last box removes the newest selection.
If the mark changes corners, set the range BEFORE drawing each box.
For example: 0 to 4 seconds for the first box, 4 to blank for the next.
End times are exclusive. Editing times does not change existing boxes.

Leave AI reconstruction on for moving backgrounds. For a single fixed,
translucent white mark, the editor first checks its shape and opacity
across the selected time range. If the background changes enough to
confirm the blend, it reverses the overlay instead of replacing the box.
This preserves moving edges underneath and needs no model download.

Otherwise preview and export look up to one second before and after
each frame, within the same box timing range. Higher resolutions and
frame rates use a smaller window to limit memory use. The editor lines
up the surrounding texture and copies detail exposed by motion, excluding
the marked areas. Only gaps without a reliable match need a previous
repair or local AI reconstruction.
Start with the original video, not a previously blurred export.

Turn AI reconstruction off for a faster edge fill without motion matching.
This can leave a soft or streaky patch on patterned backgrounds.

Preview and export
------------------
Toggle Preview edits to hide the outlines and see the combined result.
Scrub the timeline to check several positions. For AI cleanup, wait for
"AI preview ready" before judging the repair. Export can also reuse a
previous repair to reduce flicker, so it can differ from a still preview.

For Clean up and Logo, Export MP4 copies the original audio into a new
H.264 video. The original is never overwritten. AI can take several
seconds per frame on CPU.
Cancel export stops AI processing after the current frame.

Use only where you have permission to edit the visible mark. No repair
can guarantee the original hidden detail or an undetectable result.
AI may invent texture or flicker on fast movement. Selection boxes stay
fixed for their chosen time ranges, with a one-pixel outer frame border.
The editor does not target invisible watermarks such as SynthID.

Tests: from this directory, run .venv\Scripts\python.exe -m unittest -v
