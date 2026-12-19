"""Quality check of a finished console video: codec/size facts with PASS/FAIL, loudness, audio length, and still frames to look at.
Usage: python check.py <video.mp4> <out-dir> [seconds,seconds,...]   (default: 6 evenly spaced stills, plus the last second)
Run it with the venv python that render.ps1 created (it has imageio-ffmpeg).
"""
import re
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg

ff = imageio_ffmpeg.get_ffmpeg_exe()
video = Path(sys.argv[1]).resolve()
outdir = Path(sys.argv[2]).resolve()
outdir.mkdir(parents=True, exist_ok=True)

info = subprocess.run([ff, "-hide_banner", "-i", str(video)], capture_output=True, text=True).stderr
dur = re.search(r"Duration: (\d+):(\d+):([\d.]+)", info)
seconds = int(dur[1]) * 3600 + int(dur[2]) * 60 + float(dur[3]) if dur else 0
size_mb = video.stat().st_size / 1024 / 1024
print("duration:", round(seconds, 2), "s", f"({int(seconds // 60)}:{int(seconds % 60):02d});", f"size: {size_mb:.2f} MB")
vline = next((l for l in info.splitlines() if "Video:" in l), "")
aline = next((l for l in info.splitlines() if "Audio:" in l), "")
for line in (vline, aline):
    if line:
        print(line.strip())

ok = True


def verdict(name, cond, detail=""):
    global ok
    ok = ok and cond
    print(("PASS " if cond else "FAIL ") + name + (f" ({detail})" if detail else ""))


res = re.search(r"(\d{3,5})x(\d{3,5})", vline)
fps = re.search(r"([\d.]+) fps", vline)
verdict("resolution 1920x1080 (landscape)", bool(res) and (res[1], res[2]) == ("1920", "1080"), f"{res[1]}x{res[2]}" if res else "?")
verdict("30 fps", bool(fps) and abs(float(fps[1]) - 30) < 0.01, fps[1] if fps else "?")
verdict("H.264 video", "h264" in vline)
verdict("yuv420p", "yuv420p" in vline)
verdict("AAC audio", "aac" in aline)

vol = subprocess.run([ff, "-hide_banner", "-i", str(video), "-af", "volumedetect", "-vn", "-f", "null", "-"], capture_output=True, text=True).stderr
m = re.search(r"mean_volume: (-?[\d.]+) dB", vol)
x = re.search(r"max_volume: (-?[\d.]+) dB", vol)
mean = float(m[1]) if m else -99.0
print("audio mean/max volume:", m[1] if m else "?", "/", x[1] if x else "?", "dB (a silent video shows -91 dB or 'None'; speech with music should be about -25..-12 dB mean)")
verdict("audio mean level sane (-30 to -10 dB)", -30 <= mean <= -10, f"{mean} dB")

# the audio must run to the last frame: decode the audio only and read the time ffmpeg reached
au = subprocess.run([ff, "-hide_banner", "-i", str(video), "-vn", "-f", "null", "-"], capture_output=True, text=True).stderr
t = re.findall(r"time=(\d+):(\d+):([\d.]+)", au)
a_secs = int(t[-1][0]) * 3600 + int(t[-1][1]) * 60 + float(t[-1][2]) if t else 0
verdict("audio runs to the last frame", abs(a_secs - seconds) < 0.15, f"audio {a_secs:.2f}s vs video {seconds:.2f}s")
verdict("size under 500 MB", size_mb < 500, f"{size_mb:.1f} MB")

times = [float(v) for v in sys.argv[3].split(",")] if len(sys.argv) > 3 else [seconds * k / 7 for k in range(1, 7)] + [max(0, seconds - 1)]
for tt in times:
    p = outdir / f"still_{tt:.1f}s.png".replace(".", "_", 1)
    subprocess.run([ff, "-y", "-hide_banner", "-loglevel", "error", "-ss", str(tt), "-i", str(video), "-frames:v", "1", str(p)], check=True)
    print("still:", p)
print("RESULT:", "ALL CHECKS PASSED (you still have to LOOK at the stills)" if ok else "SOME CHECKS FAILED")
sys.exit(0 if ok else 1)
