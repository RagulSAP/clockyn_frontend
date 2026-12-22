"""Local video cleanup and logo editor."""

import math
import subprocess
import tempfile
import tkinter as tk
from collections.abc import Callable
from concurrent.futures import CancelledError, Future, ThreadPoolExecutor
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
from threading import Event
from tkinter import filedialog, messagebox

import customtkinter as ctk
import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageTk

import reconstruct
from logo import Logo, load_image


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
    # Quick fill needs a one-pixel border outside the selected region.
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


def export(clip: Clip, regions: list[Region], output: Path, *, ai: bool = False,
           progress: Callable[[float], None] | None = None, logo: Logo | None = None) -> None:
    if not regions and not logo:
        raise ValueError("Select a cleanup area or add a logo first.")
    if output.exists():
        raise FileExistsError("Choose a new filename. Existing files will not be replaced.")
    if output.suffix.lower() != ".mp4":
        raise ValueError("Use an .mp4 filename.")
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        encoded = Path(tmp) / "output.mp4"
        if ai and regions:
            reconstruct.render(clip, regions, encoded, progress, logo)
        else:
            video = ["-map", "0:v:0", "-vf", filters(regions)]
            if logo:
                png = Path(tmp) / "logo.png"
                logo.image.save(png)
                # Blend after cleanup, in RGB so odd pixel coordinates stay exact.
                graph = (f"[0:v:0]{filters(regions)}[base];[base][1:v:0]"
                         f"overlay={logo.x}:{logo.y}:format=rgb,format=yuv420p[branded]")
                video = ["-i", str(png), "-filter_complex", graph, "-map", "[branded]"]
            run_ffmpeg([
                "-i", str(clip.path), *video, "-map", "0:a?", "-fps_mode", "passthrough",
                "-c:v", "libx264", "-crf", "17", "-preset", "fast",
                "-c:a", "copy", "-movflags", "+faststart", str(encoded),
            ])
        if output.exists():
            raise FileExistsError("Output already exists. Choose a different filename.")
        encoded.rename(output)


BG = "#0d1018"
PANEL = "#181e2b"
STAGE = "#0a0d15"
LINE = "#2d3649"
BUTTON = "#293246"
HOVER = "#38465e"
MINT = "#5de5bc"
TEXT = "#f0f4fc"
MUTED = "#a0acc2"
VIOLET = "#c0abff"
FONT = ("Segoe UI", 14)
BOLD = ("Segoe UI Semibold", 14)
SMALL = ("Segoe UI", 13)
ICON = Path(__file__).resolve().parents[2] / "assets" / "icon.png"


def action(parent: tk.Misc, title: str, command: Callable[[], None], *, primary: bool = False,
           width: int = 120) -> ctk.CTkButton:
    return ctk.CTkButton(parent, text=title, command=command, width=width, height=38, font=BOLD,
                         corner_radius=10, fg_color=MINT if primary else BUTTON,
                         hover_color="#89f2d2" if primary else HOVER, text_color=BG if primary else TEXT,
                         text_color_disabled="#526176" if primary else "#8794aa")


def caption(parent: tk.Misc, text: str, *, color: str = MUTED,
            font: tuple[str, int] = SMALL) -> ctk.CTkLabel:
    return ctk.CTkLabel(parent, text=text, text_color=color, font=font, height=22, anchor="w",
                        justify="left", wraplength=268)


def track(parent: tk.Misc, command: Callable[[float], None], **kwargs) -> ctk.CTkSlider:
    return ctk.CTkSlider(parent, command=command, height=18, width=140, fg_color=LINE,
                         progress_color=MINT, button_color=MINT, button_hover_color="#aeffe6",
                         button_length=3, **kwargs)


def poster() -> ctk.CTkImage:
    image = Image.new("RGBA", (600, 384))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((66, 61, 458, 305), 48, fill="#282342", outline="#705fa0", width=5)
    draw.rounded_rectangle((111, 95, 516, 341), 48, fill="#1a3540", outline=MINT, width=6)
    for x in (144, 442):
        for y in range(137, 307, 60):
            draw.rounded_rectangle((x, y, x + 38, y + 33), 8, fill="#3d7173")
    draw.polygon([(266, 146), (266, 290), (385, 218)], fill=MINT)
    draw.polygon([(505, 8), (518, 54), (566, 68), (518, 82), (505, 128),
                  (492, 82), (444, 68), (492, 54)], fill=VIOLET)
    return ctk.CTkImage(image, size=(150, 96))


