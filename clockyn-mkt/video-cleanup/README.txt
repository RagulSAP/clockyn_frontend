Clockyn Video Cleanup (Windows)

Double-click Start.cmd in File Explorer. The first run needs Python 3.10+
with Tk and internet access to install imageio-ffmpeg in a local .venv.
Video processing stays on this computer. In VS Code, select this folder's
.venv\Scripts\python.exe if you want to run or debug cleanup.py directly.

1. Open MP4. Scrub the timeline to check the start, middle and end.
2. For a fixed visible mark, leave the range at 0 to blank. Drag a tight
   rectangle around the whole mark, including a few pixels of clean margin.
3. If the mark changes corners, set the range BEFORE drawing each box.
   For example: 0 to 4 seconds for the first box, 4 to blank for the next.
   End times are exclusive. Editing times does not change existing boxes.
4. Toggle Preview cleanup and scrub again. Undo box removes the newest
   selection. For best results avoid including faces, captions or app text.
5. Export copy to a new MP4 filename. The original is never overwritten.
   The video is re-encoded in H.264 and the original audio is copied.

Use only where you have permission to edit the visible mark. This is a
pixel repair tool, not an official watermark-free export. It estimates
the covered area from nearby pixels, so detail may look soft or streaky.
It needs a one-pixel border and doesn't automatically track moving marks.
It does not target invisible watermarks such as SynthID.

Tests: from this directory, run .venv\Scripts\python.exe -m unittest -v
