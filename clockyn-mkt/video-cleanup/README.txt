Clockyn Video Studio (Windows)

Double-click Start.cmd in File Explorer. The first run needs Python 3.10+
with Tk and internet access to install the dependencies in a local .venv.
The first repair that needs AI to fill gaps downloads the LaMa model (208 MB) from
https://huggingface.co/Carve/LaMa-ONNX (Apache 2.0), verifies its checksum
and caches it under .models. After setup and caching, cleanup runs offline.
No API key is needed and no video or frames are uploaded. In VS Code,
select this folder's .venv\Scripts\python.exe to run cleanup.py directly.

Open the original MP4. Choose Clean up, Logo, or use both. Switching
tools keeps existing edits. Opening another clip resets both layers.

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

Leave AI reconstruction on for moving backgrounds. Preview and export
look up to one second before and after each frame, within the same box
timing range. The window is smaller for high resolutions or frame rates
to limit memory use. The editor lines up the surrounding texture and
copies detail exposed by motion, excluding the marked areas. Only gaps
without a reliable match need a previous repair or local AI reconstruction.
Start with the original video, not a previously blurred export.

Turn AI reconstruction off for a faster edge fill without motion matching.
This can leave a soft or streaky patch on patterned backgrounds.

Preview and export
------------------
Toggle Preview edits to hide the outlines and see the combined result.
Scrub the timeline to check several positions. For AI cleanup, wait for
"AI preview ready" before judging the repair. Export can also reuse a
previous repair to reduce flicker, so it can differ from a still preview.

Export MP4 saves a new H.264 file with the original audio. The original
is never overwritten. AI can take several seconds per frame on CPU.
Cancel export stops AI processing after the current frame.

Use only where you have permission to edit the visible mark. No repair
can guarantee the original hidden detail or an undetectable result.
AI may invent texture or flicker on fast movement. Selection boxes stay
fixed for their chosen time ranges, with a one-pixel outer frame border.
The editor does not target invisible watermarks such as SynthID.

Tests: from this directory, run .venv\Scripts\python.exe -m unittest -v
