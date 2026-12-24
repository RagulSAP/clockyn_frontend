"""Local video cleanup, branding, merging and Clockyn screen tools."""

import math
import subprocess
import tempfile
import tkinter as tk
from collections.abc import Callable, Generator
from concurrent.futures import CancelledError, Future, ThreadPoolExecutor
from contextlib import closing, contextmanager
from dataclasses import dataclass
from fractions import Fraction
from functools import partial
from io import BytesIO
from pathlib import Path
from threading import Event
from time import monotonic
from tkinter import filedialog, messagebox

import av
import customtkinter as ctk
import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageTk

import reconstruct
from logo import Logo, load_image
from playback import Player
from screen_replace import (DeviceShot, ScreenCue, ScreenEffects, ScreenLayer, ScreenRenderer, ScreenTrack,
                            auto_track_screens, frame_range, load_screen, render_screen_replacement,
                            scan_screens, suggested_times, track_screen, validate_corners)
from studio_project import read_project, read_track, save_project


SCREEN_ASSETS = Path(__file__).resolve().parent / "assets"
SCREEN_CUES = {
    60: ((9, "Video Hub + FAQ"), (38, "Agent reply"), (54, "Download card")),
    120: ((18, "Support"), (74, "Agent reply"), (114, "Download card")),
}
TRANSITIONS = ("Straight cut", "Soft dissolve", "Fade through black", "Wipe left")
PREVIEW_FPS = 30
SCREEN_MEDIA = [("Screenshots or recordings", "*.png *.jpg *.jpeg *.webp *.mp4")]
MUSIC_TYPES = ("mp3", "wav", "m4a", "flac")
SYNC_AUDIO = "aresample=48000:async=1:first_pts=0,apad"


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
class MergeClip(Clip):
    has_audio: bool
    video_start: Fraction = Fraction(0)

    @property
    def output_size(self) -> tuple[int, int]:
        return self.width + self.width % 2, self.height + self.height % 2

    @property
    def audio_filter(self) -> str:
        # With -copyts, subtract the same video origin used by Player, not the first audio timestamp.
        return f"asetpts=PTS-({self.video_start})/TB,{SYNC_AUDIO}"

    @classmethod
    def open(cls, path: Path) -> "MergeClip":
        with av.open(str(path)) as source:
            if not source.streams.video:
                raise ValueError("No video stream found.")
            video = source.streams.video[0]
            frame = next(source.decode(video))
            if frame.rotation % 90:
                raise ValueError("Only right-angle rotations are supported.")
            width, height = frame.width, frame.height
            if frame.rotation % 180:
                width, height = height, width
            # Container duration can include extra AAC samples past the final video frame.
            if not video.duration or video.duration < 0 or not video.time_base or not video.average_rate:
                raise ValueError("Cannot determine the video duration or frame rate.")
            duration = float(video.duration * video.time_base)
            return cls(path, width, height, duration, float(video.average_rate), bool(source.streams.audio),
                       (video.start_time or 0) * video.time_base)


