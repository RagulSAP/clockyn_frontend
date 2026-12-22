"""Local editor for fixed or time-limited visible overlays in MP4 video."""

import math
import subprocess
import tempfile
import tkinter as tk
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

import imageio_ffmpeg


@dataclass(frozen=True)
class Clip:
    path: Path
    width: int
    height: int
    duration: float
    fps: float

    @classmethod
    def open(cls, path: Path) -> "Clip":
        with closing(imageio_ffmpeg.read_frames(str(path))) as frames:
            meta = next(frames)
        width, height = meta["size"]
        if min(width, height) < 8 or meta["duration"] <= 0 or meta["fps"] <= 0:
            raise ValueError("Cannot determine the video size, duration or frame rate.")
        return cls(path, width, height, meta["duration"], meta["fps"])


@dataclass(frozen=True)
class Region:
    x: int
    y: int
    width: int
    height: int
    start: float
    end: float | None

    def active(self, time: float) -> bool:
        return self.start <= time and (self.end is None or time < self.end)

    def filter(self) -> str:
        effect = f"delogo=x={self.x}:y={self.y}:w={self.width}:h={self.height}"
        when = f"gte(t,{self.start})"
        if self.end is not None:
            when += f"*lt(t,{self.end})"
        return f"{effect}:enable='{when}'"


def selection(clip: Clip, display: tuple[int, int], origin: tuple[int, int],
              finish: tuple[int, int], start: str, end: str) -> Region:
    try:
        first = float(start)
        last = float(end) if end.strip() else None
    except ValueError as exc:
        raise ValueError("Enter times in seconds, for example 3.5.") from exc
    if not 0 <= first < (clip.duration if last is None else last) <= clip.duration:
        raise ValueError(f"Choose a range from 0 to {clip.duration:g} seconds, with start before end.")
    # FFmpeg interpolates from a one-pixel border outside the selected region.
    sx, sy = clip.width / display[0], clip.height / display[1]
    x = max(1, math.floor(min(origin[0], finish[0]) * sx))
    y = max(1, math.floor(min(origin[1], finish[1]) * sy))
    right = min(clip.width - 1, math.ceil(max(origin[0], finish[0]) * sx))
    bottom = min(clip.height - 1, math.ceil(max(origin[1], finish[1]) * sy))
    if right - x < 4 or bottom - y < 4 or origin[0] == finish[0] or origin[1] == finish[1]:
        raise ValueError("Drag a rectangle around the visible mark, including a small margin.")
    return Region(x, y, right - x, bottom - y, first, last)


