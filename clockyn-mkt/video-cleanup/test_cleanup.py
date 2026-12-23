import tempfile
import tkinter as tk
import unittest
import wave
from fractions import Fraction
from pathlib import Path
from threading import Event
from unittest.mock import patch

import cv2
import numpy as np
from PIL import Image

import reconstruct
from cleanup import (Clip, Editor, MergeClip, Music, Region, add_screens, export, export_with_music,
                     join_preview, merge, open_screen_video, preview, run_ffmpeg, screen_image, selection)
from logo import Logo, load_image
from screen_replace import DeviceShot, ScreenLayer, ScreenTrack
from studio_project import save_project


def make_editor(case: unittest.TestCase) -> Editor:
    root = tk.Tk()
    root.withdraw()
    editor = Editor(root)

    def close() -> None:
        editor.close()
        # Tk timers can outlive their widgets and fire in the next test's event loop.
        for job in root.tk.call("after", "info"):
            root.tk.call("after", "cancel", job)

    case.addCleanup(close)
    return editor


class CleanupTests(unittest.TestCase):
    def test_music_loops_under_timed_dialogue_in_preview_and_export(self) -> None:
        editor = make_editor(self)
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            source, bed = folder / "offset.mp4", folder / "short track.wav"
            output, project = folder / "mix.mp4", folder / "with-music.clockyn"
            run_ffmpeg(["-itsoffset", "0.75", "-f", "lavfi", "-i", "color=black:s=160x90:r=8:d=2",
                        "-itsoffset", "1.25", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.25",
                        "-fps_mode", "passthrough", "-c:v", "libx264", "-c:a", "aac", str(source)])
            run_ffmpeg(["-f", "lavfi", "-i", "sine=frequency=900:sample_rate=48000:duration=0.25", str(bed)])
            editor.clip = MergeClip.open(source)
            editor.sync_controls()
            with patch("cleanup.filedialog.askopenfilename", return_value=str(bed)):
                editor.music_button.invoke()
            editor.adjust_music(20)
            save_project(editor, project)
            editor.remove_music_button.invoke()
            self.assertEqual(editor.save_button.cget("state"), "disabled")
            editor.restore_project(project)
            self.assertEqual(editor.music_slider.get(), 20)
            self.assertEqual(editor.save_button.cget("state"), "normal")
            editor.play()
            player = editor.player
            assert player is not None
            try:
                player.task.result(timeout=30)
                with wave.open(str(Path(player.folder.name) / "audio.wav")) as wav:
                    preview_pcm = np.frombuffer(wav.readframes(wav.getnframes()), "<i2")[::2]
            finally:
                player.close()
            export_with_music(source, output, editor.music, None, Event())
            mixed = MergeClip.open(output)
            self.assertEqual((mixed.video_start, mixed.duration), (0, 2))
            audio = run_ffmpeg(["-i", str(output), "-map", "0:a:0", "-f", "s16le", "-"])
            for samples in (preview_pcm, np.frombuffer(audio, "<i2")[::2]):
                self.assertEqual(len(samples), 96000)
                speech = np.flatnonzero(np.abs(samples) > 1300)
                np.testing.assert_allclose(speech[[0, -1]] / 48000, [.5, .75], atol=.005)
                # A 20% music bed should still be playing well past the end of the short WAV.
                self.assertAlmostEqual(np.max(np.abs(samples[48000:57600])), 580, delta=40)
                self.assertLess(np.max(np.abs(samples[:2400])), 100)
                self.assertLess(np.max(np.abs(samples[-2400:])), 100)
            bed.unlink()
            with self.assertRaisesRegex(ValueError, "not found"):
                editor.restore_project(project)

    def test_long_music_on_silent_clip_copies_picture_and_stops_at_video_end(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            source, bed, output = folder / "silent.mp4", folder / "long.mp3", folder / "mix.mp4"
            run_ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=160x90:r=8:d=1", "-c:v", "libx264", str(source)])
            run_ffmpeg(["-f", "lavfi", "-i", "sine=frequency=300:duration=3", str(bed)])
            music = Music.open(bed)
            export_with_music(source, output, music, None, Event())
            self.assertEqual(MergeClip.open(output).duration, 1)
            for_video = ["-map", "0:v:0", "-c:v", "copy", "-f", "h264", "-"]
            self.assertEqual(run_ffmpeg(["-i", str(source), *for_video]),
                             run_ffmpeg(["-i", str(output), *for_video]))
            samples = np.frombuffer(run_ffmpeg(["-i", str(output), "-map", "0:a:0", "-f", "s16le", "-"]),
                                    "<i2")[::2]
            self.assertEqual(len(samples), 48000)
            self.assertGreater(np.max(np.abs(samples)), 300)
            with self.assertRaises(FileExistsError):
                export_with_music(source, source, music, None, Event())

    def test_playback_syncs_staggered_streams_to_the_first_video_frame(self) -> None:
        editor = make_editor(self)
        with tempfile.TemporaryDirectory() as directory, patch("playback._audio") as audio:
            # The flash and beep coincide at 1.25s in the container, .5s into the video.
            clips = []
            for audio_start, silence_ms in ((0, 1250), (1.25, 0)):
                source = Path(directory) / f"offset-{audio_start}.mp4"
                run_ffmpeg(["-itsoffset", "0.75", "-f", "lavfi", "-i",
                            "color=black:s=160x90:r=8:d=2,drawbox=c=white:t=fill:enable='between(n,4,5)'",
                            "-itsoffset", str(audio_start), "-f", "lavfi", "-i",
                            f"sine=frequency=440:sample_rate=48000:duration=0.25,adelay={silence_ms}:all=1",
                            "-fps_mode", "passthrough", "-c:v", "libx264", "-c:a", "aac", str(source)])
                clips.append(MergeClip.open(source))

            for mode, clip in (("Phone", clips[0]), ("Phone", clips[1]), ("Merge", clips[0])):
                with self.subTest(mode=mode, source=clip.path.name):
                    editor.clip = clip
                    editor.merge_clips = clips
                    editor.tool.set(mode)
                    editor.change_tool(mode)
                    editor.play()
                    player = editor.player
                    assert player is not None
                    try:
                        player.task.result(timeout=30)
                        player.window.after_cancel(player.pending)
                        audio.side_effect = lambda cmd: "625" if cmd.endswith("position") else "playing"
                        player.ready()
                        self.assertGreater(player.current.to_ndarray(format="rgb24")[45, 80, 0], 220)
                        with wave.open(str(Path(player.folder.name) / "audio.wav")) as wav:
                            samples = np.frombuffer(wav.readframes(wav.getnframes()), "<i2")[::2]
                        for segment in np.split(samples, 2 if mode == "Merge" else 1):
                            self.assertEqual(len(segment), 96000)
                            audible = np.flatnonzero(np.abs(segment) > 500)
                            self.assertTrue(audible.size)
                            np.testing.assert_allclose(audible[[0, -1]] / 48000, [.5, .75], atol=.005)
                    finally:
                        player.close()

    def test_play_edits_pause_and_seek_use_original_audio_clock(self) -> None:
        editor = make_editor(self)
        with tempfile.TemporaryDirectory() as directory, patch("playback._audio") as audio:
            source = Path(directory) / "audio.mp4"
            run_ffmpeg(["-f", "lavfi", "-i", "color=black:s=160x90:r=8:d=2",
                        "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
                        "-c:v", "libx264", "-c:a", "aac", str(source)])
            editor.clip = MergeClip.open(source)
            logo = Path(directory) / "logo.png"
            Image.new("RGB", (40, 40), "red").save(logo)
            editor.show_clip()
            editor.add_logo(logo)
            editor.play()
            player = editor.player
            self.assertIsNotNone(player)
            target = player.task.result(timeout=30)
            with wave.open(str(target.parent / "audio.wav")) as sound:
                self.assertEqual(sound.getnframes(), 96000)
                self.assertTrue(any(sound.readframes(2400)))
            player.window.after_cancel(player.pending)
            audio.side_effect = lambda cmd: "250" if cmd.endswith("position") else "playing"
            player.ready()
            self.assertTrue(player.playing)
            self.assertEqual(player.position, .25)
            self.assertGreater(player.current.to_ndarray(format="rgb24")[45, 80, 0], 220)
            player.toggle()
            self.assertFalse(player.playing)
            audio.assert_called_with("stop studiopreview")
            player.seek(1.5)
            self.assertEqual(player.position, 1.5)
            player.toggle()
            audio.assert_any_call("play studiopreview from 1500")
            player.close()
            editor.root.update_idletasks()
            audio.assert_called_with("close studiopreview")
            self.assertFalse(target.exists())

    def test_project_restores_linked_edits_and_tracks_and_rejects_changed_media(self) -> None:
        editor = make_editor(self)
        with tempfile.TemporaryDirectory() as directory, patch.object(editor, "redraw"):
            folder = Path(directory)
            source, picture, project = folder / "source.mp4", folder / "screen.png", folder / "ad.clockyn"
            run_ffmpeg(["-f", "lavfi", "-i", "color=gray:s=320x240:r=8:d=2", "-c:v", "libx264", str(source)])
            Image.new("RGB", (100, 200), "yellow").save(picture)
            clip = MergeClip.open(source)
            editor.clip = clip
            editor.show_clip()
            editor.add_logo(picture)
            editor.move_logo(30, 20)
            editor.regions.append(Region(15, 20, 25, 25, 0, 1))
            editor.ai.set(False)
            editor.merge_clips = [clip, clip]
            editor.merge_index = 1
            editor.transition_menu.set("Soft dissolve")
            editor.tool.set("Phone")
            editor.change_tool("Phone")
            editor.phone_shots = [DeviceShot(.5, 1, False)]
            self.assertTrue(editor.assign_shot(editor.phone_shots[0], picture))
            with patch("cleanup.messagebox.showerror") as error:
                self.assertFalse(editor.assign_shot(editor.phone_shots[0], picture))
                error.assert_called_once()
            quad = ((50., 20.), (150., 20.), (150., 220.), (50., 220.))
            track = ScreenTrack(4, 7, Fraction(8), (quad, None, quad, quad))
            editor.auto_layers = [ScreenLayer(load_image(picture), track, picture)]
            editor.phone_screen_path = picture
            editor.phone_screen = load_image(picture)
            editor.phone_points = list(quad)
            editor.phone_start = .5
            editor.manual_layer = ScreenLayer(editor.phone_screen, track, picture)
            editor.phone_opacity_slider.set(85)
            editor.protect_fingers.set(True)
            editor.show_clip(.75)
            save_project(editor, project)
            editor.clear_phone_rows()
            editor.reset_phone_screen(clear_image=True)
            editor.merge_clips.clear()
            editor.reset_logo()
            editor.regions.clear()
            editor.restore_project(project)
            self.assertEqual(editor.auto_layers[0].track, track)
            self.assertEqual(editor.manual_layer.track, track)
            self.assertEqual(editor.phone_gaps, [(.625, .75)])
            self.assertTrue(editor.phone_rows[0].path.samefile(picture))
            self.assertEqual(editor.phone_opacity.get(), 85)
            self.assertTrue(editor.phone_effects.protect_fingers)
            self.assertEqual(editor.time.get(), .75)
            self.assertEqual((editor.logo.x, editor.logo.y), (30, 20))
            self.assertFalse(editor.ai.get())
            self.assertEqual(editor.regions, [Region(15, 20, 25, 25, 0, 1)])
            self.assertEqual((editor.merge_index, len(editor.merge_clips)), (1, 2))
            self.assertEqual(editor.transition_menu.get(), "Soft dissolve")
            Image.new("RGB", (200, 200), "green").save(picture)
            with self.assertRaisesRegex(ValueError, "media changed"):
                editor.restore_project(project)
            picture.unlink()
            with self.assertRaisesRegex(ValueError, "not found"):
                editor.restore_project(project)
            self.assertEqual(editor.auto_layers[0].track, track)

    def test_screen_cutover_matches_preview_and_keeps_audio(self) -> None:
        with tempfile.TemporaryDirectory() as directory, patch("cleanup.SCREEN_ASSETS", Path(directory)):
            folder = Path(directory)
            for seconds, cue, color, rgb in [(120, 18, "lime", (0, 255, 0)), (60, 9, "blue", (0, 0, 255))]:
                with self.subTest(seconds=seconds):
                    source, output = folder / f"ad-{seconds}.mp4", folder / f"result-{seconds}.mp4"
                    layer = folder / f"Clockyn-screens-{seconds}s.mov"
                    run_ffmpeg(["-f", "lavfi", "-i", f"color=red:s=90x160:r=2:d={seconds}",
                                "-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}",
                                "-c:v", "libx264", "-c:a", "aac", str(source)])
                    with self.assertRaisesRegex(FileNotFoundError, layer.name):
                        open_screen_video(source)
                    run_ffmpeg(["-f", "lavfi", "-i", f"color={color}:s=1080x1920:r=1:d={seconds},format=rgba,"
                                f"fade=in:st={cue-1}:d=1:alpha=1", "-c:v", "qtrle", str(layer)])
                    clip = open_screen_video(source)
                    self.assertIsNone(screen_image((90, 160), cue - 0.5, clip.duration).getbbox())
                    self.assertEqual(screen_image((90, 160), cue, clip.duration).getpixel((45, 80)), (*rgb, 255))
                    last = screen_image((90, 160), seconds - 0.5, clip.duration)
                    self.assertEqual(last.getpixel((45, 80))[3], 255)
                    add_screens(source, output)
                    with self.assertRaises(FileExistsError):
                        add_screens(source, source)
                    result = MergeClip.open(output)
                    self.assertEqual((result.width, result.height, result.duration, result.fps),
                                     (1080, 1920, seconds, 2))
                    self.assertEqual(audio(output), audio(source))
                    raw = run_ffmpeg(["-ss", str(cue - 0.5), "-i", str(output), "-frames:v", "2", "-vf", "scale=2:2",
                                      "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
                    colors = np.frombuffer(raw, np.uint8).reshape(2, 4, 3)[:, 0]
                    np.testing.assert_allclose(colors, [(255, 0, 0), rgb], atol=6)

    def test_screens_reject_incompatible_input_and_missing_layer(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "ad.mp4"
            source.touch()
            for width, duration, sound, error in [(1920, 120, True, "9:16"), (1080, 119.9, True, "120 seconds"),
                                                   (1080, 59.9, True, "60 or 120"), (1080, 90, True, "60 or 120"),
                                                   (1080, 120, False, "no audio")]:
                clip = MergeClip(source, width, 1920, duration, 30, sound)
                with self.subTest(clip=clip), patch.object(MergeClip, "open", return_value=clip):
                    with self.assertRaisesRegex(ValueError, error):
                        open_screen_video(source)
            clip = MergeClip(source, 1080, 1920, 120, 30, True)
            with patch.object(MergeClip, "open", return_value=clip), patch("cleanup.SCREEN_ASSETS", source.parent):
                with self.assertRaisesRegex(FileNotFoundError, "Restore"):
                    open_screen_video(source)
                layer = source.parent / "Clockyn-screens-120s.mov"
                run_ffmpeg(["-f", "lavfi", "-i", "color=blue:s=1080x1920:r=1:d=60,format=rgba",
                            "-c:v", "qtrle", str(layer)])
                with self.assertRaisesRegex(ValueError, "120-second transparent layer"):
                    open_screen_video(source)

    def test_merge_preserves_order_and_audio_timing_across_mixed_clips(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            clips = []
            for color, size, fps, tone in [
                ("red", "160x90", 24, "440:duration=0.5"),
                ("lime", "90x160", 30, None),
                ("blue", "320x180", 25, "880:duration=1.2"),
            ]:
                path = folder / f"{color} clip.mp4"
                args = ["-f", "lavfi", "-i", f"color={color}:s={size}:r={fps}:d=1"]
                if tone:
                    args.extend(["-f", "lavfi", "-i", f"sine=frequency={tone}", "-c:a", "aac"])
                run_ffmpeg([*args, "-c:v", "libx264", str(path)])
                clips.append(MergeClip.open(path))

            output = folder / "merged.mp4"
            merge(clips, output)
            result = MergeClip.open(output)
            self.assertEqual((result.width, result.height, result.fps, result.duration), (160, 90, 24, 3))
            raw = run_ffmpeg(["-i", str(output), "-an", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
            frames = np.frombuffer(raw, np.uint8).reshape(72, 90, 160, 3)
            expected = np.repeat(np.eye(3) * 255, 24, axis=0)
            np.testing.assert_allclose(frames[:, 45, 80], expected, atol=6)
            self.assertLess(frames[24:48, 45, 10].max(), 6)  # Portrait clip has side padding.

            raw = run_ffmpeg(["-i", str(output), "-vn", "-ar", "48000", "-ac", "1", "-f", "f32le", "-"])
            sound = np.frombuffer(raw, np.float32)
            self.assertLess(np.abs(sound[26000:95000]).max(), 0.001)
            for start, frequency in [(0, 440), (96000, 880)]:
                spectrum = np.abs(np.fft.rfft(sound[start+2400:start+14400]))
                self.assertEqual(spectrum.argmax() * 4, frequency)

    def test_merge_transitions_match_preview_at_each_join_without_moving_audio(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            clips = []
            for color, duration in [("red", 1), ("blue", 1.5)]:
                path = folder / f"{color}.mp4"
                sound = ["-f", "lavfi", "-i", "sine=frequency=440:duration=1"] if color == "red" else []
                run_ffmpeg(["-f", "lavfi", "-i", f"color={color}:s=96x64:r=30:d={duration}",
                            *sound, "-c:v", "libx264", str(path)])
                clips.append(MergeClip.open(path))
            clips.append(clips[0])
            baseline = folder / "straight.mp4"
            merge(clips, baseline)
            track = audio(baseline)
            for style, middle in [
                ("Soft dissolve", [[127, 0, 127], [127, 0, 127]]),
                ("Fade through black", [[0, 0, 0], [0, 0, 0]]),
                ("Wipe left", [[255, 0, 0], [0, 0, 255]]),
            ]:
                with self.subTest(style=style):
                    output = folder / f"{style}.mp4"
                    merge(clips, output, style)
                    self.assertEqual(audio(output), track)
                    self.assertEqual(MergeClip.open(output).duration, 3.5)
                    raw = run_ffmpeg(["-i", str(output), "-an", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
                    frames = np.frombuffer(raw, np.uint8).reshape(105, 64, 96, 3)
                    np.testing.assert_allclose(frames[30, 32, [16, 80]], middle, atol=6)
                    np.testing.assert_allclose(frames[75, 32, [16, 80]], middle[::-1], atol=6)
                    sample = join_preview(clips[:2], (96, 64), Fraction(30), style)
                    rendered = np.frombuffer(sample, np.uint8).reshape(-1, 64, 96, 3)
                    np.testing.assert_allclose(rendered[:, 32, [16, 80]], frames[6:54, 32, [16, 80]], atol=8)

    def test_merge_keeps_short_silent_clip_and_protects_inputs(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            clips = []
            for color, fps, count in [("red", 24, 12), ("blue", 60, 1)]:
                path = folder / f"{color}.mp4"
                run_ffmpeg(["-f", "lavfi", "-i", f"color={color}:s=96x160:r={fps}",
                            "-frames:v", str(count), "-c:v", "libx264", str(path)])
                clips.append(MergeClip.open(path))
            output = folder / "silent.mp4"
            with self.assertRaises(ValueError):
                merge(clips[:1], output)
            with self.assertRaises(FileExistsError):
                merge(clips, clips[0].path)
            merge(clips, output)
            self.assertFalse(MergeClip.open(output).has_audio)
            raw = run_ffmpeg(["-i", str(output), "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
            frames = np.frombuffer(raw, np.uint8).reshape(13, 160, 96, 3)
            np.testing.assert_allclose(frames[-1, 80, 48], [0, 0, 255], atol=6)
            animated = folder / "short-join.mp4"
            merge([*clips, clips[0]], animated, "Soft dissolve")
            raw = run_ffmpeg(["-i", str(animated), "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
            frames = np.frombuffer(raw, np.uint8).reshape(25, 160, 96, 3)
            np.testing.assert_allclose(frames[12, 80, 48], [0, 0, 255], atol=6)

    def test_logo_only_and_combined_exports_keep_alpha_audio_and_timing(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            source = folder / "video.mp4"
            run_ffmpeg([
                "-f", "lavfi", "-i", "color=black:s=200x120:r=10:d=1",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
                "-vf", "drawbox=42:32:56:26:white:fill", "-c:v", "libx264", "-c:a", "aac", str(source),
            ])
            clip = Clip.open(source)
            image = Image.new("RGBA", (60, 30), (255, 0, 0, 255))
            image.paste((0, 0, 0, 0), (30, 0, 60, 30))
            image.save(folder / "custom logo.png")
            logo = Logo.place(load_image(folder / "custom logo.png"), (200, 120), (70, 45), 30, 50)
            box = Region(37, 27, 66, 36, 0.5, None)
            for mode, regions, ai in [("logo", [], True), ("quick", [box], False), ("ai", [box], True)]:
                with self.subTest(mode=mode), patch("reconstruct.inpaint", side_effect=lambda a, m: np.zeros_like(a)) as fill:
                    output = folder / f"{mode}.mp4"
                    export(clip, regions, output, ai=ai, logo=logo)
                    if mode != "ai":
                        fill.assert_not_called()
                    else:
                        fill.assert_called()
                    self.assertEqual(audio(source), audio(output))
                    raw = run_ffmpeg(["-i", str(output), "-an", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
                    frames = np.frombuffer(raw, np.uint8).reshape(10, 120, 200, 3)
                    for index, frame in enumerate(frames):
                        cleaned = bool(regions) and index >= 5
                        # Opaque half at 50% opacity blends with the already cleaned background.
                        np.testing.assert_allclose(frame[44, 54], [128, 0, 0] if cleaned else [255, 127, 127], atol=9)
                        np.testing.assert_allclose(frame[44, 84], 0 if cleaned else 255, atol=9)
                        np.testing.assert_allclose(frame[90, 110], 0, atol=9)

    def test_portrait_logo_stays_in_frame_without_stretching(self) -> None:
        source = Image.new("RGBA", (30, 90), (24, 100, 200, 128))
        logo = Logo.place(source, (640, 360), (640, 360), 50, 50)
        self.assertEqual((logo.x, logo.y, logo.image.size), (580, 180, (60, 180)))
        self.assertEqual(logo.image.getpixel((5, 5))[3], 64)
        moved = logo.move((640, 360), -250, 420)
        self.assertEqual((moved.x, moved.y), (0, 180))

    def test_motion_alignment_follows_texture_and_rejects_scene_cut(self) -> None:
        rng = np.random.default_rng(2)
        texture = rng.integers(0, 256, (300, 300, 3), dtype=np.uint8)
        anchor = cv2.GaussianBlur(texture, (5, 5), 0)
        mask = np.zeros(anchor.shape[:2], np.uint8)
        mask[108:142, 90:165] = 1
        shifted = np.roll(anchor, 8, axis=1)
        marked = shifted.copy()
        marked[mask > 0] = 255
        repair = reconstruct.align(anchor, marked, mask)
        self.assertIsNotNone(repair)
        self.assertLess(cv2.absdiff(repair, shifted)[mask > 0].mean(), 2)
        self.assertIsNone(reconstruct.align(anchor, 255 - anchor, mask))

    def test_translucent_mark_preserves_moving_detail_in_preview_and_export(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            source, output = folder / "marked.mp4", folder / "clean.mp4"
            y, x = np.ogrid[:96, :128]
            disk = (x - 78)**2 + (y - 54)**2 < 16**2
            expected = []
            for i in range(36):
                background = np.full((96, 128), 30 + (i * 17) % 140, np.uint8)
                background[:, 38+2*i:44+2*i] += 65
                expected.append(background)
                marked = background.copy()
                marked[disk] = np.round(0.7 * background[disk] + 0.3 * 255)
                Image.fromarray(marked).save(folder / f"{i}.png")
            run_ffmpeg([
                "-framerate", "24", "-i", str(folder / "%d.png"), "-pix_fmt", "yuv420p",
                "-c:v", "libx264", "-crf", "10", str(source),
            ])
            clip = Clip.open(source)
            regions = [Region(57, 33, 42, 42, 0, None)]
            with patch("reconstruct.inpaint", side_effect=AssertionError("Detail should not be synthesized")):
                data = reconstruct.preview(clip, (128, 96), 19 / 24, regions)
                still = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_GRAYSCALE)
                self.assertGreater(int(still[54, 78]) - int(still[54, 70]), 58)
                export(clip, regions, output, ai=True)
            raw = run_ffmpeg(["-i", str(output), "-an", "-pix_fmt", "gray", "-f", "rawvideo", "-"])
            frames = np.frombuffer(raw, np.uint8).reshape(36, 96, 128)
            error = np.abs(frames - np.asarray(expected, dtype=float))[:, disk]
            self.assertLess(error.mean(axis=1).max(), 5)

    def test_opaque_or_colored_marks_do_not_trigger_white_overlay_correction(self) -> None:
        samples = np.empty((24, 36, 36, 3), np.uint8)
        samples[:] = np.arange(24)[:, None, None, None] * 7 + 24
        for color in ((110, 110, 110), (180, 90, 90)):
            with self.subTest(color=color):
                samples[:, 8:28, 8:28] = color
                self.assertIsNone(reconstruct.estimate_opacity(samples))

    def test_pan_recovers_detail_from_both_directions_in_preview_and_export(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "pan.mp4"
            output = source.with_name("recovered.mp4")
            texture = np.random.default_rng(14).integers(0, 256, (192, 336), dtype=np.uint8)
            texture = cv2.GaussianBlur(texture, (3, 3), 0)
            Image.fromarray(texture).save(source.with_suffix(".png"))
            run_ffmpeg([
                "-loop", "1", "-framerate", "24", "-i", str(source.with_suffix(".png")),
                "-frames:v", "11", "-vf", "crop=288:192:4*n:0,drawbox=202:138:28:18:white:fill",
                "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", "12", str(source),
            ])
            clip = Clip.open(source)
            regions = [Region(200, 136, 32, 22, 0, None)]
            # The middle frame needs both earlier and later pixels to cover the entire box.
            expected = np.stack([texture[138:156, 202+4*i:230+4*i] for i in range(11)]).astype(float)
            with patch("reconstruct.inpaint", side_effect=AssertionError("All pixels are visible elsewhere")):
                export(clip, regions, output, ai=True)
                for index in (0, 5, 10):
                    data = reconstruct.preview(clip, (288, 192), index / 24, regions)
                    still = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_GRAYSCALE)
                    self.assertLess(np.abs(still[138:156, 202:230] - expected[index]).mean(), 5)
            raw = run_ffmpeg(["-i", str(output), "-an", "-pix_fmt", "gray", "-f", "rawvideo", "-"])
            frames = np.frombuffer(raw, np.uint8).reshape(11, 192, 288)
            error = np.abs(frames[:, 138:156, 202:230] - expected)
            self.assertLess(error.mean(axis=(1, 2)).max(), 6)

    def test_partial_reveal_excludes_another_mark_and_rejects_a_scene_cut(self) -> None:
        texture = np.random.default_rng(60).integers(0, 256, (192, 192, 3), dtype=np.uint8)
        texture = cv2.GaussianBlur(texture, (3, 3), 0)
        regions = [Region(98, 94, 32, 24, 0, None), Region(71, 94, 16, 24, 0, None)]
        shifted = np.roll(texture, -20, axis=1)
        for cut in (False, True):
            current = texture.copy()
            reference = 255 - shifted if cut else shifted.copy()
            for r in regions:
                box = np.s_[r.y:r.y+r.height, r.x:r.x+r.width]
                current[box] = reference[box] = 255
            with self.subTest(cut=cut), patch("reconstruct.inpaint", side_effect=lambda rgb, _: np.zeros_like(rgb)):
                reconstruct.Reconstruction().repair(current, regions, [reference])
                # Black indicates fallback. Only the strip between the two marks is a safe source.
                self.assertFalse(current[94:118, 98:107].any())
                self.assertFalse(current[94:118, 119:130].any())
                if cut:
                    self.assertFalse(current[94:118, 98:130].any())
                else:
                    self.assertLess(cv2.absdiff(current, texture)[94:118, 110:115].mean(), 3)

    @unittest.skipUnless(reconstruct.MODEL.is_file(), "Run AI preview once to cache LaMa")
    def test_ai_improves_on_edge_fill_for_a_moving_pattern(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            reference = Path(directory) / "reference.mp4"
            marked = reference.with_name("marked.mp4")
            quick = reference.with_name("quick.mp4")
            restored = reference.with_name("restored.mp4")
            run_ffmpeg([
                "-f", "lavfi", "-i", "color=0xdda645:s=464x640:r=24:d=0.5",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=0.5",
                "-vf", "drawgrid=w=30:h=20:t=3:c=0x183b5d,drawbox=212:423:61:60:teal:fill,"
                "drawbox=360:520:36:28:purple:fill,drawbox=272:630:96:3:brown:fill,crop=360:640:2*n:0",
                "-c:v", "libx264", "-crf", "12", "-c:a", "aac", str(reference),
            ])
            run_ffmpeg([
                "-i", str(reference), "-vf", "drawbox=267:563:68:30:white:fill",
                "-c:v", "libx264", "-crf", "12", "-c:a", "copy", str(marked),
            ])
            clip = Clip.open(marked)
            regions = [Region(262, 558, 78, 40, 0, None)]
            export(clip, regions, quick)
            export(clip, regions, restored, ai=True)

            def patch(path: Path) -> np.ndarray:
                data = run_ffmpeg(["-i", str(path), "-an", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
                frames = np.frombuffer(data, np.uint8).reshape(12, 640, 360, 3)
                return frames[:, 563:593, 267:335].astype(float)

            target = patch(reference)
            baseline, result = patch(quick), patch(restored)
            self.assertLess(np.abs(result - target).mean(), 0.6 * np.abs(baseline - target).mean())
            self.assertLess(np.abs(np.diff(result - target, axis=0)).mean(),
                            np.abs(np.diff(baseline - target, axis=0)).mean())
            self.assertEqual(audio(restored), audio(marked))

    def test_corner_switch_preview_export_and_audio(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "two marks.mp4"
            output = source.with_name("clean.mp4")
            run_ffmpeg([
                "-f", "lavfi", "-i", "color=black:s=180x320:r=30:d=2",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
                "-vf", "drawbox=10:12:26:16:white:fill,drawbox=140:290:28:16:white:fill",
                "-c:v", "libx264", "-c:a", "aac", str(source),
            ])
            original = source.read_bytes()
            clip = Clip.open(source)
            display = (90, 160)
            regions = [
                selection(clip, display, (20, 16), (3, 4), "0", "1"),
                selection(clip, display, (68, 143), (86, 155), "1", ""),
            ]
            export(clip, regions, output)
            cleaned = Clip.open(output)
            self.assertEqual((cleaned.width, cleaned.height, cleaned.fps), (180, 320, 30))
            self.assertAlmostEqual(cleaned.duration, 2.0, places=1)
            self.assertEqual(source.read_bytes(), original)
            with self.assertRaises(FileExistsError):
                export(clip, regions, source)

            self.assertEqual(audio(output), audio(source))
            frames = run_ffmpeg(["-i", str(output), "-an", "-pix_fmt", "gray", "-f", "rawvideo", "-"])
            self.assertEqual(len(frames), 60 * 180 * 320)
            for index in range(60):
                start = index * 180 * 320
                left = frames[start + 20 * 180 + 22]
                right = frames[start + 298 * 180 + 154]
                dark, light = (left, right) if index < 30 else (right, left)
                self.assertLess(dark, 10)
                self.assertGreater(light, 245)
            # A seek to 0.99 s decodes the 1.0 s frame, after the corner switch.
            self.assertEqual(preview(clip, display, 0.99, regions), preview(clip, display, 1, regions))
            self.assertNotEqual(preview(clip, display, 0.95, regions), preview(clip, display, 1, regions))

    def test_invalid_ranges_and_empty_boxes(self) -> None:
        clip = Clip(Path("sample.mp4"), 360, 640, 3, 30)
        for start, end in [("1", "1"), ("-1", "2"), ("2", "4"), ("nan", ""), ("abc", "")]:
            with self.subTest(start=start, end=end), self.assertRaises(ValueError):
                selection(clip, (180, 320), (2, 2), (20, 20), start, end)
        with self.assertRaises(ValueError):
            selection(clip, (180, 320), (2, 2), (2, 20), "0", "")


def audio(path: Path) -> bytes:
    return run_ffmpeg(["-i", str(path), "-vn", "-c:a", "copy", "-f", "adts", "-"])


if __name__ == "__main__":
    unittest.main()
