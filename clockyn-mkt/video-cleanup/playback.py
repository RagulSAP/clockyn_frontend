"""In-Studio playback with a local PCM audio clock and on-demand phone compositing."""

import ctypes
import tempfile
import tkinter as tk
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from time import monotonic
from tkinter import messagebox

import av
import customtkinter as ctk
from PIL import Image, ImageTk

from reconstruct import oriented_rgb
from screen_replace import ScreenRenderer


def _audio(command: str) -> str:
    result = ctypes.create_unicode_buffer(256)
    winmm = ctypes.windll.winmm
    error = winmm.mciSendStringW(command, result, len(result), None)
    if error:
        winmm.mciGetErrorStringW(error, result, len(result))
        raise RuntimeError(f"Windows audio: {result.value or error}")
    return result.value


class Player:
    def __init__(self, root: tk.Tk, worker: ThreadPoolExecutor, prepare: Callable[[Path], Path],
                 start: float, renderer: ScreenRenderer | None):
        self.folder = tempfile.TemporaryDirectory(prefix="clockyn-play-")
        self.source: av.container.InputContainer | None = None
        self.renderer = renderer
        self.audio = False
        self.playing = False
        self.position = start
        self.pending: str | None = None
        self.window = ctk.CTkToplevel(root)
        self.window.title("Clockyn | Playback")
        self.window.geometry(f"640x{min(780, root.winfo_screenheight()-100)}")
        self.window.minsize(380, 360)
        self.window.transient(root)
        self.window.grab_set()
        self.window.protocol("WM_DELETE_WINDOW", self.close)
        controls = ctk.CTkFrame(self.window)
        controls.pack(fill="x", side="bottom", padx=12, pady=12)
        self.button = ctk.CTkButton(controls, text="Play", width=78, state="disabled", command=self.toggle)
        self.button.pack(side="left", padx=8, pady=8)
        self.clock = ctk.CTkLabel(controls, text="")
        self.clock.pack(side="right", padx=8)
        self.slider = ctk.CTkSlider(controls, command=self.seek, state="disabled")
        self.slider.pack(fill="x", expand=True)
        self.stage = tk.Label(self.window, bg="#0a0d15", fg="white", text="Preparing edited preview...")
        self.stage.pack(fill="both", expand=True)
        self.task = worker.submit(prepare, Path(self.folder.name))
        self.pending = self.window.after(50, self.ready)

    def ready(self) -> None:
        if not self.task.done():
            self.pending = self.window.after(50, self.ready)
            return
        self.pending = None
        if error := self.task.exception():
            self.fail(error)
            return
        try:
            self.source = av.open(str(self.task.result()))
            self.video = self.source.streams.video[0]
            self.origin = self.video.start_time or 0
            self.duration = float(self.video.duration * self.video.time_base)
            self.fps = float(self.video.average_rate)
            self.slider.configure(to=max(.001, self.duration - 1 / self.fps), state="normal")
            self.button.configure(state="normal")
            wav = Path(self.folder.name) / "audio.wav"
            if wav.exists():
                _audio(f'open "{wav}" type waveaudio alias studiopreview')
                self.audio = True
                _audio("set studiopreview time format milliseconds")
            else:
                self.window.title("Clockyn | Playback (no audio track)")
            self.seek(self.position)
            if self.source:
                self.toggle()
        except (OSError, ValueError, RuntimeError, av.error.FFmpegError) as exc:
            self.fail(exc)

    def seek(self, seconds: float) -> None:
        if not self.source:
            return
        try:
            if self.playing:
                self.pause()
            self.position = min(seconds, max(0., self.duration - 1 / self.fps))
            self.source.seek(self.origin + int(self.position / self.video.time_base), stream=self.video)
            self.frames = self.source.decode(self.video)
            self.current = None
            self.following = next(self.frames, None)
            self.draw()
        except (OSError, ValueError, RuntimeError, av.error.FFmpegError) as exc:
            self.fail(exc)

    def draw(self) -> None:
        while self.following is not None:
            frame = self.following
            if frame.pts is None:
                raise ValueError("Cannot read frame timing for playback.")
            time = float((frame.pts - self.origin) * self.video.time_base)
            if time > self.position + 1e-6 and self.current is not None:
                break
            self.current = frame
            self.following = next(self.frames, None)
        if self.current is None:
            raise ValueError("No video frame at this position.")
        rgb = oriented_rgb(self.current)
        if self.renderer:
            index = round((self.current.pts - self.origin) * self.video.time_base * self.fps)
            rgb = self.renderer.render(rgb, index)
        image = Image.fromarray(rgb)
        image.thumbnail((max(1, self.stage.winfo_width()), max(1, self.stage.winfo_height())),
                        Image.Resampling.BILINEAR)
        self.photo = ImageTk.PhotoImage(image)
        self.stage.configure(image=self.photo, text="")
        self.slider.set(self.position)
        self.clock.configure(text=f"{self.position:.2f} / {self.duration:.2f}s")

    def toggle(self) -> None:
        try:
            if self.playing:
                self.pause()
                return
            if self.position >= self.duration:
                self.seek(0)
            if not self.source:
                return
            if self.audio:
                _audio(f"play studiopreview from {int(self.position * 1000)}")
            self.started = monotonic() - self.position
            self.playing = True
            self.button.configure(text="Pause")
            self.tick()
        except (OSError, ValueError, RuntimeError, av.error.FFmpegError) as exc:
            self.fail(exc)

    def tick(self) -> None:
        self.pending = None
        try:
            self.position = (int(_audio("status studiopreview position")) / 1000
                             if self.audio else monotonic() - self.started)
            if self.position >= self.duration or (self.audio and _audio("status studiopreview mode") == "stopped"):
                self.position = self.duration
                self.draw()
                self.pause()
                return
            self.draw()
            delay = max(1, round(1000 * ((int(self.position * self.fps) + 1) / self.fps
                                         - (monotonic() - self.started))))
            self.pending = self.window.after(min(50, delay), self.tick)
        except (OSError, ValueError, RuntimeError, av.error.FFmpegError) as exc:
            self.fail(exc)

    def pause(self) -> None:
        self.playing = False
        if self.pending:
            self.window.after_cancel(self.pending)
            self.pending = None
        if self.audio:
            _audio("stop studiopreview")
        self.button.configure(text="Play")

    def fail(self, error: BaseException) -> None:
        self.close()
        messagebox.showerror("Playback failed", str(error))

    def close(self) -> None:
        if not self.task.done() and not self.task.cancel():
            self.stage.configure(text="Finishing preview preparation before closing...")
            if self.pending:
                self.window.after_cancel(self.pending)
            self.pending = self.window.after(100, self.close)
            return
        if self.pending:
            self.window.after_cancel(self.pending)
        if self.audio:
            try:
                _audio("close studiopreview")
            except (OSError, RuntimeError) as exc:
                messagebox.showerror("Could not close playback audio", str(exc), parent=self.window)
            self.audio = False
        if self.source:
            self.source.close()
            self.source = None
        if self.renderer:
            self.renderer.close()
        self.folder.cleanup()
        # Windows Tk can still have a pending image redraw when a preview closes before it maps.
        self.window.update_idletasks()
        self.window.destroy()