def run_ffmpeg(args: list[str]) -> bytes:
    result = subprocess.run(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-nostdin", "-v", "error", "-xerror", *args],
        capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if result.returncode:
        raise RuntimeError(result.stderr.decode(errors="replace").strip() or "FFmpeg failed.")
    return result.stdout


def filters(regions: list[Region]) -> str:
    return ",".join(["format=yuv420p", *(r.filter() for r in regions)])


def preview(clip: Clip, display: tuple[int, int], time: float, regions: list[Region]) -> bytes:
    # Keep the decoded frame's timeline timestamp, not the requested seek time.
    effects = f"{filters(regions)},scale={display[0]}:{display[1]}:flags=lanczos"
    image = run_ffmpeg([
        "-ss", str(time), "-copyts", "-start_at_zero", "-i", str(clip.path),
        "-map", "0:v:0", "-frames:v", "1", "-vf", effects,
        "-c:v", "png", "-f", "image2pipe", "pipe:1",
    ])
    if not image:
        raise ValueError("No frame at this position. Move the timeline slightly earlier.")
    return image


def export(clip: Clip, regions: list[Region], output: Path) -> None:
    if not regions:
        raise ValueError("Select a visible mark first.")
    if output.exists():
        raise FileExistsError("Choose a new filename. Existing files will not be replaced.")
    if output.suffix.lower() != ".mp4":
        raise ValueError("Use an .mp4 filename.")
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        encoded = Path(tmp) / "output.mp4"
        run_ffmpeg([
            "-i", str(clip.path), "-map", "0:v:0", "-map", "0:a?",
            "-vf", filters(regions), "-fps_mode", "passthrough",
            "-c:v", "libx264", "-crf", "17", "-preset", "fast",
            "-c:a", "copy", "-movflags", "+faststart", str(encoded),
        ])
        if output.exists():
            raise FileExistsError("Output already exists. Choose a different filename.")
        encoded.rename(output)


class Editor:
    def __init__(self, root: tk.Tk):
        self.root = root
        root.title("Clockyn | Video Cleanup")
        self.clip: Clip | None = None
        self.regions: list[Region] = []
        self.origin: tuple[int, int] | None = None
        self.pending: str | None = None
        self.show_result = tk.BooleanVar(value=False)
        self.saving = False
        self.time = tk.DoubleVar()
        self.status = tk.StringVar(value="Open your MP4, then drag a box around the visible mark.")
        self.clock = tk.StringVar(value="0.00 s")
        self.bounds = (min(900, root.winfo_screenwidth() - 100),
                       min(680, root.winfo_screenheight() - 320))
        frame = ttk.Frame(root, padding=12)
        frame.pack()
        bar = ttk.Frame(frame)
        bar.pack(fill="x", pady=(0, 8))
        self.open_button = ttk.Button(bar, text="Open MP4", command=self.open)
        self.open_button.pack(side="left")
        ttk.Checkbutton(bar, text="Preview cleanup", variable=self.show_result,
                        command=self.redraw).pack(side="left", padx=12)
        self.save_button = ttk.Button(bar, text="Export copy...", command=self.save, state="disabled")
        self.save_button.pack(side="right")
        ttk.Button(bar, text="Undo box", command=self.undo).pack(side="right", padx=8)

        stage = tk.Frame(frame, width=self.bounds[0], height=self.bounds[1], bg="#111827")
        stage.pack()
        self.canvas = tk.Canvas(stage, highlightthickness=0, bg="#111827", cursor="crosshair")
        self.canvas.place(relx=0.5, rely=0.5, anchor="center", width=1, height=1)
        self.canvas.bind("<ButtonPress-1>", self.press)
        self.canvas.bind("<B1-Motion>", self.drag)
        self.canvas.bind("<ButtonRelease-1>", self.release)
        timeline = ttk.Frame(frame)
        timeline.pack(fill="x", pady=8)
        ttk.Label(timeline, textvariable=self.clock, width=21).pack(side="right")
        self.slider = ttk.Scale(timeline, variable=self.time, command=self.seek)
        self.slider.pack(side="left", fill="x", expand=True, padx=6)

        row = ttk.Frame(frame)
        row.pack(fill="x")
        ttk.Label(row, text="New box: from (s)").pack(side="left")
        self.start = ttk.Entry(row, width=8)
        self.start.insert(0, "0")
        self.start.pack(side="left", padx=6)
        ttk.Label(row, text="to (s)").pack(side="left")
        self.end = ttk.Entry(row, width=8)
        self.end.pack(side="left", padx=6)
        ttk.Label(row, text="Blank end = video end. Set times before drawing.").pack(side="left")
        ttk.Label(frame, textvariable=self.status, wraplength=self.bounds[0]).pack(anchor="w", pady=(8, 0))
        self.worker = ThreadPoolExecutor(max_workers=1)
        root.protocol("WM_DELETE_WINDOW", self.close)

    def open(self) -> None:
        path = filedialog.askopenfilename(filetypes=[("MP4 video", "*.mp4")])
        if not path:
            return
        try:
            clip = Clip.open(Path(path))
        except (OSError, ValueError, RuntimeError, StopIteration) as exc:
            messagebox.showerror("Cannot open video", str(exc) or "No video stream found.")
            return
        self.clip = clip
        self.regions.clear()
        self.origin = None
        self.start.delete(0, "end")
        self.start.insert(0, "0")
        self.end.delete(0, "end")
        self.show_result.set(False)
        ratio = min(self.bounds[0] / clip.width, self.bounds[1] / clip.height)
        self.display = (round(clip.width * ratio), round(clip.height * ratio))
        self.canvas.place_configure(width=self.display[0], height=self.display[1])
        self.root.title(f"Video Cleanup | {clip.path.name} | {clip.width} x {clip.height}")
        self.slider.configure(to=max(0, clip.duration - 1 / clip.fps))
        self.time.set(0)
        self.redraw()

    def seek(self, value: str) -> None:
        if self.clip:
            self.clock.set(f"{float(value):.2f} / {self.clip.duration:g} s")
            if self.pending:
                self.root.after_cancel(self.pending)
            self.pending = self.root.after(140, self.redraw)

    def redraw(self) -> None:
        if self.pending:
            self.root.after_cancel(self.pending)
            self.pending = None
        clip = self.clip
        if not clip:
            return
        self.canvas.delete("all")
        current = self.time.get()
        self.clock.set(f"{current:.2f} / {clip.duration:g} s")
        active = [r for r in self.regions if r.active(current)]
        self.save_button.configure(state="normal" if self.regions and not self.saving else "disabled")
        try:
            data = preview(clip, self.display, current, self.regions if self.show_result.get() else [])
            self.photo = tk.PhotoImage(data=data)
        except (OSError, RuntimeError, ValueError, tk.TclError) as exc:
            self.status.set(f"Preview failed: {exc}")
            return
        self.canvas.create_image(0, 0, anchor="nw", image=self.photo)
        if not self.show_result.get():
            sx, sy = self.display[0] / clip.width, self.display[1] / clip.height
            for r in active:
                self.canvas.create_rectangle(r.x*sx, r.y*sy, (r.x+r.width)*sx, (r.y+r.height)*sy,
                                             outline="#25e5ce", width=2)
        if not self.saving:
            self.status.set(f"{len(self.regions)} selected, {len(active)} at this time. "
                            "Drag to add a box. Use Undo box to replace the last one.")

    def press(self, event: tk.Event) -> None:
        if self.clip and not self.saving:
            self.origin = (event.x, event.y)

    def drag(self, event: tk.Event) -> None:
        if self.origin:
            self.canvas.delete("drag")
            self.canvas.create_rectangle(*self.origin, event.x, event.y, outline="#ffca55",
                                         width=2, tags="drag")

    def release(self, event: tk.Event) -> None:
        if not self.origin or not self.clip:
            return
        origin, self.origin = self.origin, None
        self.canvas.delete("drag")
        try:
            region = selection(self.clip, self.display, origin, (event.x, event.y),
                               self.start.get(), self.end.get())
        except ValueError as exc:
            messagebox.showerror("Cannot add box", str(exc))
            return
        self.regions.append(region)
        self.show_result.set(False)
        self.redraw()

    def undo(self) -> None:
        if self.regions and not self.saving:
            self.regions.pop()
            self.redraw()

    def save(self) -> None:
        if not self.clip or not self.regions or self.saving:
            return
        path = filedialog.asksaveasfilename(
            initialdir=str(self.clip.path.parent), initialfile=f"{self.clip.path.stem}-clean.mp4",
            defaultextension=".mp4", filetypes=[("MP4 video", "*.mp4")], confirmoverwrite=False,
        )
        if not path:
            return
        self.saving = True
        self.save_button.configure(state="disabled")
        self.open_button.configure(state="disabled")
        self.status.set("Exporting a new MP4. Keep this window open...")
        task = self.worker.submit(export, self.clip, self.regions.copy(), Path(path))
        self.root.after(150, self.finish, task, path)

    def finish(self, task: Future[None], path: str) -> None:
        if not task.done():
            self.root.after(150, self.finish, task, path)
            return
        self.saving = False
        self.open_button.configure(state="normal")
        self.save_button.configure(state="normal")
        try:
            task.result()
        except (OSError, RuntimeError, ValueError) as exc:
            self.status.set("Export failed. The original was not changed.")
            messagebox.showerror("Export failed", str(exc))
        else:
            self.status.set(f"Saved {Path(path).name}")
            messagebox.showinfo("Export complete", path)

    def close(self) -> None:
        if self.saving:
            messagebox.showinfo("Export in progress", "Please wait for the export to finish.")
            return
        self.worker.shutdown()
        self.root.destroy()


if __name__ == "__main__":
    window = tk.Tk()
    Editor(window)
    window.mainloop()