@dataclass(frozen=True)
class Music:
    path: Path
    volume: int

    @classmethod
    def open(cls, path: Path, volume: int = 15) -> "Music":
        if path.suffix.lower().lstrip(".") not in MUSIC_TYPES or not path.is_file():
            raise ValueError("Choose an MP3, WAV, M4A or FLAC audio file.")
        if type(volume) is not int or not 1 <= volume <= 100:
            raise ValueError("Music volume must be between 1% and 100%.")
        with av.open(str(path)) as source:
            if not source.streams.audio or next(source.decode(audio=0), None) is None:
                raise ValueError("No playable audio found in this file.")
        return cls(path, volume)

    def mix(self, clip: MergeClip, output: Path) -> None:
        samples = round(clip.duration * 48000)
        fade_in, fade_out = min(samples // 4, 19200), min(samples // 4, 38400)
        graph = (
            f"[1:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,"
            f"atrim=end_sample={samples},asetpts=N/SR/TB,volume={self.volume / 100},"
            f"afade=t=in:ns={fade_in},afade=t=out:ss={samples - fade_out}:ns={fade_out}"
        )
        if clip.has_audio:
            graph += (
                f"[music];[0:a:0]{SYNC_AUDIO},atrim=end_sample={samples},"
                "aformat=sample_fmts=fltp:channel_layouts=stereo[original];"
                "[original][music]amix=inputs=2:normalize=0:duration=first,"
                "alimiter=limit=0.97:level=0:latency=1"
            )
        # Shift both source streams together so the copied picture and the mix start at frame zero.
        inputs = ["-copyts", "-itsoffset", f"{-float(clip.video_start):.9f}", "-i", str(clip.path),
                  "-stream_loop", "-1", "-vn", "-i", str(self.path), "-filter_complex", graph + "[mix]"]
        if output.suffix == ".wav":
            run_ffmpeg([*inputs, "-map", "[mix]", "-c:a", "pcm_s16le", str(output)])
        else:
            run_ffmpeg([*inputs, "-map", "0:v:0", "-map", "[mix]", "-c:v", "copy",
                        "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(output)])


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


@contextmanager
def new_mp4(output: Path) -> Generator[Path, None, None]:
    if output.exists():
        raise FileExistsError("Choose a new filename. Existing files will not be replaced.")
    if output.suffix.lower() != ".mp4":
        raise ValueError("Use an .mp4 filename.")
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        encoded = Path(tmp) / "output.mp4"
        yield encoded
        if output.exists():
            raise FileExistsError("Output already exists. Choose a different filename.")
        encoded.rename(output)


def export_with_music(source: Path, output: Path, music: Music,
                      render: Callable[[Path], None] | None, cancel: Event) -> None:
    with new_mp4(output) as encoded:
        if render:
            source = encoded.with_name("edited.mp4")
            render(source)
        clip = MergeClip.open(source)
        music.mix(clip, encoded)
        if cancel.is_set():
            raise CancelledError
        result = MergeClip.open(encoded)
        if not result.has_audio or abs(result.duration - clip.duration) > 0.5 / clip.fps:
            raise ValueError("The music mix did not preserve the video duration or produce an audio track.")


def merge_video_graph(counts: list[int], size: tuple[int, int], rate: Fraction, transition: str) -> list[str]:
    if transition not in TRANSITIONS:
        raise ValueError("Choose a transition from the Merge menu.")
    width, height = size
    effect = {"Soft dissolve": "fade", "Wipe left": "wipeleft"}.get(transition)
    # Leave at least one unaltered frame per clip. Very short joins stay straight cuts.
    half = round(rate / 5) if transition != "Straight cut" else 0
    joins = [0] + [min(half, (a - 1) // 2, (b - 1) // 2) for a, b in zip(counts, counts[1:])] + [0]
    graph, segments = [], []
    elapsed = 0
    for index, frames in enumerate(counts):
        before, after = joins[index:index+2]
        chain = (
            f"[{index}:v:0]setpts=PTS-STARTPTS,fps={rate}:eof_action=pass,"
            f"trim=end_frame={frames},scale={width}:{height}:force_original_aspect_ratio=decrease:"
            f"force_divisible_by=2:flags=lanczos,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black,"
            "setsar=1,format=yuv420p")
        if transition == "Fade through black":
            if before:
                chain += f",fade=t=in:s=0:n={before}"
            if after:
                chain += f",fade=t=out:s={frames-after}:n={after}"
        elif effect and (before or after):
            # Overlap only added edge frames, never shorten the timeline or move speech.
            chain += f",tpad=start_mode=clone:stop_mode=clone:start={before}:stop={after}"
        label = f"[v{index}]"
        graph.append(chain + label)
        if effect and before:
            offset = float((elapsed - before) / rate)
            duration = float(2 * before / rate)
            graph.append(f"{segments.pop()}{label}xfade=transition={effect}:duration={duration:.6f}:"
                         f"offset={offset:.6f}[join{index}]")
            label = f"[join{index}]"
        else:
            elapsed = 0
        elapsed += frames
        segments.append(label)
    graph.append(f"{''.join(segments)}concat=n={len(segments)}:v=1:a=0,format=yuv420p[video]")
    return graph


def join_preview(pair: list[MergeClip], size: tuple[int, int], rate: Fraction, transition: str) -> bytes:
    counts = [max(1, round(clip.duration * rate)) for clip in pair]
    window = max(1, round(rate * 0.8))
    seek = max(0, counts[0] - window) / rate
    graph = merge_video_graph([min(n, window) for n in counts], size, rate, transition)
    data = run_ffmpeg([
        "-ss", f"{float(seek):.6f}", "-i", str(pair[0].path), "-i", str(pair[1].path),
        "-filter_complex", ";".join(graph), "-map", "[video]", "-r", str(PREVIEW_FPS),
        "-fps_mode", "cfr", "-pix_fmt", "rgb24", "-f", "rawvideo", "-",
    ])
    if not data:
        raise ValueError("No video frames available for this join.")
    return data


def merge(clips: list[MergeClip], output: Path, transition: str = "Straight cut") -> None:
    if len(clips) < 2:
        raise ValueError("Add at least two videos to merge.")
    first = clips[0]
    rate = Fraction(first.fps).limit_denominator(1001)
    counts = [max(1, round(clip.duration * rate)) for clip in clips]
    graph = merge_video_graph(counts, first.output_size, rate, transition)
    inputs = []
    audio = any(clip.has_audio for clip in clips)
    for index, (clip, frames) in enumerate(zip(clips, counts)):
        inputs.extend(["-threads", "2", "-i", str(clip.path)])
        if audio:
            # Trim or pad each segment independently so a short or missing track cannot shift the next one.
            samples = round(frames * 48000 / rate)
            sound = (f"[{index}:a:0]{clip.audio_filter}"
                     if clip.has_audio else "anullsrc=r=48000:cl=stereo")
            graph.append(f"{sound},atrim=end_sample={samples},asetpts=PTS-STARTPTS,"
                         f"aformat=sample_fmts=fltp:channel_layouts=stereo[a{index}]")
    if audio:
        streams = "".join(f"[a{i}]" for i in range(len(clips)))
        graph.append(f"{streams}concat=n={len(clips)}:v=0:a=1[audio]")
    sound_args = ["-map", "[audio]", "-c:a", "aac", "-b:a", "192k"] if audio else ["-an"]
    with new_mp4(output) as encoded:
        run_ffmpeg([
            "-copyts", *inputs, "-filter_complex", ";".join(graph), "-map", "[video]", *sound_args,
            "-c:v", "libx264", "-crf", "17", "-preset", "fast", "-movflags", "+faststart", str(encoded),
        ])


def screen_layer(duration: float) -> Path:
    return SCREEN_ASSETS / f"Clockyn-screens-{round(duration)}s.mov"


def open_screen_video(path: Path) -> MergeClip:
    if path.suffix.lower() != ".mp4" or not path.is_file():
        raise ValueError("Choose the assembled 60- or 120-second MP4.")
    clip = MergeClip.open(path)
    seconds = round(clip.duration)
    if (clip.width * 16 != clip.height * 9 or seconds not in SCREEN_CUES
            or abs(clip.duration - seconds) > 0.5 / clip.fps):
        raise ValueError(f"Choose a 9:16 portrait video exactly 60 or 120 seconds long.\n"
                         f"Selected: {clip.width} x {clip.height}, {clip.duration:.3f} seconds.")
    if not clip.has_audio:
        raise ValueError("The MP4 has no audio. Export the video with its dialogue first.")
    overlay = screen_layer(clip.duration)
    if not overlay.is_file():
        raise FileNotFoundError(f"Restore the Clockyn screen layer at:\n{overlay}")
    with av.open(str(overlay)) as layer:
        if not layer.streams.video:
            raise ValueError(f"No video in the Clockyn screen layer:\n{overlay}")
        video = layer.streams.video[0]
        codec = video.codec_context
        if (not video.duration or not video.time_base or not video.average_rate
                or video.duration * video.time_base != seconds
                or (codec.width, codec.height) != (1080, 1920)
                or not codec.format or not any(c.is_alpha for c in codec.format.components)):
            raise ValueError(f"Expected the original {seconds}-second transparent layer:\n{overlay}")
    return clip


def screen_image(display: tuple[int, int], time: float, duration: float = 120) -> Image.Image:
    with av.open(str(screen_layer(duration))) as layer:
        video = layer.streams.video[0]
        # The layer can run at a different frame rate. Use the frame already on screen.
        target = int(time * video.average_rate)
        layer.seek(int(time / video.time_base), stream=video)
        for frame in layer.decode(video):
            if frame.pts is not None and frame.pts * video.time_base * video.average_rate >= target:
                rgba = frame.reformat(width=display[0], height=display[1], format="rgba")
                return Image.fromarray(rgba.to_ndarray())
    raise ValueError("No Clockyn screen frame at this position.")


def add_screens(source: Path, output: Path) -> None:
    clip = open_screen_video(source)
    with new_mp4(output) as encoded:
        run_ffmpeg([
            "-i", str(source), "-i", str(screen_layer(clip.duration)),
            "-filter_complex", "[0:v:0]scale=1080:1920:flags=lanczos,setsar=1[base];"
            "[base][1:v:0]overlay=format=rgb,format=yuv420p[ad]",
            "-map", "[ad]", "-map", "0:a:0", "-fps_mode", "passthrough",
            "-c:v", "libx264", "-crf", "16", "-preset", "fast", "-c:a", "copy",
            "-movflags", "+faststart", str(encoded),
        ])
        result = MergeClip.open(encoded)
        if not result.has_audio or abs(result.duration - clip.duration) > 0.5 / clip.fps:
            raise ValueError("The output duration or audio check failed.")


def export_phone_screens(clip: Clip, output: Path, layers: list[ScreenLayer],
                         opacity: float, progress: Callable[[float], None] | None = None,
                         cancel: Event | None = None, effects: ScreenEffects = ScreenEffects()) -> None:
    source = MergeClip.open(clip.path)
    with new_mp4(output) as encoded:
        render_screen_replacement(clip.path, encoded, layers, opacity, progress, cancel, effects)
        result = MergeClip.open(encoded)
        if ((result.width, result.height) != (source.width, source.height)
                or abs(result.duration - source.duration) > 0.5 / source.fps
                or result.has_audio != source.has_audio):
            raise ValueError("The screen replacement export did not preserve the video's size, duration or audio.")


def export(clip: Clip, regions: list[Region], output: Path, *, ai: bool = False,
           progress: Callable[[float], None] | None = None, logo: Logo | None = None) -> None:
    if not regions and not logo:
        raise ValueError("Select a cleanup area or add a logo first.")
    with new_mp4(output) as encoded:
        if ai and regions:
            reconstruct.render(clip, regions, encoded, progress, logo)
        else:
            video = ["-map", "0:v:0", "-vf", filters(regions)]
            if logo:
                png = encoded.with_name("logo.png")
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


def screen_seconds(t: float) -> str:
    # Round down so exclusive stops never spill into the next shot.
    return f"{math.floor(t * 1_000_000) / 1_000_000:.6f}".rstrip("0").rstrip(".")


@dataclass
class PhoneRow:
    path: Path
    panel: ctk.CTkFrame
    start: ctk.CTkEntry
    end: ctk.CTkEntry
    remove: ctk.CTkButton


class Editor:
    def __init__(self, root: tk.Tk):
        self.root = root
        ctk.set_appearance_mode("dark")
        root.title("Clockyn Video Studio")
        root.minsize(920, 640)
        root.geometry(f"{min(1240, root.winfo_screenwidth()-80)}x{min(840, root.winfo_screenheight()-110)}")
        self.clip: Clip | None = None
        self.merging = False
        self.screen_mode = False
        self.phone_mode = False
        self.tracking_phone = False
        self.screen_clip: MergeClip | None = None
        self.screen_time = 0.0
        self.phone_time = 0.0
        self.phone_screen: Image.Image | None = None
        self.phone_screen_path: Path | None = None
        self.phone_points: list[tuple[float, float]] = []
        self.phone_start = 0.0
        self.phone_marking = False
        self.manual_layer: ScreenLayer | None = None
        self.auto_layers: list[ScreenLayer] = []
        self.phone_rows: list[PhoneRow] = []
        self.phone_shots: list[DeviceShot] = []
        self.protect_fingers = tk.BooleanVar(value=False)
        self.cinematic = tk.BooleanVar(value=False)
        self.phone_gaps: list[tuple[float, float]] = []
        self.gap_index = 0
        self.phone_track_task: Future[ScreenTrack] | Future[list[ScreenLayer]] | None = None
        self.phone_opacity = tk.DoubleVar(value=100)
        self.merge_clips: list[MergeClip] = []
        self.merge_index = 0
        self.edit_time = 0.0
        self.regions: list[Region] = []
        self.logo: Logo | None = None
        self.logo_path: Path | None = None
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
        self.player: Player | None = None
        self.music: Music | None = None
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
        self.project_menu = ctk.CTkOptionMenu(bar, values=["Open project", "Save project"],
                                              command=self.project_action, width=128, height=38,
                                              fg_color=BUTTON, button_color=HOVER, font=BOLD)
        self.project_menu.set("Project")
        self.project_menu.pack(side="right")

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
        self.play_button = action(timeline, "Play", self.play, width=64)
        self.play_button.configure(height=30)
        self.play_button.pack(side="left", padx=(0, 10))
        self.music_button = action(timeline, "Add music", self.choose_music, width=105)
        self.music_button.configure(height=30)
        self.music_button.pack(side="left", padx=(0, 10))
        ctk.CTkLabel(timeline, textvariable=self.clock, font=("Consolas", 14), text_color=TEXT,
                     height=22).pack(side="right", padx=(14, 0))
        self.slider = track(timeline, self.seek, variable=self.time)
        self.slider.pack(fill="x", expand=True)
        self.music_bar = ctk.CTkFrame(panel, fg_color="transparent")
        self.music_label = caption(self.music_bar, "", color=TEXT)
        self.music_label.pack(side="left")
        self.remove_music_button = action(self.music_bar, "Remove", self.remove_music, width=75)
        self.remove_music_button.configure(height=30, text_color="#ffacb7")
        self.remove_music_button.pack(side="right")
        self.music_level = caption(self.music_bar, "", color=VIOLET, font=BOLD)
        self.music_level.pack(side="right", padx=(0, 10))
        self.music_slider = track(self.music_bar, self.adjust_music, from_=1, to=100, number_of_steps=99)
        self.music_slider.pack(fill="x", expand=True, padx=12)
        self.phone_gap_bar = ctk.CTkFrame(panel, fg_color="transparent")
        self.phone_prev_gap = action(self.phone_gap_bar, "Previous gap",
                                     lambda: self.review_phone_gap(-1), width=110)
        self.phone_prev_gap.pack(side="left")
        self.phone_next_gap = action(self.phone_gap_bar, "Next gap",
                                     lambda: self.review_phone_gap(1), width=110)
        self.phone_next_gap.pack(side="right")
        self.phone_gap_button = action(self.phone_gap_bar, "Review gap", self.review_phone_gap)
        self.phone_gap_button.configure(text_color="#ffcf87", font=SMALL)
        self.phone_gap_button.pack(fill="x", expand=True, padx=6)
        self.stage = tk.Canvas(panel, highlightthickness=0, bg=STAGE, width=1, height=1)
        self.stage.pack(fill="both", expand=True, padx=2)
        self.stage.bind("<Configure>", self.resize)
        self.empty = ctk.CTkFrame(self.stage, fg_color=STAGE, bg_color=STAGE)
        self.empty.place(relx=0.5, rely=0.5, anchor="center")
        ctk.CTkLabel(self.empty, text="", image=poster()).pack(pady=(0, 12))
        self.empty_title = caption(self.empty, "Start with a video", color=TEXT, font=("Segoe UI Semibold", 24))
        self.empty_title.pack()
        self.empty_hint = caption(self.empty, "Clean up a mark, add your logo, or do both.")
        self.empty_hint.pack(pady=(5, 20))
        self.choose_button = action(self.empty, "Choose an MP4", self.open, primary=True, width=176)
        self.choose_button.pack()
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
            panel, values=["Clean up", "Logo", "Merge", "Screens", "Phone"], height=40, width=278,
            corner_radius=10, font=("Segoe UI Semibold", 11),
            fg_color=BG, unselected_color=BG, unselected_hover_color=BUTTON, selected_color="#146555",
            selected_hover_color="#197764", text_color=TEXT, command=self.change_tool)
        self.tool.pack(fill="x", padx=20)
        self.tool.set("Clean up")
        self.cleanup_panel = ctk.CTkFrame(panel, fg_color="transparent")
        self.logo_panel = ctk.CTkFrame(panel, fg_color="transparent")
        self.merge_panel = ctk.CTkFrame(panel, fg_color="transparent")
        self.screens_panel = ctk.CTkFrame(panel, fg_color="transparent")
        self.phone_panel = ctk.CTkFrame(panel, fg_color="transparent")
        self.build_cleanup_panel(self.cleanup_panel)
        self.build_logo_panel(self.logo_panel)
        self.build_merge_panel(self.merge_panel)
        self.build_screens_panel(self.screens_panel)
        self.build_phone_replace_panel(self.phone_panel)
        self.cleanup_panel.pack(fill="x", padx=20, pady=18)

    def build_phone_replace_panel(self, panel: ctk.CTkFrame) -> None:
        self.phone_method = ctk.CTkSegmentedButton(
            panel, values=["Auto", "Manual"], command=self.change_phone_method,
            selected_color="#146555", selected_hover_color="#197764", height=32)
        self.phone_method.set("Auto")
        self.phone_method.pack(fill="x")
        self.phone_auto_panel = ctk.CTkFrame(panel, fg_color="transparent")
        self.phone_manual_panel = ctk.CTkFrame(panel, fg_color="transparent")
        buttons = ctk.CTkFrame(self.phone_auto_panel, fg_color="transparent")
        buttons.pack(fill="x", pady=(8, 4))
        self.phone_add_button = action(buttons, "Add image / MP4", self.add_phone_images, width=135)
        self.phone_add_button.pack(side="left")
        self.phone_scan_button = action(buttons, "Scan shots", self.scan_phone_shots, width=132)
        self.phone_scan_button.pack(side="right")
        caption(self.phone_auto_panel, "Start / stop in seconds (stop excluded)").pack(anchor="w")
        self.phone_detect_button = action(self.phone_auto_panel, "Detect screens & preview",
                                          self.start_auto_tracking, primary=True)
        self.phone_detect_button.pack(side="bottom", fill="x", pady=(8, 6))
        self.phone_list = ctk.CTkScrollableFrame(self.phone_auto_panel, fg_color=BG, height=160)
        self.phone_list.pack(fill="both", expand=True, pady=(6, 0))
        self.build_manual_phone_panel(self.phone_manual_panel)
        self.phone_footer = ctk.CTkFrame(panel, fg_color="transparent")
        self.phone_footer.pack(side="bottom", fill="x")
        effects = ctk.CTkFrame(self.phone_footer, fg_color="transparent")
        effects.pack(fill="x", pady=5)
        self.finger_toggle = ctk.CTkCheckBox(effects, text="Protect fingers", variable=self.protect_fingers,
                                             command=self.redraw, font=SMALL, checkbox_width=18, checkbox_height=18)
        self.finger_toggle.pack(side="left")
        self.light_toggle = ctk.CTkCheckBox(effects, text="Cinematic light", variable=self.cinematic,
                                            command=self.redraw, font=SMALL, checkbox_width=18, checkbox_height=18)
        self.light_toggle.pack(side="right")
        self.phone_clear_button = action(self.phone_footer, "Clear screen setup", self.clear_phone_screen)
        self.phone_clear_button.configure(text_color="#ffacb7", height=30)
        self.phone_clear_button.pack(fill="x")
        opacity_row = ctk.CTkFrame(self.phone_footer, fg_color="transparent")
        opacity_row.pack(fill="x", pady=(6, 3))
        caption(opacity_row, "Screen opacity", color=TEXT, font=BOLD).pack(side="left")
        self.phone_opacity_label = caption(opacity_row, "100%", color=VIOLET, font=BOLD)
        self.phone_opacity_label.pack(side="right")
        self.phone_opacity_slider = track(self.phone_footer, self.change_phone_opacity, from_=65, to=100,
                                          number_of_steps=35, variable=self.phone_opacity)
        self.phone_opacity_slider.pack(fill="x")
        self.phone_auto_panel.pack(fill="both", expand=True)

    def build_manual_phone_panel(self, panel: ctk.CTkFrame) -> None:
        self.phone_image_label = caption(panel, "No image or recording selected")
        self.phone_image_label.pack(anchor="w", pady=(4, 2))
        self.phone_image_button = action(panel, "Choose image or MP4", self.choose_phone_screen)
        self.phone_image_button.configure(height=32)
        self.phone_image_button.pack(fill="x")
        caption(panel, "Inner corners clockwise from top-left.", color=TEXT).pack(anchor="w", pady=5)
        mark_row = ctk.CTkFrame(panel, fg_color="transparent")
        mark_row.pack(fill="x")
        self.phone_mark_button = action(mark_row, "Mark screen corners", self.begin_phone_marking, width=170)
        self.phone_mark_button.configure(height=32)
        self.phone_mark_button.pack(side="left")
        self.phone_points_label = caption(mark_row, "0 of 4 corners", color=MINT, font=SMALL)
        self.phone_points_label.pack(side="right")
        end_row = ctk.CTkFrame(panel, fg_color="transparent")
        end_row.pack(fill="x", pady=7)
        caption(end_row, "Stop (s), blank = end", color=TEXT).pack(side="left")
        self.phone_end_entry = ctk.CTkEntry(end_row, width=110, height=32, fg_color=BG, border_color=LINE,
                                            text_color=TEXT, font=FONT, placeholder_text="Video end")
        self.phone_end_entry.pack(side="right")
        self.phone_track_button = action(panel, "Track screen movement", self.start_phone_tracking,
                                         primary=True)
        self.phone_track_button.configure(height=34)
        self.phone_track_button.pack(fill="x")

    @property
    def phone_auto(self) -> bool:
        return self.phone_method.get() == "Auto"

    @property
    def phone_effects(self) -> ScreenEffects:
        return ScreenEffects(self.protect_fingers.get(), self.cinematic.get())

    @property
    def phone_layers(self) -> list[ScreenLayer]:
        if self.phone_auto:
            return self.auto_layers
        return [self.manual_layer] if self.manual_layer else []

    def change_phone_method(self, method: str) -> None:
        self.phone_manual_panel.pack_forget()
        self.phone_auto_panel.pack_forget()
        panel = self.phone_auto_panel if method == "Auto" else self.phone_manual_panel
        panel.pack(fill="both", expand=True)
        self.sync_controls()
        self.redraw()

    def add_phone_images(self) -> None:
        if not self.clip:
            return
        paths = filedialog.askopenfilenames(title="Choose screenshots or recordings", filetypes=SCREEN_MEDIA)
        for name in paths:
            path = Path(name)
            self.add_phone_row(path, *suggested_times(path, self.clip.duration))
        if paths:
            self.invalidate_auto()

    def add_phone_row(self, path: Path, start: str, end: str) -> None:
        panel = ctk.CTkFrame(self.phone_list, fg_color=PANEL)
        panel.pack(fill="x", pady=3)
        caption(panel, path.name, color=TEXT).pack(anchor="w", padx=6)
        entries = []
        for value in (start, end):
            variable = tk.StringVar(value=value)
            entry = ctk.CTkEntry(panel, width=74, height=28, textvariable=variable,
                                 fg_color=BG, border_color=LINE)
            entry.pack(side="left", padx=(6, 0), pady=5)
            variable.trace_add("write", self.invalidate_auto)
            entries.append(entry)
        remove = action(panel, "Remove", lambda: self.remove_phone_image(panel), width=70)
        remove.configure(height=28, font=SMALL)
        remove.pack(side="right", padx=5)
        self.phone_rows.append(PhoneRow(path, panel, entries[0], entries[1], remove))

    def scan_phone_shots(self) -> None:
        if not self.clip or self.tracking_phone or self.saving:
            return
        if self.phone_shots:
            self.review_shots()
            return
        self.begin_tracking()
        task = self.worker.submit(scan_screens, self.clip.path, self.report_progress)
        self.root.after(100, self.finish_scan, task)

    def finish_scan(self, task: Future[list[DeviceShot]]) -> None:
        if not task.done():
            self.progress_bar.set(self.progress)
            self.status.set(f"Scanning for phones and laptops: {self.progress:.1%}")
            self.root.after(100, self.finish_scan, task)
            return
        self.tracking_phone = False
        self.progress_bar.place_forget()
        if error := task.exception():
            self.status.set(f"Scan failed: {error}")
            messagebox.showerror("Scan failed", str(error))
        else:
            self.phone_shots = task.result()
            if self.phone_shots:
                self.review_shots()
            else:
                self.status.set("No clear display shots found. Try entering times or marking corners manually.")
        self.sync_controls()

    def review_shots(self) -> None:
        dialog = ctk.CTkToplevel(self.root)
        dialog.title("Device shots")
        dialog.transient(self.root)
        dialog.geometry(f"340x420+{self.root.winfo_rootx()+self.root.winfo_width()-360}+{self.root.winfo_rooty()+90}")
        dialog.grab_set()
        caption(dialog, "Select a shot to preview it. Assign a screenshot or recording to add a timing row.",
                color=TEXT).pack(padx=12, pady=10)
        shots = tk.Listbox(dialog, bg=BG, fg=TEXT, selectbackground="#146555", font=("Consolas", -14),
                           exportselection=False, highlightthickness=0)
        assigned = {(row.start.get(), row.end.get()) for row in self.phone_rows}
        for index, shot in enumerate(self.phone_shots):
            shots.insert("end", f"{'Laptop' if shot.landscape else 'Phone '}: {shot.start:7.3f} - {shot.stop:7.3f}s")
            if self.shot_times(shot) in assigned:
                shots.itemconfigure(index, foreground=MINT)

        def select(_event: tk.Event | None = None) -> None:
            if shots.curselection():
                shot = self.phone_shots[shots.curselection()[0]]
                self.show_clip((shot.start + shot.stop) / 2)

        def assign() -> None:
            if not shots.curselection():
                return
            index = shots.curselection()[0]
            path = filedialog.askopenfilename(parent=dialog, filetypes=SCREEN_MEDIA)
            if path and self.assign_shot(self.phone_shots[index], Path(path)):
                shots.itemconfigure(index, foreground=MINT)
                shots.selection_clear(0, "end")
                shots.selection_set(min(index + 1, shots.size() - 1))
                shots.see(shots.curselection()[0])
                select()

        action(dialog, "Done", dialog.destroy).pack(side="bottom", fill="x", padx=12, pady=8)
        action(dialog, "Assign image / MP4", assign, primary=True).pack(side="bottom", fill="x", padx=12)
        shots.pack(fill="both", expand=True, padx=12, pady=10)
        shots.bind("<<ListboxSelect>>", select)
        first = next((i for i, shot in enumerate(self.phone_shots) if self.shot_times(shot) not in assigned), 0)
        shots.selection_set(first)
        shots.see(first)
        select()

    @staticmethod
    def shot_times(shot: DeviceShot) -> tuple[str, str]:
        return screen_seconds(shot.start), screen_seconds(shot.stop)

    def assign_shot(self, shot: DeviceShot, path: Path) -> bool:
        try:
            image = load_screen(path)
            if (image.width > image.height) != shot.landscape:
                raise ValueError("Choose a landscape recording or image for a laptop and portrait for a phone.")
            for row in self.phone_rows:
                if row.start.get() and row.end.get():
                    if float(row.start.get()) < shot.stop - 1e-6 and float(row.end.get()) > shot.start + 1e-6:
                        raise ValueError(f"Overlaps {row.path.name}. Remove or adjust that row first.")
        except (ValueError, OSError, av.error.FFmpegError, Image.DecompressionBombError) as exc:
            messagebox.showerror("Cannot assign media", str(exc))
            return False
        self.add_phone_row(path, *self.shot_times(shot))
        self.invalidate_auto()
        return True

    def remove_phone_image(self, panel: ctk.CTkFrame) -> None:
        self.phone_rows = [row for row in self.phone_rows if row.panel is not panel]
        panel.destroy()
        self.invalidate_auto()

    def invalidate_auto(self, *_args: str) -> None:
        had_preview = bool(self.auto_layers)
        self.auto_layers = []
        self.phone_gaps.clear()
        self.gap_index = 0
        self.sync_controls()
        if had_preview:
            self.redraw()
        self.status.set("Set rough times. Detection trims and splits screenshots around gaps." if self.phone_rows
                        else "Scan shots or add images or recordings for automatic detection.")

    def start_auto_tracking(self) -> None:
        if not self.clip or self.tracking_phone or self.saving:
            return
        cues = []
        for row in self.phone_rows:
            try:
                start, end = float(row.start.get()), float(row.end.get())
                frame_range(start, end, self.clip.duration, self.clip.fps)
            except ValueError:
                messagebox.showerror("Check screen times", f"{row.path.name}: enter a start and a later "
                                     f"stop between 0 and {self.clip.duration:g} seconds.")
                return
            cues.append(ScreenCue(row.path, start, end))
        self.invalidate_auto()
        self.begin_tracking()
        self.phone_track_task = self.worker.submit(auto_track_screens, self.clip.path, cues, self.report_progress)
        self.root.after(100, self.finish_phone_tracking, self.phone_track_task)

    def apply_auto_timings(self, layers: list[ScreenLayer]) -> int:
        # Tracks are chronological, but the same image can appear in several rows in any order.
        rows = [(row.path, row.start.get(), row.end.get()) for row in self.phone_rows]
        order = sorted(range(len(rows)), key=lambda i: float(rows[i][1]))
        changes: dict[int, list[tuple[Path, str, str]]] = {}
        timed_layers = []
        for index, layer in zip(order, layers, strict=True):
            path, start, end = rows[index]
            track = layer.track
            # Keep the playback origin of recordings and retain undetected images for review.
            if path.suffix.lower() == ".mp4" or all(track.quads) or not any(track.quads):
                timed_layers.append(layer)
                continue
            changes[index] = []
            for run in track.detected_runs():
                first, stop = start, end
                if run.start_frame > track.start_frame:
                    first = screen_seconds(float(run.start_frame / run.fps))
                if run.end_frame < track.end_frame:
                    stop = screen_seconds(float((run.end_frame + 1) / run.fps))
                changes[index].append((path, first, stop))
                timed_layers.append(ScreenLayer(layer.image, run, path))
        if changes:
            self.clear_phone_rows()
            for index, row in enumerate(rows):
                for values in changes.get(index, [row]):
                    self.add_phone_row(*values)
        self.auto_layers = timed_layers
        self.phone_gaps = [gap for layer in timed_layers for gap in layer.track.missing_ranges()]
        return len(changes)

    def sync_gap_controls(self) -> None:
        if not (self.phone_mode and self.phone_auto and self.phone_gaps):
            self.phone_gap_bar.pack_forget()
            return
        if not self.phone_gap_bar.winfo_manager():
            self.phone_gap_bar.pack(side="bottom", before=self.stage, fill="x", padx=12, pady=(8, 0))
        ready = "disabled" if self.saving or self.tracking_phone else "normal"
        start, stop = self.phone_gaps[self.gap_index]
        count = len(self.phone_gaps)
        self.phone_gap_button.configure(
            text=f"Gap {self.gap_index + 1}/{count}   {start:.3f} - {stop:.3f}s", state=ready)
        self.phone_prev_gap.configure(state=ready if self.gap_index > 0 else "disabled")
        self.phone_next_gap.configure(state=ready if self.gap_index + 1 < count else "disabled")

    def review_phone_gap(self, step: int = 0) -> None:
        index = self.gap_index + step
        if not 0 <= index < len(self.phone_gaps) or self.saving or self.tracking_phone:
            return
        self.gap_index = index
        self.sync_gap_controls()
        self.show_clip(self.phone_gaps[index][0])

    def choose_phone_screen(self) -> None:
        path = filedialog.askopenfilename(title="Choose a screenshot or recording", filetypes=SCREEN_MEDIA)
        if not path:
            return
        try:
            self.phone_screen = load_screen(Path(path))
        except (OSError, ValueError, av.error.FFmpegError, Image.DecompressionBombError) as exc:
            messagebox.showerror("Cannot open screen media", str(exc))
            return
        self.phone_screen_path = Path(path)
        if self.manual_layer:
            self.manual_layer = ScreenLayer(self.phone_screen, self.manual_layer.track, self.phone_screen_path)
        self.phone_image_label.configure(text=self.short_name(Path(path)))
        self.sync_controls()
        self.redraw()

    def begin_phone_marking(self) -> None:
        if self.phone_marking:
            self.phone_marking = False
            self.phone_mark_button.configure(text="Mark screen corners")
            self.status.set("Corner marking cancelled.")
            self.redraw()
            return
        if not self.clip or not self.phone_screen or self.saving or self.tracking_phone:
            return
        self.phone_start = math.floor(self.time.get() * self.clip.fps + 1e-6) / self.clip.fps
        self.phone_points.clear()
        self.manual_layer = None
        self.phone_marking = True
        self.phone_mark_button.configure(text="Cancel corner marking")
        self.phone_points_label.configure(text="0 of 4 corners")
        self.status.set("Click top-left, top-right, bottom-right, then bottom-left of the display.")
        self.sync_controls()
        self.redraw()

    def start_phone_tracking(self) -> None:
        if not self.clip or not self.phone_screen or len(self.phone_points) != 4 or self.tracking_phone:
            return
        try:
            points = validate_corners(self.phone_points, self.clip.width, self.clip.height)
            end_text = self.phone_end_entry.get().strip()
            end = float(end_text) if end_text else self.clip.duration
            frame_range(self.phone_start, end, self.clip.duration, self.clip.fps)
        except ValueError as exc:
            messagebox.showerror("Cannot track screen", str(exc))
            return
        self.phone_marking = False
        self.manual_layer = None
        self.begin_tracking()
        self.phone_track_task = self.worker.submit(
            track_screen, self.clip.path, points, self.phone_start, end, self.report_progress,
        )
        self.root.after(100, self.finish_phone_tracking, self.phone_track_task)

    def begin_tracking(self) -> None:
        self.cancel_preview()
        self.tracking_phone = True
        self.cancel.clear()
        self.progress = 0.0
        self.progress_bar.place(relx=0, rely=1, relwidth=1, anchor="sw")
        self.progress_bar.configure(mode="determinate")
        self.progress_bar.set(0)
        self.status.set("Tracking the phone display. Keep this window open...")
        self.sync_controls()

    def finish_phone_tracking(self, task: Future[ScreenTrack] | Future[list[ScreenLayer]]) -> None:
        if task is not self.phone_track_task:
            return
        if not task.done():
            self.progress_bar.set(self.progress)
            self.status.set(f"Tracking the phone display: {self.progress:.1%}. Keep this window open...")
            self.root.after(100, self.finish_phone_tracking, task)
            return
        self.phone_track_task = None
        self.tracking_phone = False
        self.progress_bar.place_forget()
        adjusted = 0
        if error := task.exception():
            messagebox.showerror("Screen tracking failed", str(error))
        else:
            result = task.result()
            if isinstance(result, ScreenTrack):
                assert self.phone_screen is not None
                self.manual_layer = ScreenLayer(self.phone_screen, result, self.phone_screen_path)
            else:
                adjusted = self.apply_auto_timings(result)
        self.sync_controls()
        if error:
            self.redraw()
            self.status.set(f"Screen tracking failed: {error}")
            return
        notice = f"Auto-timed {adjusted} screenshot{'s' if adjusted != 1 else ''}." if adjusted else ""
        if self.phone_auto and self.phone_gaps:
            self.review_phone_gap()
            count = len(self.phone_gaps)
            total = sum(stop - start for start, stop in self.phone_gaps)
            navigation = ("Use Previous gap and Next gap above the timeline." if count > 1 else
                          "Click the gap time above the timeline to return here after scrubbing.")
            messagebox.showwarning(
                "Review screen detection",
                (notice + "\n\n" if notice else "") +
                f"Studio couldn't identify a clear display in {count} {'gap' if count == 1 else 'gaps'} "
                f"({total:.3f} seconds total). These frames keep the original video.\n\n"
                "MP4s and screenshots with no detected display keep their original times.\n\n"
                f"The preview is at the first gap. {navigation} Try Manual if the display is visible.",
                parent=self.root)
        else:
            track = self.phone_layers[0].track
            self.show_clip(float(track.start_frame / track.fps))
            if notice:
                self.summary.configure(text=notice)

    def clear_phone_screen(self) -> None:
        if self.saving or self.tracking_phone:
            return
        if self.phone_auto:
            self.clear_phone_rows()
        else:
            self.reset_phone_screen(clear_image=True)
        self.sync_controls()
        self.redraw()

    def clear_phone_rows(self) -> None:
        for row in self.phone_rows:
            row.panel.destroy()
        self.phone_rows.clear()
        self.auto_layers = []
        self.phone_gaps.clear()
        self.gap_index = 0

    def reset_phone_screen(self, *, clear_image: bool = False) -> None:
        self.phone_points.clear()
        self.manual_layer = None
        self.phone_marking = False
        self.phone_start = 0.0
        self.phone_points_label.configure(text="0 of 4 corners")
        self.phone_mark_button.configure(text="Mark screen corners")
        self.phone_end_entry.delete(0, "end")
        if clear_image:
            self.phone_screen = None
            self.phone_screen_path = None
            self.phone_image_label.configure(text="No image or recording selected")
        self.phone_opacity_slider.set(100)
        self.phone_opacity_label.configure(text="100%")

    def change_phone_opacity(self, value: float) -> None:
        self.phone_opacity_label.configure(text=f"{value:.0f}%")
        if self.phone_mode and self.phone_layers:
            self.redraw()

    def build_screens_panel(self, panel: ctk.CTkFrame) -> None:
        title = ctk.CTkFrame(panel, fg_color="transparent")
        title.pack(fill="x")
        caption(title, "Clockyn screens", color=TEXT, font=("Segoe UI Semibold", 17)).pack(side="left")
        self.screens_info = ctk.CTkButton(title, text="i", width=30, height=30, corner_radius=15,
                                         border_spacing=0, cursor="hand2",
                                         font=("Georgia", 17, "bold"), fg_color=BUTTON, hover_color=HOVER,
                                         text_color=MINT, command=self.screens_help)
        self.screens_info.grid_propagate(False)
        self.screens_info.pack(side="right")
        caption(panel, "The video length selects the matching Clockyn screens and download card.").pack(
            anchor="w", pady=(6, 14))
        card = ctk.CTkFrame(panel, fg_color="#222b3d", corner_radius=12)
        card.pack(fill="x")
        caption(card, "Merged MP4   /   9:16 portrait", font=BOLD, color=TEXT).pack(
            anchor="w", padx=12, pady=(10, 2))
        caption(card, "60 or 120 seconds with audio", color=MINT).pack(anchor="w", padx=12, pady=(0, 10))
        caption(panel, "Jump to a preview", color=TEXT, font=BOLD).pack(anchor="w", pady=(16, 6))
        self.cue_buttons = []
        for index, label in enumerate(("First screen", "Agent reply", "Download card")):
            button = action(panel, label, lambda i=index: self.jump_to_screen(i))
            button.configure(anchor="w", height=32)
            button.pack(fill="x", pady=(0, 6))
            self.cue_buttons.append(button)
        caption(panel, "Exports a new 1080 x 1920 MP4 with the original audio.").pack(anchor="w", pady=(6, 0))

    def screens_help(self) -> None:
        messagebox.showinfo(
            "How to add Clockyn screens",
            "1. Finish any cleanup or logo edits and export them first. Use Merge to save your clips "
            "as one portrait (9:16) MP4 with audio.\n\n"
            "2. In Screens, click Open MP4. The duration selects the ad automatically:\n"
            "60 seconds (4 x 15 s): first screen at 00:09.\n"
            "120 seconds: first screen at 00:18.\n\n"
            "3. Scrub or jump to a preview. Check the dialogue matches the selected ad. "
            "The screens use fixed times, not speech detection. Do not add the MOV to Merge.\n\n"
            "4. Click Add screens and choose a new MP4 filename. Your original video stays untouched.",
            parent=self.root)

    def jump_to_screen(self, index: int) -> None:
        if not self.screen_clip:
            return
        seconds, _ = SCREEN_CUES[round(self.screen_clip.duration)][index]
        self.show_clip(seconds)

    def build_merge_panel(self, panel: ctk.CTkFrame) -> None:
        title = ctk.CTkFrame(panel, fg_color="transparent")
        title.pack(fill="x")
        caption(title, "Merge videos", color=TEXT, font=("Segoe UI Semibold", 17)).pack(side="left")
        self.clear_button = ctk.CTkButton(title, text="Clear all", width=72, height=26, fg_color="transparent",
                                         hover_color=BUTTON, text_color=MUTED, command=self.clear_clips)
        self.clear_button.pack(side="right")
        caption(panel, "Select a clip to preview its next join.").pack(anchor="w", pady=(4, 8))
        self.merge_format = caption(panel, "Output: MP4", color=MINT, font=BOLD)
        self.merge_format.pack(side="bottom", anchor="w", pady=(10, 0))
        self.join_button = action(panel, "Preview join", self.preview_join)
        self.join_button.configure(height=34)
        self.join_button.pack(side="bottom", fill="x", pady=(8, 0))
        self.transition_menu = ctk.CTkOptionMenu(
            panel, values=list(TRANSITIONS), height=34, corner_radius=10, font=BOLD,
            fg_color=BG, button_color=BUTTON, button_hover_color=HOVER, text_color=TEXT,
            dropdown_fg_color=PANEL, dropdown_hover_color=HOVER, dropdown_text_color=TEXT,
            command=lambda _: self.redraw())
        self.transition_menu.pack(side="bottom", fill="x")
        caption(panel, "Transition for all joins", color=TEXT, font=BOLD).pack(
            side="bottom", anchor="w", pady=(10, 4))
        row = ctk.CTkFrame(panel, fg_color="transparent")
        row.pack(side="bottom", fill="x", pady=(10, 0))
        self.up_button = action(row, "Move up", lambda: self.move_clip(-1), width=84)
        self.up_button.pack(side="left")
        self.down_button = action(row, "Move down", lambda: self.move_clip(1), width=96)
        self.down_button.pack(side="left", padx=7)
        self.remove_clip_button = action(row, "Remove", self.remove_clip, width=82)
        self.remove_clip_button.configure(text_color="#ffacb7")
        self.remove_clip_button.pack(side="right")
        box = ctk.CTkFrame(panel, fg_color=BG, corner_radius=12)
        box.pack(fill="both", expand=True)
        self.clip_list = tk.Listbox(box, height=3, width=1, bg=BG, fg=TEXT, font=("Consolas", -14),
                                    highlightthickness=0, borderwidth=0, activestyle="none", exportselection=False,
                                    selectbackground="#146555", selectforeground=TEXT, selectborderwidth=1)
        scroll = ctk.CTkScrollbar(box, command=self.clip_list.yview, width=12)
        scroll.pack(side="right", fill="y", pady=8, padx=(0, 4))
        self.clip_list.configure(yscrollcommand=scroll.set)
        self.clip_list.pack(fill="both", expand=True, padx=(8, 0), pady=8)
        self.clip_list.bind("<<ListboxSelect>>", self.select_clip)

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

    def project_action(self, action_name: str) -> None:
        self.project_menu.set("Project")
        types = [("Clockyn Studio project", "*.clockyn")]
        try:
            if action_name == "Save project":
                name = filedialog.asksaveasfilename(filetypes=types, defaultextension=".clockyn")
                if name:
                    save_project(self, Path(name))
                    self.status.set(f"Saved {Path(name).name}. Keep the linked media in place.")
            else:
                name = filedialog.askopenfilename(filetypes=types)
                if name:
                    if (self.clip or self.screen_clip or self.merge_clips or self.music) and not messagebox.askyesno(
                            "Open project?", "Replace current edits with the saved project?", parent=self.root):
                        return
                    self.restore_project(Path(name))
                    self.status.set(f"Opened {Path(name).name}.")
        except (OSError, ValueError, RuntimeError, KeyError, TypeError, IndexError, StopIteration,
                ArithmeticError, av.error.FFmpegError, Image.DecompressionBombError) as exc:
            messagebox.showerror(f"{action_name} failed", str(exc) or "Invalid project or unreadable media.")

    def restore_project(self, path: Path) -> None:
        # Resolve and validate every tool before discarding the current session.
        data = read_project(path)
        phone, cleanup, logo, merge_data = (data[key] for key in ("phone", "cleanup", "logo", "merge"))
        sound = data.get("music")
        music = Music.open(Path(sound["file"]), sound["volume"]) if sound is not None else None
        clip = MergeClip.open(Path(data["source"])) if data["source"] else None
        screen = open_screen_video(Path(data["screens"])) if data["screens"] else None
        clips = [MergeClip.open(Path(name)) for name in merge_data["clips"]]
        index, transition = merge_data["selected"], merge_data["transition"]
        if (not isinstance(index, int) or not 0 <= index < max(1, len(clips)) or transition not in TRANSITIONS):
            raise ValueError("Invalid merge order or transition.")
        regions = [Region(**item) for item in cleanup["regions"]]
        shots = [DeviceShot(**item) for item in phone["shots"]]
        points = [(float(x), float(y)) for x, y in phone["points"]]
        manual_path = Path(phone["manual"]) if phone["manual"] else None
        manual_image = load_screen(manual_path) if manual_path else None
        logo_path = Path(logo["file"]) if logo["file"] else None
        logo_image = load_image(logo_path) if logo_path else None
        brand = manual = None
        layers = []
        if not clip and (regions or shots or manual_path or logo_path or points or phone["rows"]
                         or phone["tracks"] or phone["track"] is not None):
            raise ValueError("Missing source for saved edits.")
        if clip:
            for r in regions:
                if (not all(isinstance(n, int) for n in (r.x, r.y, r.width, r.height))
                        or min(r.x, r.y) < 1 or min(r.width, r.height) < 4
                        or r.x + r.width >= clip.width or r.y + r.height >= clip.height
                        or not 0 <= r.start < (clip.duration if r.end is None else r.end) <= clip.duration):
                    raise ValueError("Invalid cleanup area.")
            if logo_image:
                brand = Logo.place(logo_image, (clip.width, clip.height), logo["center"], logo["size"], logo["opacity"])
            if (len(points) > 4 or any(not (0 <= x < clip.width and 0 <= y < clip.height) for x, y in points)
                    or not 0 <= phone["start"] <= clip.duration):
                raise ValueError("Invalid manual screen points or start.")
            for shot in shots:
                if not isinstance(shot.landscape, bool):
                    raise ValueError("Invalid device shot orientation.")
                frame_range(shot.start, shot.stop, clip.duration, clip.fps)
            if phone["track"] is not None:
                if manual_image is None:
                    raise ValueError("Missing manual replacement media.")
                manual = ScreenLayer(manual_image, read_track(phone["track"], clip), manual_path)
            if phone["tracks"]:
                rows = sorted(phone["rows"], key=lambda row: float(row[1]))
                for (name, start, end), saved in zip(rows, phone["tracks"], strict=True):
                    track = read_track(saved, clip)
                    if layers and track.start_frame <= layers[-1].track.end_frame:
                        raise ValueError("Saved screen tracks overlap.")
                    if (track.start_frame, track.end_frame + 1) != frame_range(
                            float(start), float(end), clip.duration, clip.fps):
                        raise ValueError("Screen times do not match the saved track.")
                    layers.append(ScreenLayer(load_screen(Path(name)), track, Path(name)))

        self.cancel_preview()
        self.clear_phone_rows()
        self.reset_phone_screen(clear_image=True)
        self.reset_logo()
        self.music = music
        self.clip, self.screen_clip = clip, screen
        self.regions, self.merge_clips, self.merge_index = regions, clips, index
        self.transition_menu.set(transition)
        self.ai.set(cleanup["ai"])
        self.show_result.set(cleanup["preview"])
        for entry, value in ((self.start, cleanup["start"]), (self.end, cleanup["end"]),
                             (self.phone_end_entry, phone["end"])):
            entry.configure(state="normal")
            entry.delete(0, "end")
            entry.insert(0, value)
        if brand and logo_path:
            self.logo, self.logo_source, self.logo_path = brand, logo_image, logo_path
            self.logo_label.configure(text=self.short_name(logo_path))
            self.load_button.configure(text="Replace image")
            self.size_slider.set(logo["size"])
            self.opacity_slider.set(logo["opacity"])
            self.size_label.configure(text=f"{logo['size']:.0f}%")
            self.opacity_label.configure(text=f"{logo['opacity']:.0f}%")
        for name, start, end in phone["rows"]:
            self.add_phone_row(Path(name), start, end)
        self.phone_shots, self.auto_layers = shots, layers
        self.phone_gaps = [gap for layer in layers for gap in layer.track.missing_ranges()]
        self.phone_screen_path, self.phone_screen, self.manual_layer = manual_path, manual_image, manual
        self.phone_points, self.phone_start, self.phone_marking = points, phone["start"], phone["marking"]
        self.phone_points_label.configure(text=f"{len(points)} of 4 corners")
        self.phone_mark_button.configure(text="Cancel corner marking" if self.phone_marking else "Mark screen corners")
        if manual_path:
            self.phone_image_label.configure(text=self.short_name(manual_path))
        self.protect_fingers.set(phone["fingers"])
        self.cinematic.set(phone["cinematic"])
        self.phone_opacity_slider.set(phone["opacity"])
        self.phone_opacity_label.configure(text=f"{phone['opacity']:.0f}%")
        self.phone_method.set(phone["method"])
        self.phone_auto_panel.pack_forget()
        self.phone_manual_panel.pack_forget()
        panel = self.phone_auto_panel if self.phone_auto else self.phone_manual_panel
        panel.pack(fill="both", expand=True)
        self.refresh_clips()
        self.tool.set(data["tool"])
        self.change_tool(data["tool"])
        self.edit_time, self.screen_time, self.phone_time, position = data["positions"]
        self.sync_controls()
        self.show_clip(position)

    def choose_music(self) -> None:
        path = filedialog.askopenfilename(title="Choose background music",
                                         filetypes=[("Audio files", " ".join(f"*.{ext}" for ext in MUSIC_TYPES))])
        if not path:
            return
        try:
            self.music = Music.open(Path(path), self.music.volume) if self.music else Music.open(Path(path))
        except (OSError, ValueError, RuntimeError, av.error.FFmpegError) as exc:
            messagebox.showerror("Cannot open music", str(exc), parent=self.root)
            return
        self.sync_controls()
        self.status.set("Background music applies to all tools. Click Play to check the mix.")

    def adjust_music(self, value: float) -> None:
        if self.music:
            self.music = Music(self.music.path, round(value))
            self.music_level.configure(text=f"{self.music.volume}%")

    def remove_music(self) -> None:
        self.music = None
        self.sync_controls()
        self.status.set("Background music removed. The original audio is unchanged.")

    def open(self) -> None:
        if self.merging:
            self.add_clips()
            return
        path = filedialog.askopenfilename(filetypes=[("MP4 video", "*.mp4")])
        if not path:
            return
        try:
            if self.screen_mode:
                self.screen_clip = open_screen_video(Path(path))
            else:
                # The same source can switch to Phone. Use the scanner's exact video timing.
                clip = MergeClip.open(Path(path))
                if not self.phone_mode and min(clip.width, clip.height) < 8:
                    raise ValueError("Cannot determine the video size, duration or frame rate.")
                self.clip = clip
        except (OSError, ValueError, RuntimeError, StopIteration, av.error.FFmpegError) as exc:
            messagebox.showerror("Cannot open video", str(exc) or "No video stream found.")
            return
        if self.screen_mode:
            self.sync_controls()
            self.jump_to_screen(0)
            return
        self.regions.clear()
        self.reset_logo()
        self.clear_phone_rows()
        self.phone_shots.clear()
        self.protect_fingers.set(False)
        self.cinematic.set(False)
        self.reset_phone_screen(clear_image=True)
        self.sync_controls()
        self.origin = None
        self.start.delete(0, "end")
        self.start.insert(0, "0")
        self.end.delete(0, "end")
        self.show_result.set(False)
        self.show_clip()

    @property
    def editing(self) -> bool:
        return not (self.merging or self.screen_mode or self.phone_mode)

    @property
    def current_clip(self) -> Clip | None:
        if self.screen_mode:
            return self.screen_clip
        if self.merging:
            return self.merge_clips[self.merge_index] if self.merge_clips else None
        return self.clip

    def show_clip(self, position: float = 0) -> None:
        self.cancel_preview()
        clip = self.current_clip
        if not clip:
            self.root.title("Clockyn Video Studio")
            self.file_label.configure(text="Video preview")
            self.metadata.configure(text="")
            self.slider.set(0)
            self.clock.set("0.00 / 0.00 s")
            self.canvas.delete("all")
            self.canvas.place_configure(width=1, height=1)
            self.empty.place(relx=0.5, rely=0.5, anchor="center")
            self.status.set("Add at least two MP4s. Your original files stay untouched." if self.merging
                            else "Local processing. Your original video stays untouched.")
            return
        self.empty.place_forget()
        self.root.title(f"Clockyn Video Studio | {clip.path.name}")
        prefix = f"Clip {self.merge_index + 1}   /   " if self.merging else ""
        self.file_label.configure(text=prefix + self.short_name(clip.path))
        self.metadata.configure(text=f"{clip.width} x {clip.height}  /  {clip.fps:g} fps")
        self.slider.configure(to=max(0.001, clip.duration - 1 / clip.fps))
        self.slider.set(position)
        self.fit_stage()

    def add_clips(self) -> None:
        paths = filedialog.askopenfilenames(title="Add videos to merge", filetypes=[("MP4 videos", "*.mp4")])
        if not paths:
            return
        added = []
        for path in paths:
            try:
                added.append(MergeClip.open(Path(path)))
            except (OSError, ValueError, RuntimeError, StopIteration, av.error.FFmpegError) as exc:
                messagebox.showerror("No clips added", f"{Path(path).name}: {str(exc) or 'No video frames found.'}")
                return
        self.merge_index = len(self.merge_clips)
        self.merge_clips.extend(added)
        self.refresh_clips()

    def refresh_clips(self) -> None:
        self.clip_list.delete(0, "end")
        for i, clip in enumerate(self.merge_clips, 1):
            name = clip.path.stem
            if len(name) > 17:
                name = f"{name[:7]}...{name[-7:]}"
            self.clip_list.insert("end", f"{i:02}  {name:<17}  {clip.duration:5.1f}s")
        if self.merge_clips:
            self.clip_list.selection_set(self.merge_index)
            self.clip_list.activate(self.merge_index)
            self.clip_list.see(self.merge_index)
        self.sync_controls()
        self.show_clip()

    def select_clip(self, _event: tk.Event) -> None:
        selected = self.clip_list.curselection()
        if selected and not self.saving and selected[0] != self.merge_index:
            self.merge_index = selected[0]
            self.sync_controls()
            self.show_clip()

    def move_clip(self, offset: int) -> None:
        target = self.merge_index + offset
        if 0 <= target < len(self.merge_clips):
            self.merge_clips.insert(target, self.merge_clips.pop(self.merge_index))
            self.merge_index = target
            self.refresh_clips()

    def remove_clip(self) -> None:
        self.merge_clips.pop(self.merge_index)
        self.merge_index = min(self.merge_index, max(0, len(self.merge_clips) - 1))
        self.refresh_clips()

    def clear_clips(self) -> None:
        self.merge_clips.clear()
        self.merge_index = 0
        self.refresh_clips()

    @property
    def join_index(self) -> int:
        return min(self.merge_index, len(self.merge_clips) - 2)

    def preview_join(self) -> None:
        if self.saving or len(self.merge_clips) < 2:
            return
        self.cancel_preview()
        index = self.join_index
        first = self.merge_clips[0]
        rate = Fraction(first.fps).limit_denominator(1001)
        width, height = first.output_size
        scale = min(1, 640 / max(width, height))
        size = max(2, 2 * round(width * scale / 2)), max(2, 2 * round(height * scale / 2))
        self.status.set("Preparing a silent preview of this join...")
        self.preview_task = self.worker.submit(join_preview, self.merge_clips[index:index+2],
                                               size, rate, self.transition_menu.get())
        self.pending = self.root.after(50, self.play_join, size)

    def play_join(self, size: tuple[int, int], start: float | None = None) -> None:
        task = self.preview_task
        if not task:
            return
        if not task.done():
            self.pending = self.root.after(50, self.play_join, size)
            return
        if error := task.exception():
            self.cancel_preview()
            self.status.set(f"Join preview failed: {error}")
            return
        if start is None:
            start = monotonic()
            self.status.set(f"{self.transition_menu.get()} preview (silent). Export keeps the original timing.")
            self.clock.set(f"Join {self.join_index+1} to {self.join_index+2}")
        data = task.result()
        step = size[0] * size[1] * 3
        frame = int((monotonic() - start) * PREVIEW_FPS)
        if frame * step >= len(data):
            self.redraw()
            return
        image = Image.frombytes("RGB", size, data[frame*step:(frame+1)*step])
        self.canvas.delete("all")
        self.join_photo = ImageTk.PhotoImage(image.resize(self.display, Image.Resampling.BILINEAR))
        self.canvas.create_image(0, 0, anchor="nw", image=self.join_photo)
        delay = max(1, round((start + (frame+1) / PREVIEW_FPS - monotonic()) * 1000))
        self.pending = self.root.after(delay, self.play_join, size, start)

    @staticmethod
    def short_name(path: Path) -> str:
        return path.name if len(path.name) <= 23 else path.stem[:16] + "..." + path.suffix

    def resize(self, _event: tk.Event) -> None:
        if self.resize_job:
            self.root.after_cancel(self.resize_job)
        self.resize_job = self.root.after(180, self.fit_stage)

    def fit_stage(self) -> None:
        self.resize_job = None
        clip = self.current_clip
        if not clip or self.saving:
            return
        if self.merging:
            width, height = self.merge_clips[0].output_size
        else:
            width, height = clip.width, clip.height
        w, h = self.stage.winfo_width(), self.stage.winfo_height()
        ratio = min(max(1, w - 24) / width, max(1, h - 24) / height)
        self.display = max(1, round(width * ratio)), max(1, round(height * ratio))
        self.canvas.place_configure(width=self.display[0], height=self.display[1])
        self.logo_photo = None
        self.redraw()

    def sync_controls(self) -> None:
        state = "disabled" if self.saving or self.tracking_phone else "normal"
        self.project_menu.configure(state=state)
        self.play_button.configure(state=state if self.current_clip else "disabled")
        self.music_button.configure(state=state if self.current_clip else "disabled",
                                    text="Change music" if self.music else "Add music")
        if self.music:
            self.music_label.configure(text=f"Music: {self.short_name(self.music.path)}")
            self.music_slider.set(self.music.volume)
            self.music_slider.configure(state=state)
            self.music_level.configure(text=f"{self.music.volume}%")
            self.remove_music_button.configure(state=state)
            if not self.music_bar.winfo_manager():
                self.music_bar.pack(side="bottom", before=self.stage, fill="x", padx=18, pady=(8, 0))
        else:
            self.music_bar.pack_forget()
        self.sync_gap_controls()
        self.open_button.configure(state=state, text="Add MP4s" if self.merging else "Open MP4")
        self.tool.configure(state=state)
        self.slider.configure(state=state if self.current_clip else "disabled")
        if self.screen_mode:
            screen_state = state if self.screen_clip else "disabled"
            duration = round(self.screen_clip.duration) if self.screen_clip else None
            for index, button in enumerate(self.cue_buttons):
                if duration:
                    seconds, label = SCREEN_CUES[duration][index]
                    button.configure(text=f"{seconds // 60:02}:{seconds % 60:02}    {label}")
                button.configure(state=screen_state)
            self.save_button.configure(text="Add screens", state=screen_state)
            self.summary.configure(text=f"Clockyn  /  {duration} s" if duration else "Clockyn  /  60 or 120 s")
            return
        if self.phone_mode:
            ready = state if self.clip else "disabled"
            self.phone_method.configure(state=state)
            self.phone_add_button.configure(state=ready)
            self.phone_scan_button.configure(state=ready, text="Review shots" if self.phone_shots else "Scan shots")
            self.finger_toggle.configure(state=ready)
            self.light_toggle.configure(state=ready)
            self.phone_detect_button.configure(state=ready if self.phone_rows else "disabled")
            for row in self.phone_rows:
                for widget in (row.start, row.end, row.remove):
                    widget.configure(state=ready)
            self.phone_image_button.configure(state=ready)
            self.phone_mark_button.configure(state=ready if self.phone_screen else "disabled")
            self.phone_track_button.configure(
                state=ready if self.phone_screen and len(self.phone_points) == 4 else "disabled")
            configured = bool(self.phone_rows) if self.phone_auto else self.phone_screen is not None
            self.phone_clear_button.configure(state=ready if configured else "disabled")
            self.phone_opacity_slider.configure(state=ready if configured else "disabled")
            self.phone_end_entry.configure(state=ready)
            detected = any(any(layer.track.quads) for layer in self.phone_layers)
            self.save_button.configure(
                text="Export screen replacement", state=ready if detected else "disabled",
            )
            if self.phone_auto and self.phone_gaps:
                self.summary.configure(text=f"Untracked: {sum(b - a for a, b in self.phone_gaps):.3f}s")
            else:
                self.summary.configure(text="Phone screen  /  tracked" if detected else "Phone screen  /  setup")
            return
        if self.merging:
            count = len(self.merge_clips)
            total = sum(clip.duration for clip in self.merge_clips)
            self.summary.configure(text=f"{count} {'clip' if count == 1 else 'clips'}  /  {total:.2f} s")
            if count:
                first = self.merge_clips[0]
                width, height = first.output_size
                self.merge_format.configure(text=f"MP4   /   {width} x {height}   /   {first.fps:g} fps")
            else:
                self.merge_format.configure(text="Output: MP4")
            self.clip_list.configure(state=state)
            self.up_button.configure(state=state if self.merge_index > 0 else "disabled")
            self.down_button.configure(state=state if self.merge_index + 1 < count else "disabled")
            self.remove_clip_button.configure(state=state if count else "disabled")
            self.clear_button.configure(state=state if count else "disabled")
            ready = state if count >= 2 else "disabled"
            self.transition_menu.configure(state=state)
            pair = f"  {self.join_index+1} to {self.join_index+2}" if count >= 2 else ""
            self.join_button.configure(text=f"Preview join{pair}", state=ready)
            self.save_button.configure(text="Merge MP4", state=ready)
            return
        enabled = self.clip is not None and not self.saving
        count = len(self.regions)
        areas = f"{count} cleanup {'box' if count == 1 else 'boxes'}"
        self.box_label.configure(text=areas if count else "No boxes yet")
        layers = ([areas] if count else []) + (["Logo"] if self.logo else [])
        if self.music:
            layers.append("Music")
        self.summary.configure(text="  +  ".join(layers) or "No edits")
        for widget in (self.ai_toggle, self.preview_toggle, self.start, self.end,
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
        panels = {"Clean up": self.cleanup_panel, "Logo": self.logo_panel, "Merge": self.merge_panel,
                  "Screens": self.screens_panel, "Phone": self.phone_panel}
        for panel in panels.values():
            panel.pack_forget()
        was_editing = self.editing
        if was_editing:
            self.edit_time = self.time.get()
        elif self.screen_mode:
            self.screen_time = self.time.get()
        elif self.phone_mode:
            self.phone_time = self.time.get()
        self.merging = name == "Merge"
        self.screen_mode = name == "Screens"
        self.phone_mode = name == "Phone"
        expand = self.merging or self.phone_mode
        panels[name].pack(fill="both" if expand else "x", expand=expand, padx=20, pady=18)
        self.canvas.configure(cursor="fleur" if name == "Logo" else "crosshair")
        if was_editing and self.editing:
            self.draw_logo()
            self.hint()
            return
        if self.editing:
            self.preview_toggle.pack(side="right", before=self.file_label)
            self.canvas.configure(bg=STAGE)
            title, hint = "Start with a video", "Clean up a mark, add your logo, or do both."
            position = self.edit_time
        else:
            self.preview_toggle.pack_forget()
            self.canvas.configure(cursor="arrow", bg="black")
            if self.screen_mode:
                title, hint = "Add Clockyn screens", "Choose a 60- or 120-second portrait ad."
                position = self.screen_time
            elif self.phone_mode:
                title, hint = "Replace the phone display", "Choose a phone-use clip and real app screen."
                position = (self.edit_time if was_editing else self.phone_time) if self.clip else 0
                self.phone_time = position
            else:
                title, hint = "Merge your videos", "Choose two or more MP4s to combine."
                position = 0
        self.empty_title.configure(text=title)
        self.empty_hint.configure(text=hint)
        self.choose_button.configure(text="Add MP4s" if self.merging else "Choose an MP4")
        self.sync_controls()
        self.show_clip(position)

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
        self.logo_path = path
        self.logo_label.configure(text=self.short_name(path))
        self.load_button.configure(text="Replace image")
        self.resize_logo()
        self.sync_controls()
        self.hint()

    def reset_logo(self) -> None:
        self.logo = None
        self.logo_path = None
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
        if not self.editing or not self.logo or not self.clip:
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

    def draw_phone_points(self) -> None:
        if not self.phone_mode or self.phone_auto or not self.clip or not self.phone_points:
            return
        if not self.phone_marking and self.manual_layer:
            return
        sx, sy = self.display[0] / self.clip.width, self.display[1] / self.clip.height
        points = [(x * sx, y * sy) for x, y in self.phone_points]
        if len(points) > 1:
            path = points + ([points[0]] if len(points) == 4 else [])
            self.canvas.create_line(*[coordinate for point in path for coordinate in point],
                                    fill=MINT, width=2, dash=(5, 3), tags="phone-points")
        for index, (x, y) in enumerate(points, 1):
            self.canvas.create_oval(x-7, y-7, x+7, y+7, fill=MINT, outline=BG,
                                    width=2, tags="phone-points")
            self.canvas.create_text(x+12, y-12, text=str(index), fill=TEXT,
                                    font=("Segoe UI Semibold", 12), tags="phone-points")

    def seek(self, value: float) -> None:
        clip = self.current_clip
        if clip:
            self.clock.set(f"{float(value):.2f} / {clip.duration:g} s")
            if self.pending:
                self.root.after_cancel(self.pending)
            self.pending = self.root.after(140, self.redraw)

    def cancel_preview(self) -> None:
        if self.pending:
            self.root.after_cancel(self.pending)
            self.pending = None
        if self.preview_task:
            self.preview_task.cancel()
            self.preview_task = None

    def redraw(self) -> None:
        self.cancel_preview()
        clip = self.current_clip
        if not clip or self.saving:
            return
        self.canvas.delete("all")
        current = self.time.get()
        self.clock.set(f"{current:.2f} / {clip.duration:g} s")
        edits = self.editing and self.show_result.get()
        ai_preview = self.ai.get() and edits and bool(self.regions)
        quick = self.regions if edits and not self.ai.get() else []
        size = self.display
        if self.merging:
            scale = min(size[0] / clip.width, size[1] / clip.height)
            size = max(1, round(clip.width * scale)), max(1, round(clip.height * scale))
        active_layer = None
        corners = None
        if self.phone_mode:
            number = math.floor(current * clip.fps + 1e-6)
            current = number / clip.fps
            for layer in self.phone_layers:
                if layer.track.start_frame <= number <= layer.track.end_frame:
                    active_layer = layer
                    corners = layer.track.corners_at(number)
                    break
        try:
            if active_layer and corners is not None:
                data = reconstruct.preview(clip, (clip.width, clip.height), current, [])
                base = Image.open(BytesIO(data)).convert("RGB")
                with closing(ScreenRenderer([active_layer], self.phone_opacity.get() / 100,
                                            self.phone_effects)) as renderer:
                    composite = renderer.render(np.asarray(base), number)
                self.photo = ImageTk.PhotoImage(Image.fromarray(composite).resize(size, Image.Resampling.LANCZOS))
            else:
                data = (preview if quick else reconstruct.preview)(clip, size, current, quick)
                self.photo = tk.PhotoImage(data=data)
            if self.screen_mode:
                self.screen_photo = ImageTk.PhotoImage(screen_image(size, current, clip.duration))
        except (OSError, RuntimeError, ValueError, av.error.FFmpegError, tk.TclError) as exc:
            self.status.set(f"Preview failed: {exc}")
            return
        self.canvas.create_image((self.display[0] - size[0]) // 2, (self.display[1] - size[1]) // 2,
                                 anchor="nw", image=self.photo)
        if self.screen_mode:
            self.canvas.create_image(0, 0, anchor="nw", image=self.screen_photo)
            self.status.set("Previewing the timed screens. Add screens exports the entire ad.")
            return
        if self.phone_mode:
            if corners is not None:
                self.status.set("Tracked screen preview. Check the fit through the shot before exporting.")
            elif active_layer:
                self.status.set("No clear display here. This frame will stay unchanged.")
            elif self.phone_layers:
                self.status.set("Outside the selected times. This frame will stay unchanged.")
            elif self.phone_auto:
                self.status.set("Scan shots or add media, check times and detect screens.")
            elif self.phone_marking or self.phone_points:
                self.status.set("Mark four display corners clockwise, starting at top-left.")
            else:
                self.status.set("Choose the real app screen, then mark the display corners.")
            self.draw_phone_points()
            return
        if self.merging:
            self.status.set("Add another MP4 to merge." if len(self.merge_clips) < 2 else
                            "First clip sets size and fps. Transitions keep the full duration and dialogue timing.")
            return
        if ai_preview:
            self.draw_logo()
            self.status.set("Checking transparency and matching nearby frames..." if reconstruct.MODEL.exists()
                            else "Checking the mark. LaMa (208 MB) downloads only if needed.")
            self.preview_task = self.worker.submit(reconstruct.preview, clip, self.display, current,
                                                   self.regions.copy())
            self.root.after(100, self.finish_preview, self.preview_task)
            return
        if not self.show_result.get():
            sx, sy = self.display[0] / clip.width, self.display[1] / clip.height
            for r in self.regions:
                if not r.active(current):
                    continue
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
        if self.phone_mode:
            if self.phone_auto or not self.phone_marking or not self.clip or self.saving:
                return
            point = (event.x * self.clip.width / self.display[0],
                     event.y * self.clip.height / self.display[1])
            self.phone_points.append(point)
            if len(self.phone_points) == 4:
                try:
                    validate_corners(self.phone_points, self.clip.width, self.clip.height)
                except ValueError as exc:
                    self.phone_points.clear()
                    self.phone_points_label.configure(text="0 of 4 corners")
                    self.status.set(str(exc))
                    messagebox.showerror("Invalid screen corners", str(exc))
                else:
                    self.phone_marking = False
                    self.phone_mark_button.configure(text="Mark screen corners")
                    self.phone_points_label.configure(text="4 of 4 corners")
                    self.status.set("Corners set. Track the phone movement to preview the replacement.")
                self.sync_controls()
            else:
                self.phone_points_label.configure(text=f"{len(self.phone_points)} of 4 corners")
                self.draw_phone_points()
            return
        if not self.editing or not self.clip or self.saving:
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
        if self.phone_mode:
            return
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

    def play(self) -> None:
        clip = self.current_clip
        if not clip or self.saving or self.tracking_phone:
            return
        self.cancel_preview()
        start = self.time.get()
        renderer = None
        mode = self.tool.get()
        clips, transition = self.merge_clips.copy(), self.transition_menu.get()
        regions, ai, logo = self.regions.copy(), self.ai.get(), self.logo
        music = self.music
        if self.merging:
            start += sum(item.duration for item in clips[:self.merge_index])
        if self.phone_mode:
            if self.phone_auto and self.phone_rows and not self.auto_layers:
                messagebox.showinfo("Detect screens first", "Click Detect screens & preview before playing edits.")
                return
            renderer = ScreenRenderer(self.phone_layers, self.phone_opacity.get() / 100, self.phone_effects)

        def prepare(folder: Path) -> Path:
            target = folder / "preview.mp4"
            if mode == "Merge" and len(clips) > 1:
                merge(clips, target, transition)
            elif mode == "Screens":
                add_screens(clip.path, target)
            elif mode in ("Clean up", "Logo") and (regions or logo):
                export(clip, regions, target, ai=ai, logo=logo)
            else:
                target = clip.path
            video = MergeClip.open(target)
            if music:
                music.mix(video, folder / "audio.wav")
            elif video.has_audio:
                run_ffmpeg(["-copyts", "-i", str(target), "-map", "0:a:0", "-af", video.audio_filter,
                            "-t", str(video.duration), "-ac", "2", "-c:a", "pcm_s16le", str(folder / "audio.wav")])
            return target

        self.player = Player(self.root, self.worker, prepare, start, renderer)

    def save(self) -> None:
        if self.saving:
            self.cancel.set()
            self.save_button.configure(state="disabled")
            return
        if self.screen_mode:
            if not self.screen_clip:
                return
            first = self.screen_clip
            suffix = "with-screens"
        elif self.phone_mode:
            if not self.clip or not any(any(layer.track.quads) for layer in self.phone_layers):
                return
            if self.phone_auto and self.phone_gaps and not messagebox.askyesno(
                    "Export with gaps?", f"{len(self.phone_gaps)} untracked range(s) will show the "
                    "original footage. Export anyway?", parent=self.root):
                return
            first = self.clip
            suffix = "screen-replaced"
        elif self.merging:
            if len(self.merge_clips) < 2:
                return
            if self.preview_task:
                self.redraw()
            first = self.merge_clips[0]
            suffix = "merged"
        else:
            if not self.clip or not (self.regions or self.logo or self.music):
                return
            first = self.clip
            suffix = "branded" if self.logo else "clean" if self.regions else "music"
        path = filedialog.asksaveasfilename(
            initialdir=str(first.path.parent), initialfile=f"{first.path.stem}-{suffix}.mp4",
            defaultextension=".mp4", filetypes=[("MP4 video", "*.mp4")], confirmoverwrite=False,
        )
        if not path:
            return
        self.cancel_preview()
        self.cancel.clear()
        self.progress = 0.0
        self.set_saving(True)
        render: Callable[[Path], None] | None = None
        if self.screen_mode:
            self.status.set("Adding Clockyn screens. Keep this window open...")
            render = partial(add_screens, first.path)
        elif self.phone_mode:
            self.status.set("Replacing the phone screen. Keep this window open...")
            render = partial(export_phone_screens, first, layers=self.phone_layers,
                             opacity=self.phone_opacity.get() / 100, progress=self.report_progress,
                             cancel=self.cancel, effects=self.phone_effects)
        elif self.merging:
            self.status.set(f"Merging {len(self.merge_clips)} clips. Keep this window open...")
            render = partial(merge, self.merge_clips.copy(), transition=self.transition_menu.get())
        elif self.regions or self.logo:
            self.status.set("Exporting a new MP4. Keep this window open...")
            render = partial(export, first, self.regions.copy(), ai=self.ai.get(),
                             progress=self.report_progress, logo=self.logo)
        else:
            self.status.set("Adding background music. Keep this window open...")
        if self.music:
            task = self.worker.submit(export_with_music, first.path, Path(path), self.music, render, self.cancel)
        else:
            assert render is not None
            task = self.worker.submit(render, Path(path))
        self.root.after(150, self.finish, task, path)

    def set_saving(self, saving: bool) -> None:
        self.saving = saving
        self.origin = None
        self.sync_controls()
        if saving:
            self.progress_bar.place(relx=0, rely=1, relwidth=1, anchor="sw")
            self.progress_bar.set(0)
            if self.phone_mode:
                self.progress_bar.configure(mode="determinate")
            elif not self.editing or not (self.ai.get() and self.regions):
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
            elif self.editing and self.ai.get() and self.regions:
                self.progress_bar.set(self.progress)
                self.status.set(f"Reconstructing video: {self.progress:.1%}. Keep this window open."
                                if reconstruct.MODEL.exists() else
                                f"Matching frames: {self.progress:.1%}. LaMa (208 MB) downloads if needed.")
            elif self.phone_mode:
                self.progress_bar.set(self.progress)
                self.status.set(f"Replacing phone screen: {self.progress:.1%}. Keep this window open.")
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
        if self.player and self.player.window.winfo_exists():
            self.player.close()
            if self.player.window.winfo_exists():
                return
        if self.saving or self.tracking_phone:
            messagebox.showinfo("Video processing in progress", "Please wait for processing to finish.")
            return
        self.worker.shutdown(wait=False, cancel_futures=True)
        self.root.destroy()


if __name__ == "__main__":
    window = ctk.CTk()
    Editor(window)
    window.mainloop()
