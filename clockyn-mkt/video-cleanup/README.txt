Clockyn Video Studio (Windows)

Double-click Start.cmd in File Explorer. The first run needs Python 3.10+
with Tk and internet access to install the dependencies in a local .venv.
The first repair that needs AI to fill gaps downloads the LaMa model (208 MB) from
https://huggingface.co/Carve/LaMa-ONNX (Apache 2.0), verifies its checksum
and caches it under .models. After setup and caching, cleanup runs offline.
No API key is needed and no video or frames are uploaded. In VS Code,
select this folder's .venv\Scripts\python.exe to run cleanup.py directly.

Open an MP4 to clean it up or add a logo, choose Merge to join files,
or use Screens to finish the two-minute Clockyn ad. Switching tabs keeps
edits, the merge list and the Screens video separate. Opening another clip
in Clean up or Logo resets both editing layers.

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
Use this tab only for the 120-second Clockyn ad. Click the round i button
for instructions. Finish any cleanup, branding and merging first. In
Screens, choose Open MP4 and select the finished 9:16 portrait MP4 with
audio. The preview starts at 00:18, the first screen. Scrub or use the
preview buttons to check Support, the agent reply and the download card.

Click Add screens and choose a new filename. The export is a 1080 x 1920
MP4 with the original first audio track. The 25 screen inserts and final
card follow fixed times, not the dialogue. The transparent layer is stored
in assets\Clockyn-screens-120s.mov. Do not put it in Merge or apply the
separate Add-screens.cmd again.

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