class Editor:
    def __init__(self, root: tk.Tk):
        self.root = root
        ctk.set_appearance_mode("dark")
        root.title("Clockyn Video Studio")
        root.minsize(920, 640)
        root.geometry(f"{min(1240, root.winfo_screenwidth()-80)}x{min(840, root.winfo_screenheight()-110)}")
        self.clip: Clip | None = None
        self.regions: list[Region] = []
        self.logo: Logo | None = None
        self.logo_source: Image.Image | None = None
        self.logo_photo: ImageTk.PhotoImage | None = None
        self.origin: tuple[int, int] | None = None
        self.pending: str | None = None
        self.resize_job: str | None = None
        self.show_result = tk.BooleanVar(value=False)
        self.ai = tk.BooleanVar(value=True)
        self.preview_task: Future[bytes] | None = None
        self.cancel = Event()
        self.progress = 0.0
        self.saving = False
        self.time = tk.DoubleVar()
        self.status = tk.StringVar(value="Local processing. Your original video stays untouched.")
        self.clock = tk.StringVar(value="0.00 / 0.00 s")
        self.worker = ThreadPoolExecutor(max_workers=1)
        shell = ctk.CTkFrame(root, fg_color=BG, corner_radius=0)
        shell.pack(fill="both", expand=True)
        self.build_header(shell)
        footer = ctk.CTkFrame(shell, fg_color="transparent", height=40)
        footer.pack(side="bottom", padx=24, pady=10, fill="x")
        self.summary = caption(footer, "No edits", color=MINT, font=BOLD)
        self.summary.pack(side="right")
        ctk.CTkLabel(footer, textvariable=self.status, text_color=MUTED, font=SMALL,
                     anchor="w", height=24, wraplength=660, justify="left").pack(side="left")
        self.progress_bar = ctk.CTkProgressBar(shell, height=4, progress_color=MINT, fg_color=LINE)
        self.progress_bar.set(0)
        body = ctk.CTkFrame(shell, fg_color="transparent")
        body.pack(fill="both", expand=True, padx=22)
        self.build_tools(body)
        self.build_stage(body)
        self.sync_controls()
        root.protocol("WM_DELETE_WINDOW", self.close)

    def build_header(self, shell: ctk.CTkFrame) -> None:
        bar = ctk.CTkFrame(shell, fg_color="transparent")
        bar.pack(fill="x", padx=24, pady=18)
        if ICON.is_file():
            icon = load_image(ICON)
            self.root.iconphoto(True, ImageTk.PhotoImage(icon.resize((48, 48))))
            ctk.CTkLabel(bar, text="", image=ctk.CTkImage(icon, size=(40, 40))).pack(side="left", padx=(0, 12))
        caption(bar, "Clockyn", font=("Segoe UI", 23), color=TEXT).pack(side="left")
        caption(bar, "Video Studio", font=("Segoe UI Semibold", 23), color=MINT).pack(side="left", padx=7)
        self.save_button = action(bar, "Export MP4", self.save, primary=True, width=138)
        self.save_button.pack(side="right")
        self.open_button = action(bar, "Open MP4", self.open)
        self.open_button.pack(side="right", padx=12)

    def build_stage(self, body: ctk.CTkFrame) -> None:
        panel = ctk.CTkFrame(body, fg_color=PANEL, corner_radius=18, border_width=1, border_color=LINE)
        panel.pack(fill="both", expand=True)
        bar = ctk.CTkFrame(panel, fg_color="transparent")
        bar.pack(fill="x", padx=18, pady=14)
        self.preview_toggle = ctk.CTkSwitch(bar, text="Preview edits", variable=self.show_result,
                                            command=self.redraw, button_color=TEXT, progress_color="#159578",
                                            fg_color=HOVER, text_color=TEXT, font=BOLD)
        self.preview_toggle.pack(side="right")
        self.file_label = caption(bar, "Video preview", color=TEXT, font=BOLD)
        self.file_label.pack(side="left")
        self.metadata = caption(bar, "")
        self.metadata.pack(side="left", padx=14)
        timeline = ctk.CTkFrame(panel, fg_color="transparent")
        timeline.pack(side="bottom", fill="x", padx=18, pady=16)
        ctk.CTkLabel(timeline, textvariable=self.clock, font=("Consolas", 14), text_color=TEXT,
                     height=22).pack(side="right", padx=(14, 0))
        self.slider = track(timeline, self.seek, variable=self.time)
        self.slider.pack(fill="x", expand=True)
        self.stage = tk.Canvas(panel, highlightthickness=0, bg=STAGE, width=1, height=1)
        self.stage.pack(fill="both", expand=True, padx=2)
        self.stage.bind("<Configure>", self.resize)
        self.empty = ctk.CTkFrame(self.stage, fg_color=STAGE, bg_color=STAGE)
        self.empty.place(relx=0.5, rely=0.5, anchor="center")
        ctk.CTkLabel(self.empty, text="", image=poster()).pack(pady=(0, 12))
        caption(self.empty, "Start with a video", color=TEXT, font=("Segoe UI Semibold", 24)).pack()
        caption(self.empty, "Clean up a mark, add your logo, or do both.").pack(pady=(5, 20))
        action(self.empty, "Choose an MP4", self.open, primary=True, width=176).pack()
        self.canvas = tk.Canvas(self.stage, highlightthickness=0, bg=STAGE, cursor="crosshair")
        self.canvas.place(relx=0.5, rely=0.5, anchor="center", width=1, height=1)
        self.canvas.bind("<ButtonPress-1>", self.press)
        self.canvas.bind("<B1-Motion>", self.drag)
        self.canvas.bind("<ButtonRelease-1>", self.release)

    def build_tools(self, body: ctk.CTkFrame) -> None:
        panel = ctk.CTkFrame(body, fg_color=PANEL, corner_radius=18, border_width=1, border_color=LINE,
                            width=318)
        panel.pack(side="right", fill="y", padx=(16, 0))
        panel.pack_propagate(False)
        caption(panel, "Editing tools", font=("Segoe UI Semibold", 19), color=TEXT).pack(
            anchor="w", padx=20, pady=(18, 14))
        self.tool = ctk.CTkSegmentedButton(
            panel, values=["Clean up", "Logo"], height=40, width=278, corner_radius=10, font=BOLD,
            fg_color=BG, unselected_color=BG, unselected_hover_color=BUTTON, selected_color="#146555",
            selected_hover_color="#197764", text_color=TEXT, command=self.change_tool)
        self.tool.pack(fill="x", padx=20)
        self.tool.set("Clean up")
        self.cleanup_panel = ctk.CTkFrame(panel, fg_color="transparent")
        self.logo_panel = ctk.CTkFrame(panel, fg_color="transparent")
        self.build_cleanup_panel(self.cleanup_panel)
        self.build_logo_panel(self.logo_panel)
        self.cleanup_panel.pack(fill="x", padx=20, pady=18)

    def build_cleanup_panel(self, panel: ctk.CTkFrame) -> None:
        caption(panel, "Remove a mark", color=TEXT, font=("Segoe UI Semibold", 17)).pack(anchor="w")
        caption(panel, "Draw a tight box on the video. Add more boxes if the mark changes position.").pack(
            anchor="w", pady=(4, 16))
        method = ctk.CTkFrame(panel, fg_color="#222b3d", corner_radius=12)
        method.pack(fill="x")
        self.ai_toggle = ctk.CTkSwitch(method, text="AI reconstruction", font=BOLD, variable=self.ai,
                                       command=self.redraw, progress_color="#159578",
                                       fg_color=HOVER, button_color=TEXT, text_color=TEXT)
        self.ai_toggle.pack(anchor="w", padx=14, pady=(12, 4))
        caption(method, "Tracks motion. Off: fast edge fill.").pack(anchor="w", padx=14, pady=(0, 12))
        caption(panel, "New box timing", color=TEXT, font=BOLD).pack(anchor="w", pady=(18, 6))
        row = ctk.CTkFrame(panel, fg_color="transparent")
        row.pack(fill="x")
        row.grid_columnconfigure((0, 1), weight=1, uniform="time")
        self.start, self.end = [
            ctk.CTkEntry(row, width=132, height=36, fg_color=BG, border_color=LINE,
                         text_color=TEXT, font=FONT, placeholder_text=placeholder)
            for placeholder in ("Start", "Video end")
        ]
        self.start.insert(0, "0")
        for column, (title, entry) in enumerate((("Start (s)", self.start), ("End (s)", self.end))):
            padding = (0, 6) if column == 0 else (6, 0)
            caption(row, title).grid(row=0, column=column, sticky="w", padx=padding, pady=(0, 4))
            entry.grid(row=1, column=column, sticky="ew", padx=padding)
        caption(panel, "Blank end runs to the end of the video.").pack(anchor="w", pady=(5, 16))
        self.box_label = caption(panel, "No boxes yet", color=MINT, font=BOLD)
        self.box_label.pack(anchor="w")
        self.undo_button = action(panel, "Undo last box", self.undo)
        self.undo_button.pack(fill="x", pady=(8, 0))

    def build_logo_panel(self, panel: ctk.CTkFrame) -> None:
        self.logo_label = caption(panel, "Add a logo", color=TEXT, font=("Segoe UI Semibold", 17))
        self.logo_label.pack(anchor="w")
        caption(panel, "Click anywhere or drag to position. Your logo stays on for the whole video.").pack(
            anchor="w", pady=(4, 12))
        row = ctk.CTkFrame(panel, fg_color="transparent")
        row.pack(fill="x")
        self.load_button = action(row, "Choose image", self.choose_logo, width=134)
        self.load_button.pack(side="left")
        self.icon_button = action(row, "Clockyn icon", lambda: self.add_logo(ICON), width=132)
        if ICON.is_file():
            self.icon_button.pack(side="right")
        self.size_label, self.size_slider = self.logo_track(panel, "Size", 22)
        self.opacity_label, self.opacity_slider = self.logo_track(panel, "Opacity", 100)
        row = ctk.CTkFrame(panel, fg_color="transparent")
        row.pack(fill="x", pady=(18, 10))
        self.center_button = action(row, "Center", self.center_logo, width=100)
        self.center_button.pack(side="left")
        self.fit_button = action(row, "Fit over last box", self.fit_logo, width=164)
        self.fit_button.pack(side="right")
        self.remove_button = action(panel, "Remove logo", self.remove_logo)
        self.remove_button.configure(text_color="#ffacb7")
        self.remove_button.pack(fill="x")

    def logo_track(self, panel: ctk.CTkFrame, title: str, value: int) -> tuple[ctk.CTkLabel, ctk.CTkSlider]:
        row = ctk.CTkFrame(panel, fg_color="transparent")
        row.pack(fill="x", pady=(14, 4))
        caption(row, title, color=TEXT, font=BOLD).pack(side="left")
        label = caption(row, f"{value}%", color=VIOLET, font=BOLD)
        label.pack(side="right")
        slider = track(panel, lambda _: self.resize_logo(), from_=1, to=100, number_of_steps=99)
        slider.set(value)
        slider.pack(fill="x")
        return label, slider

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
        self.reset_logo()
        self.sync_controls()
        self.origin = None
        self.start.delete(0, "end")
        self.start.insert(0, "0")
        self.end.delete(0, "end")
        self.show_result.set(False)
        self.empty.place_forget()
        self.root.title(f"Clockyn Video Studio | {clip.path.name}")
        self.file_label.configure(text=self.short_name(clip.path))
        self.metadata.configure(text=f"{clip.width} x {clip.height}  /  {clip.fps:g} fps")
        self.slider.configure(to=max(0.001, clip.duration - 1 / clip.fps))
        self.slider.set(0)
        self.fit_stage()

    @staticmethod
    def short_name(path: Path) -> str:
        return path.name if len(path.name) <= 23 else path.stem[:16] + "..." + path.suffix

    def resize(self, _event: tk.Event) -> None:
        if self.resize_job:
            self.root.after_cancel(self.resize_job)
        self.resize_job = self.root.after(180, self.fit_stage)

    def fit_stage(self) -> None:
        self.resize_job = None
        if not self.clip or self.saving:
            return
        clip = self.clip
        w, h = self.stage.winfo_width(), self.stage.winfo_height()
        ratio = min(max(1, w - 24) / clip.width, max(1, h - 24) / clip.height)
        self.display = max(1, round(clip.width * ratio)), max(1, round(clip.height * ratio))
        self.canvas.place_configure(width=self.display[0], height=self.display[1])
        self.logo_photo = None
        self.redraw()

    def sync_controls(self) -> None:
        enabled = self.clip is not None and not self.saving
        count = len(self.regions)
        areas = f"{count} cleanup {'box' if count == 1 else 'boxes'}"
        self.box_label.configure(text=areas if count else "No boxes yet")
        layers = ([areas] if count else []) + (["Logo"] if self.logo else [])
        self.summary.configure(text="  +  ".join(layers) or "No edits")
        self.open_button.configure(state="disabled" if self.saving else "normal")
        self.tool.configure(state="disabled" if self.saving else "normal")
        for widget in (self.ai_toggle, self.preview_toggle, self.slider, self.start, self.end,
                       self.load_button, self.icon_button):
            widget.configure(state="normal" if enabled else "disabled")
        for widget in (self.size_slider, self.opacity_slider, self.center_button, self.remove_button):
            widget.configure(state="normal" if enabled and self.logo else "disabled")
        self.undo_button.configure(state="normal" if enabled and count else "disabled")
        self.fit_button.configure(state="normal" if enabled and count and self.logo else "disabled")
        can_cancel = self.saving and self.ai.get() and count
        self.save_button.configure(text="Cancel export" if can_cancel else "Export MP4",
                                   state="normal" if can_cancel or (enabled and layers) else "disabled")

    def change_tool(self, name: str) -> None:
        self.origin = None
        self.canvas.delete("drag")
        self.cleanup_panel.pack_forget()
        self.logo_panel.pack_forget()
        panel = self.logo_panel if name == "Logo" else self.cleanup_panel
        panel.pack(fill="x", padx=20, pady=18)
        self.canvas.configure(cursor="fleur" if name == "Logo" else "crosshair")
        self.draw_logo()
        self.hint()

    def hint(self) -> None:
        if self.saving or self.preview_task or not self.clip:
            return
        if self.tool.get() == "Logo":
            self.status.set("Drag your logo or click to move it. Preview edits hides the outline."
                            if self.logo else "Choose a PNG, JPEG or WebP. Transparent PNG works best.")
        else:
            active = sum(r.active(self.time.get()) for r in self.regions)
            self.status.set(f"{active} active here. Drag to add a cleanup box, or switch to Logo.")

    def choose_logo(self) -> None:
        path = filedialog.askopenfilename(title="Choose your logo",
                                          filetypes=[("Logo image", "*.png *.jpg *.jpeg *.webp")])
        if path:
            self.add_logo(Path(path))

    def add_logo(self, path: Path) -> None:
        if not self.clip or self.saving:
            return
        try:
            source = load_image(path)
        except (OSError, ValueError, Image.DecompressionBombError) as exc:
            messagebox.showerror("Cannot open logo", str(exc))
            return
        self.logo_source = source
        self.logo_label.configure(text=self.short_name(path))
        self.load_button.configure(text="Replace image")
        self.resize_logo()
        self.sync_controls()
        self.hint()

    def reset_logo(self) -> None:
        self.logo = None
        self.logo_source = None
        self.logo_photo = None
        self.logo_label.configure(text="Add a logo")
        self.load_button.configure(text="Choose image")
        self.size_slider.set(22)
        self.opacity_slider.set(100)
        self.size_label.configure(text="22%")
        self.opacity_label.configure(text="100%")
        self.canvas.delete("logo")

    def remove_logo(self) -> None:
        self.reset_logo()
        self.sync_controls()
        self.hint()

    def resize_logo(self) -> None:
        if not self.clip or self.logo_source is None:
            return
        w, h = self.clip.width, self.clip.height
        size, opacity = self.size_slider.get(), self.opacity_slider.get()
        center = self.logo.center if self.logo else (w / 2, h / 2)
        self.logo = Logo.place(self.logo_source, (w, h), center, size, opacity)
        self.size_label.configure(text=f"{size:.0f}%")
        self.opacity_label.configure(text=f"{opacity:.0f}%")
        self.logo_photo = None
        self.draw_logo()

    def move_logo(self, x: float, y: float) -> None:
        if self.clip and self.logo:
            self.logo = self.logo.move((self.clip.width, self.clip.height), x, y)
            self.draw_logo()

    def center_logo(self) -> None:
        if self.clip and self.logo:
            self.move_logo((self.clip.width - self.logo.image.width) / 2,
                           (self.clip.height - self.logo.image.height) / 2)

    def fit_logo(self) -> None:
        if not self.clip or self.logo_source is None or not self.regions:
            return
        box = self.regions[-1]
        image = self.logo_source
        maximum = min(self.clip.width / image.width, self.clip.height / image.height)
        required = max(box.width / image.width, box.height / image.height)
        self.size_slider.set(min(100, math.ceil(100 * required / maximum)))
        self.resize_logo()
        if self.logo:
            self.move_logo(box.x + (box.width - self.logo.image.width) / 2,
                           box.y + (box.height - self.logo.image.height) / 2)
            self.status.set("Placed over the last box. The logo is visible for the entire video."
                            if required <= maximum else "Logo fits the frame but cannot cover the entire box.")

    def draw_logo(self) -> None:
        self.canvas.delete("logo")
        if not self.logo or not self.clip:
            return
        sx, sy = self.display[0] / self.clip.width, self.display[1] / self.clip.height
        image = self.logo.image
        w, h = max(1, round(image.width * sx)), max(1, round(image.height * sy))
        x = min(self.display[0] - w, round(self.logo.x * sx))
        y = min(self.display[1] - h, round(self.logo.y * sy))
        if self.logo_photo is None:
            self.logo_photo = ImageTk.PhotoImage(image.resize((w, h), Image.Resampling.LANCZOS))
        self.canvas.create_image(x, y, image=self.logo_photo, anchor="nw", tags="logo")
        if self.tool.get() == "Logo" and not self.show_result.get():
            self.canvas.create_rectangle(x, y, x+w-1, y+h-1, outline=VIOLET, dash=(5, 3), tags="logo")

    def seek(self, value: float) -> None:
        if self.clip:
            self.clock.set(f"{float(value):.2f} / {self.clip.duration:g} s")
            if self.pending:
                self.root.after_cancel(self.pending)
            self.pending = self.root.after(140, self.redraw)

    def redraw(self) -> None:
        if self.pending:
            self.root.after_cancel(self.pending)
            self.pending = None
        if self.preview_task:
            self.preview_task.cancel()
            self.preview_task = None
        clip = self.clip
        if not clip or self.saving:
            return
        self.canvas.delete("all")
        current = self.time.get()
        self.clock.set(f"{current:.2f} / {clip.duration:g} s")
        active = [r for r in self.regions if r.active(current)]
        ai_preview = self.ai.get() and self.show_result.get() and bool(self.regions)
        quick = self.regions if self.show_result.get() and not self.ai.get() else []
        try:
            data = (preview if quick else reconstruct.preview)(clip, self.display, current, quick)
            self.photo = tk.PhotoImage(data=data)
        except (OSError, RuntimeError, ValueError, tk.TclError) as exc:
            self.status.set(f"Preview failed: {exc}")
            return
        self.canvas.create_image(0, 0, anchor="nw", image=self.photo)
        if ai_preview:
            self.draw_logo()
            self.status.set("Matching nearby frames and repairing gaps..." if reconstruct.MODEL.exists()
                            else "Matching nearby frames. LaMa (208 MB) downloads only if needed.")
            self.preview_task = self.worker.submit(reconstruct.preview, clip, self.display, current,
                                                   self.regions.copy())
            self.root.after(100, self.finish_preview, self.preview_task)
            return
        if not self.show_result.get():
            sx, sy = self.display[0] / clip.width, self.display[1] / clip.height
            for r in active:
                self.canvas.create_rectangle(r.x*sx, r.y*sy, (r.x+r.width)*sx, (r.y+r.height)*sy,
                                             outline="#25e5ce", width=2)
        self.draw_logo()
        self.hint()

    def finish_preview(self, task: Future[bytes]) -> None:
        if task is not self.preview_task:
            return
        if not task.done():
            self.root.after(100, self.finish_preview, task)
            return
        self.preview_task = None
        if error := task.exception():
            self.status.set(f"AI preview failed: {error}")
            return
        self.canvas.delete("all")
        self.photo = tk.PhotoImage(data=task.result())
        self.canvas.create_image(0, 0, anchor="nw", image=self.photo)
        self.draw_logo()
        self.status.set("AI preview ready. Scrub the timeline to check the repair as the background moves.")

    def press(self, event: tk.Event) -> None:
        if not self.clip or self.saving:
            return
        if self.tool.get() == "Logo":
            if not self.logo:
                self.hint()
                return
            x = round(event.x * self.clip.width / self.display[0]) - self.logo.x
            y = round(event.y * self.clip.height / self.display[1]) - self.logo.y
            w, h = self.logo.image.size
            self.origin = (x, y) if 0 <= x < w and 0 <= y < h else (w // 2, h // 2)
            self.drag(event)
        elif not self.preview_task:
            self.origin = (event.x, event.y)

    def drag(self, event: tk.Event) -> None:
        if not self.origin or not self.clip or self.saving:
            return
        if self.tool.get() == "Logo":
            self.move_logo(event.x * self.clip.width / self.display[0] - self.origin[0],
                           event.y * self.clip.height / self.display[1] - self.origin[1])
        else:
            self.canvas.delete("drag")
            self.canvas.create_rectangle(*self.origin, event.x, event.y, outline="#ffca55",
                                         width=2, tags="drag")

    def release(self, event: tk.Event) -> None:
        if not self.origin or not self.clip:
            return
        if self.tool.get() == "Logo":
            self.drag(event)
            self.origin = None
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
        self.sync_controls()
        self.redraw()

    def undo(self) -> None:
        if self.regions and not self.saving:
            self.regions.pop()
            self.sync_controls()
            self.redraw()

    def save(self) -> None:
        if self.saving:
            self.cancel.set()
            self.save_button.configure(state="disabled")
            return
        if not self.clip or not (self.regions or self.logo):
            return
        suffix = "branded" if self.logo else "clean"
        path = filedialog.asksaveasfilename(
            initialdir=str(self.clip.path.parent), initialfile=f"{self.clip.path.stem}-{suffix}.mp4",
            defaultextension=".mp4", filetypes=[("MP4 video", "*.mp4")], confirmoverwrite=False,
        )
        if not path:
            return
        if self.preview_task:
            self.preview_task.cancel()
            self.preview_task = None
        self.cancel.clear()
        self.progress = 0.0
        self.set_saving(True)
        self.status.set("Exporting a new MP4. Keep this window open...")
        task = self.worker.submit(export, self.clip, self.regions.copy(), Path(path),
                                  ai=self.ai.get(), progress=self.report_progress, logo=self.logo)
        self.root.after(150, self.finish, task, path)

    def set_saving(self, saving: bool) -> None:
        self.saving = saving
        self.origin = None
        self.sync_controls()
        if saving:
            self.progress_bar.place(relx=0, rely=1, relwidth=1, anchor="sw")
            self.progress_bar.set(0)
            if not (self.ai.get() and self.regions):
                self.progress_bar.configure(mode="indeterminate")
                self.progress_bar.start()
        else:
            self.progress_bar.stop()
            self.progress_bar.place_forget()
            self.progress_bar.configure(mode="determinate")

    def report_progress(self, fraction: float) -> None:
        if self.cancel.is_set():
            raise CancelledError
        self.progress = fraction

    def finish(self, task: Future[None], path: str) -> None:
        if not task.done():
            if self.cancel.is_set():
                self.status.set("Cancelling after the current frame...")
            elif self.ai.get() and self.regions:
                self.progress_bar.set(self.progress)
                self.status.set(f"Reconstructing video: {self.progress:.1%}. Keep this window open."
                                if reconstruct.MODEL.exists() else
                                f"Matching frames: {self.progress:.1%}. LaMa (208 MB) downloads if needed.")
            self.root.after(150, self.finish, task, path)
            return
        self.set_saving(False)
        error = task.exception()
        if isinstance(error, CancelledError):
            self.status.set("Export cancelled. No output was saved.")
        elif error:
            self.status.set("Export failed. The original was not changed.")
            messagebox.showerror("Export failed", str(error))
        else:
            self.status.set(f"Saved {Path(path).name}")
            messagebox.showinfo("Export complete", path)

    def close(self) -> None:
        if self.saving:
            messagebox.showinfo("Export in progress", "Please wait for the export to finish.")
            return
        self.worker.shutdown(wait=False, cancel_futures=True)
        self.root.destroy()


if __name__ == "__main__":
    window = ctk.CTk()
    Editor(window)
    window.mainloop()
