"""Prepare offline audio, lip movement and captured phone shots for a two-person Clockyn spot."""
import json
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import imageio_ffmpeg
import numpy as np


work = Path(sys.argv[1]).resolve()
here = Path(__file__).resolve().parent
cfg = json.loads((work / "config.json").read_text(encoding="utf-8"))
hd = work / "hd"
live = json.loads((hd / "live" / "live.json").read_text(encoding="utf-8"))
marks = live["marks"]
order = [marks[k] for k in ("attendance", "filter", "attendanceEnd", "crm", "reveal", "crmEnd")]
if not all(a < b for a, b in zip(order, order[1:])):
    sys.exit("Recording marks out of order")
tap, = live["taps"]
if not marks["filter"] <= tap["t"] < marks["attendanceEnd"]:
    sys.exit("Expected the attendance filter tap")
frames = sorted(live["frames"], key=lambda f: f["ts"])
scroll = [{"t": f["ts"] - marks["reveal"], "file": f["f"]} for f in frames
          if marks["reveal"] <= f["ts"] <= marks["reveal"] + 0.55]
if len(scroll) < 4:
    sys.exit("Too few frames for the lead list scroll")
for name in ("overview", "working", "leads", "assignment"):
    if not (hd / f"{name}.png").is_file():
        sys.exit(f"Missing HD shot: {name}")

fps = cfg["fps"]
starts = cfg["starts"]
ends = starts[1:] + [cfg["outro"]]
if len(starts) != 6 or len(cfg["scenes"]) != 6 or not 0 < cfg["outro"] < cfg["total"]:
    sys.exit("Expected six dialogue clips followed by the brand card")
timing = {"fps": fps, "total": cfg["total"], "scenes": []}
rate = 24000
for i, (scene, start, end) in enumerate(zip(cfg["scenes"], starts, ends)):
    audio = subprocess.check_output([
        imageio_ffmpeg.get_ffmpeg_exe(), "-nostdin", "-v", "error", "-i", str(work / f"line{i}.mp3"),
        "-ac", "1", "-ar", str(rate), "-f", "f32le", "-",
    ])
    x = np.frombuffer(audio, dtype="<f4")
    cut = cfg.get("cuts", {}).get(str(i))
    if cut:
        a, b = (round(t * rate) for t in cut)
        if not (0 < a < b < len(x)) or abs(x[a:b]).max() > 0.006:
            sys.exit(f"Unsafe pause edit on line {i}; measure the audio again")
        x = np.concatenate((x[:a], x[b:]))
    audible = np.flatnonzero(abs(x) > 0.004)
    if not len(audible) or start + audible[-1] / rate >= end:
        sys.exit(f"Line {i} is silent or would overlap the next shot")
    x = x[:round((end - start) * rate)]
    level = np.sqrt(np.mean(x ** 2))
    x = x * min(0.085 / level, 0.97 / abs(x).max())
    with wave.open(str(work / f"scene{i + 1}.wav"), "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        wav.writeframes((x * 32767).astype("<i2").tobytes())
    samples = rate // fps
    env = np.sqrt(np.mean(np.pad(x, (0, -len(x) % samples)).reshape(-1, samples) ** 2, axis=1))
    scene["mouth"] = np.clip((env - 0.01) * 7.5, 0, 1).round(2).tolist()
    timing["scenes"].append({"start": start, "end": end})
    print(f"Line {i}: {scene['actor']} {start + audible[0]/rate:.2f}-{start + audible[-1]/rate:.2f}s")

(work / "timing.json").write_text(json.dumps(timing), encoding="utf-8")
payload = {"cfg": cfg, "scroll": scroll, "tap": tap, "viewport": live["viewport"]}
(work / "story.js").write_text("window.story = " + json.dumps(payload) + ";\n", encoding="utf-8")
shutil.copyfile(here / "video.html", work / "video.html")
shutil.copyfile(Path.cwd() / "assets" / "icon.png", work / "icon.png")
