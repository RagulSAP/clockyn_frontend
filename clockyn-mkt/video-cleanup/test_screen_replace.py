import tempfile
import unittest
from concurrent.futures import Future
from contextlib import closing
from fractions import Fraction
from pathlib import Path
from unittest.mock import patch

import av
import cv2
import numpy as np
from PIL import Image

from cleanup import Clip, MergeClip, export_phone_screens, run_ffmpeg
from screen_replace import (DeviceShot, ScreenCue, ScreenEffects, ScreenLayer, ScreenRenderer, ScreenTrack,
                            auto_track_screens, composite_frame, detect_screen, frame_range, scan_screens,
                            suggested_times, track_screen, validate_corners)
from studio_project import save_project
from test_cleanup import make_editor


def small_phone(marks: int = 4) -> np.ndarray:
    gray = np.full((960, 540), 200, np.uint8)
    cv2.rectangle(gray, (166, 297), (234, 438), 20, -1)
    cv2.line(gray, (168, 295), (232, 295), 135, 1)
    cv2.rectangle(gray, (169, 300), (231, 435), 134, -1)
    cv2.rectangle(gray, (191, 303), (209, 309), 21, -1)
    for point in [(178, 312), (222, 312), (178, 423), (222, 423)][:marks]:
        cv2.circle(gray, point, 4, 230, -1)
    return gray


class ScreenReplaceTests(unittest.TestCase):
    def test_small_tilted_phone_fits_glass_not_camera_slot_and_requires_clear_marks(self) -> None:
        self.assertIsNone(detect_screen(small_phone(0)))
        self.assertIsNone(detect_screen(small_phone(2)))
        phone = small_phone()
        self.assertIsNone(detect_screen(np.minimum(phone, np.roll(phone, 130, axis=1))))
        rotation = cv2.getRotationMatrix2D((200, 368), 17, 1)
        tilted = cv2.warpAffine(phone, rotation, (540, 960), borderValue=200)
        glass = np.float32([(169, 300), (231, 300), (231, 435), (169, 435)])
        np.testing.assert_allclose(detect_screen(tilted), cv2.transform(glass[None], rotation)[0], atol=2)

    def test_scan_keeps_fast_handset_lift_in_one_shot(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "lift.mp4"
            phone = small_phone()
            blank = np.full_like(phone, 200)
            with av.open(str(source), "w") as video:
                stream = video.add_stream("libx264", rate=24)
                stream.codec_context.height, stream.codec_context.width = phone.shape
                stream.codec_context.pix_fmt = "yuv420p"
                for i in range(16):
                    frame = np.roll(phone, 380 - min(i, 10) * 45, axis=0) if 2 <= i < 14 else blank
                    for packet in stream.encode(av.VideoFrame.from_ndarray(frame, format="gray")):
                        video.mux(packet)
                for packet in stream.encode():
                    video.mux(packet)
            self.assertEqual(scan_screens(source), [DeviceShot(2 / 24, 14 / 24, False)])

    def test_scan_to_last_frame_after_switching_from_cleanup(self) -> None:
        editor = make_editor(self)
        with tempfile.TemporaryDirectory() as directory, patch.object(editor, "redraw"):
            source, image = Path(directory) / "phone.mp4", Path(directory) / "app.png"
            run_ffmpeg(["-f", "lavfi", "-i", "color=black:s=320x240:r=30000/1001:d=1,"
                        "drawbox=x=30:y=30:w=90:h=180:c=gray:t=fill", "-c:v", "libx264", str(source)])
            Image.new("RGB", (90, 180), "blue").save(image)
            with patch("cleanup.filedialog.askopenfilename", return_value=str(source)):
                editor.open()
            editor.tool.set("Phone")
            editor.change_tool("Phone")
            shot, = scan_screens(source)
            self.assertTrue(editor.assign_shot(shot, image))
            with patch("cleanup.messagebox.showerror") as error:
                editor.start_auto_tracking()
                error.assert_not_called()
                task = editor.phone_track_task
                assert task is not None
                task.result(timeout=30)
                editor.finish_phone_tracking(task)
            self.assertEqual(editor.auto_layers[0].track.end_frame, 29)
            self.assertFalse(editor.phone_gaps)

    def test_scan_finds_phone_and_laptop_without_assignments(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "devices.mp4"
            run_ffmpeg(["-f", "lavfi", "-i", "color=black:s=320x240:r=8:d=4,"
                        "drawbox=x=30:y=30:w=90:h=180:c=gray:t=fill:enable='between(n,8,15)',"
                        "drawbox=x=20:y=35:w=270:h=160:c=gray:t=fill:enable='between(n,16,23)',"
                        "drawbox=x=30:y=30:w=90:h=180:c=gray:t=fill:enable='eq(n,28)'",
                        "-c:v", "libx264", str(source)])
            self.assertEqual(scan_screens(source), [DeviceShot(1, 2, False), DeviceShot(2, 3, True)])

    def test_recording_uses_elapsed_time_holds_last_frame_and_never_replaces_audio(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            source, recording, result = folder / "source.mp4", folder / "app.mp4", folder / "export.mp4"
            run_ffmpeg(["-itsoffset", "0.5", "-f", "lavfi", "-i", "color=black:s=320x240:r=8:d=3,"
                        "drawbox=x=80:y=20:w=100:h=200:c=gray:t=fill",
                        "-f", "lavfi", "-i", "sine=frequency=440:duration=3.5",
                        "-fps_mode", "passthrough", "-c:v", "libx264", "-c:a", "aac", str(source)])
            run_ffmpeg(["-f", "lavfi", "-i", "color=red:s=100x200:r=4:d=1,"
                        "drawbox=c=lime:t=fill:enable='gte(n,2)'",
                        "-f", "lavfi", "-i", "sine=frequency=880:duration=1",
                        "-c:v", "libx264", "-c:a", "aac", str(recording)])
            layers = auto_track_screens(source, [ScreenCue(recording, .5, 2.5)])
            self.assertFalse(layers[0].track.missing_ranges())
            export_phone_screens(MergeClip.open(source), result, layers, 1)
            with av.open(str(result)) as video:
                frames = [f.to_ndarray(format="rgb24") for f in video.decode(video=0)]
            self.assertEqual(len(frames), 24)
            with closing(ScreenRenderer(layers, 1, ScreenEffects())) as preview:
                for i in (19, 4, 7, 8, 12):
                    color = (255, 0, 0) if i < 8 else (0, 255, 0)
                    shown = preview.render(np.zeros_like(frames[i]), i)
                    np.testing.assert_allclose(shown[120, 130], color, atol=5)
                    np.testing.assert_allclose(frames[i][120, 130], color, atol=8)
            for i in (3, 20):
                np.testing.assert_allclose(frames[i][120, 130], (128, 128, 128), atol=5)
            with av.open(str(source)) as a, av.open(str(result)) as b:
                for container in (a, b):
                    video, sound = container.streams.video[0], container.streams.audio[0]
                    self.assertAlmostEqual(video.start_time * video.time_base - sound.start_time * sound.time_base,
                                           .5, places=3)
                self.assertEqual([bytes(p) for p in a.demux(audio=0)], [bytes(p) for p in b.demux(audio=0)])

    def test_finger_protection_preserves_only_foreground_and_lighting_is_independent(self) -> None:
        pixels = np.full((200, 180, 3), 45, np.uint8)
        pixels[100:] = 205
        pixels[55:70, 10:85] = pixels[105:120, 85:100] = (183, 119, 89)
        corners = ((50, 20), (130, 20), (130, 180), (50, 180))
        screen = Image.new("RGB", (80, 160), "blue")
        plain = composite_frame(pixels, screen, corners, 1)
        protected = composite_frame(pixels, screen, corners, 1, ScreenEffects(protect_fingers=True))
        light = composite_frame(pixels, screen, corners, 1, ScreenEffects(cinematic=True))
        np.testing.assert_array_equal(plain[60, 75], (0, 0, 255))
        np.testing.assert_array_equal(protected[60, 75], pixels[60, 75])
        np.testing.assert_array_equal(protected[110, 90], plain[110, 90])
        self.assertGreater(int(light[145, 100, 2]) - int(light[45, 100, 2]), 15)
        self.assertGreater(light[60, 75, 2], 170)
        np.testing.assert_array_equal(light[:, :50], pixels[:, :50])

    def test_auto_times_screenshots_around_gaps_and_restores_the_corrected_rows(self) -> None:
        editor = make_editor(self)
        with tempfile.TemporaryDirectory() as directory, patch.object(editor, "redraw"):
            folder = Path(directory)
            source, project, output = folder / "phone.mp4", folder / "ad.clockyn", folder / "out.mp4"
            red, green = folder / "first.png", folder / "second.png"
            Image.new("RGB", (90, 180), "red").save(red)
            Image.new("RGB", (90, 180), "lime").save(green)
            run_ffmpeg(["-f", "lavfi", "-i", "color=black:s=320x240:r=24:d=1,"
                        "drawbox=x=30:y=30:w=90:h=180:c=gray:t=fill:"
                        "enable='between(n,2,6)+between(n,8,10)+between(n,12,20)'",
                        "-c:v", "libx264", str(source)])
            editor.clip = MergeClip.open(source)
            editor.tool.set("Phone")
            editor.change_tool("Phone")
            editor.add_phone_row(green, "0.5", "1")
            editor.add_phone_row(red, "0", "0.5")
            with patch("cleanup.messagebox.showwarning") as warning:
                editor.start_auto_tracking()
                task = editor.phone_track_task
                assert task is not None
                task.result(timeout=30)
                editor.finish_phone_tracking(task)
                warning.assert_not_called()
            self.assertFalse(editor.phone_gaps)
            self.assertAlmostEqual(editor.time.get(), 2 / 24)
            self.assertEqual([(r.path, r.start.get(), r.end.get()) for r in editor.phone_rows],
                             [(green, "0.5", "0.875"), (red, "0.083333", "0.291666"),
                              (red, "0.333333", "0.458333")])
            save_project(editor, project)
            editor.restore_project(project)
            self.assertEqual([(layer.track.start_frame, layer.track.end_frame) for layer in editor.auto_layers],
                             [(2, 6), (8, 10), (12, 20)])
            self.assertFalse(editor.phone_gaps)
            export_phone_screens(editor.clip, output, editor.auto_layers, 1)
            with av.open(str(output)) as video:
                colors = [f.to_ndarray(format="rgb24")[120, 75] for f in video.decode(video=0)]
            expected = np.zeros((24, 3))
            expected[2:7, 0] = expected[8:11, 0] = expected[12:21, 1] = 255
            np.testing.assert_allclose(colors, expected, atol=8)

    def test_gap_review_keeps_recording_start_and_unmatched_screenshot(self) -> None:
        editor = make_editor(self)
        editor.tool.set("Phone")
        editor.change_tool("Phone")
        editor.clip = Clip(Path("preview.mp4"), 320, 240, 15, 24)
        recording, screenshot = Path("recording.mp4"), Path("missing.png")
        editor.add_phone_row(recording, "9", "9.125")
        editor.add_phone_row(screenshot, "9.125", "10")
        quad = ((50., 20.), (150., 20.), (150., 220.), (50., 220.))
        track = ScreenTrack(216, 218, Fraction(24), (None, quad, quad))
        missing = ScreenTrack(219, 239, Fraction(24), (None,) * 21)
        image = Image.new("RGB", (100, 200))
        task: Future[list[ScreenLayer]] = Future()
        task.set_result([ScreenLayer(image, track, recording), ScreenLayer(image, missing, screenshot)])
        editor.phone_track_task = task
        with patch.object(editor, "redraw"), patch("cleanup.messagebox.showwarning") as warning:
            editor.finish_phone_tracking(task)
            warning.assert_called_once()
            self.assertEqual([layer.track for layer in editor.auto_layers], [track, missing])
            self.assertEqual([(r.start.get(), r.end.get()) for r in editor.phone_rows],
                             [("9", "9.125"), ("9.125", "10")])
            self.assertEqual(editor.phone_gaps, [(9, 217 / 24), (219 / 24, 10)])
            self.assertAlmostEqual(editor.time.get(), 9)
            self.assertEqual(editor.phone_prev_gap.cget("state"), "disabled")
            editor.phone_next_gap.invoke()
            self.assertAlmostEqual(editor.time.get(), 219 / 24)
            self.assertEqual(editor.phone_next_gap.cget("state"), "disabled")
            editor.phone_prev_gap.invoke()
            self.assertAlmostEqual(editor.time.get(), 9)
            editor.invalidate_auto()
            self.assertFalse(editor.phone_gap_bar.winfo_manager())

    def test_cinematic_times_are_local_or_offset_for_the_merged_ad(self) -> None:
        image = Path("03-13-15-web-report.png")
        self.assertEqual(suggested_times(image, 15), ("13", "15"))
        self.assertEqual(suggested_times(image, 60), ("43", "45"))
        self.assertEqual(suggested_times(Path("ordinary-photo.jpg"), 60), ("", ""))

    def test_absolute_media_names_preserve_fractional_frame_boundaries(self) -> None:
        for name, expected in [
            ("006.583333-009.041666-punch.png", (158, 217)),
            ("018.833333-020-chat.png", (452, 480)),
            ("020-025-attendance.png", (480, 600)),
            ("025-030-salary.png", (600, 720)),
            ("020-030-phone.mp4", (480, 720)),
        ]:
            with self.subTest(name=name):
                start, end = suggested_times(Path(name), 30)
                self.assertEqual(frame_range(float(start), float(end), 30, 24), expected)
        self.assertEqual(suggested_times(Path("000-003-intro.png"), 120), ("0", "3"))
        self.assertEqual(suggested_times(Path("020-019-backwards.png"), 30), ("", ""))
        self.assertEqual(suggested_times(Path("020-030.1-too-long.mp4"), 30), ("", ""))

    def test_auto_reacquires_after_cut_and_exports_adjacent_screens_with_gaps(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            source, output = folder / "source.mp4", folder / "output.mp4"
            red, green = folder / "first.png", folder / "second.jpg"
            Image.new("RGB", (100, 200), "red").save(red)
            Image.new("RGB", (100, 200), "lime").save(green)
            with av.open(str(source), mode="w") as video:
                stream = video.add_stream("libx264", rate=8)
                stream.codec_context.width, stream.codec_context.height = 320, 240
                stream.codec_context.pix_fmt = "yuv420p"
                for i in range(120):
                    pixels = np.full((240, 320, 3), 35, dtype=np.uint8)
                    if i not in (90, 91):
                        x = 20 + i % 8 if i < 96 else 190
                        cv2.rectangle(pixels, (x, 20), (x+100, 220), (155, 155, 155), -1)
                    for packet in stream.encode(av.VideoFrame.from_ndarray(pixels, format="rgb24")):
                        video.mux(packet)
                for packet in stream.encode():
                    video.mux(packet)

            with self.assertRaisesRegex(ValueError, "overlap"):
                auto_track_screens(source, [ScreenCue(red, 9, 13), ScreenCue(green, 12, 15)])
            layer, = auto_track_screens(source, [ScreenCue(red, 9, 15)])
            self.assertEqual(layer.track.missing_ranges(), [(11.25, 11.5)])
            self.assertIsNone(layer.track.corners_at(71))
            self.assertIsNone(layer.track.corners_at(120))
            np.testing.assert_allclose(layer.track.corners_at(95)[0], (27, 20), atol=2)
            np.testing.assert_allclose(layer.track.corners_at(96)[0], (190, 20), atol=2)

            layers = auto_track_screens(source, [ScreenCue(green, 12, 15), ScreenCue(red, 9, 12)])
            export_phone_screens(MergeClip.open(source), output, layers, 1)
            with av.open(str(output)) as video:
                frames = [f.to_ndarray(format="rgb24")[120] for f in video.decode(video=0)]
            self.assertEqual(len(frames), 120)
            for i, x, color in ((71, 70, (155, 155, 155)), (72, 70, (255, 0, 0)),
                                (90, 70, (35, 35, 35)), (95, 70, (255, 0, 0)),
                                (96, 70, (35, 35, 35)), (96, 240, (0, 255, 0)),
                                (119, 240, (0, 255, 0))):
                np.testing.assert_allclose(frames[i][x], color, atol=10)

    def test_auto_rejects_ambiguous_phones_and_fits_landscape_glass(self) -> None:
        gray = np.full((240, 320), 20, dtype=np.uint8)
        for x in (25, 190):
            cv2.rectangle(gray, (x, 20), (x+100, 220), 150, -1)
        self.assertIsNone(detect_screen(gray))
        gray.fill(20)
        corners = np.int32([(32, 43), (280, 32), (297, 178), (28, 183)])
        cv2.fillConvexPoly(gray, corners, 150)
        np.testing.assert_allclose(detect_screen(gray, landscape=True), corners, atol=2)

    def test_auto_stays_still_then_follows_a_phone_reversing_direction(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "motion.mp4"
            image = Path(directory) / "screen.png"
            Image.new("RGB", (100, 200), "white").save(image)
            shifts = [0] * 12 + [4, 8, 12, 16, 12, 8, 4, 0] + [0] * 4
            with av.open(str(source), mode="w") as video:
                stream = video.add_stream("libx264", rate=24)
                stream.codec_context.width, stream.codec_context.height = 260, 360
                stream.codec_context.pix_fmt = "yuv420p"
                for shift in shifts:
                    pixels = np.full((360, 260, 3), 125, dtype=np.uint8)
                    pixels[24:337, 54+shift:207+shift] = 35
                    pixels[30:331, 60+shift:201+shift] = 180
                    frame = av.VideoFrame.from_ndarray(pixels, format="rgb24")
                    for packet in stream.encode(frame):
                        video.mux(packet)
                for packet in stream.encode():
                    video.mux(packet)

            layer, = auto_track_screens(source, [ScreenCue(image, 0, 1)])
            self.assertEqual(layer.track.missing_ranges(), [])
            corners = np.asarray(layer.track.quads)
            self.assertLess(np.ptp(corners[:12], axis=0).max(), .2)
            expected = corners[0] + np.column_stack((shifts, np.zeros(len(shifts))))[:, None, :]
            np.testing.assert_allclose(corners, expected, atol=.35)

    def test_moving_finger_cannot_shake_a_stationary_or_panning_phone(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            source, image = Path(directory) / "tap.mp4", Path(directory) / "screen.png"
            Image.new("RGB", (120, 240), "blue").save(image)
            shifts = [0] * 12 + list(range(1, 13))
            with av.open(str(source), mode="w") as video:
                stream = video.add_stream("libx264", rate=24)
                stream.codec_context.width, stream.codec_context.height = 320, 480
                stream.codec_context.pix_fmt = "yuv420p"
                for i, shift in enumerate(shifts):
                    gray = np.full((480, 320), 190, np.uint8)
                    cv2.rectangle(gray, (70, 46), (250, 434), 23, -1)
                    cv2.rectangle(gray, (78, 54), (242, 426), 122, -1)
                    tip = (240 + round(12 * np.sin(i * .4)), 328 + round(18 * np.cos(i * .4)))
                    cv2.line(gray, tip, (270, 424), 164, 48)
                    cv2.circle(gray, tip, 12, 193, -1)
                    pixels = np.roll(cv2.GaussianBlur(gray, (5, 5), 1.2), shift, axis=1)
                    for packet in stream.encode(av.VideoFrame.from_ndarray(pixels, format="gray")):
                        video.mux(packet)
                for packet in stream.encode():
                    video.mux(packet)

            layer, = auto_track_screens(source, [ScreenCue(image, 0, 1)])
            self.assertFalse(layer.track.missing_ranges())
            corners = np.asarray(layer.track.quads)
            corners[:, :, 0] -= np.asarray(shifts)[:, None]
            self.assertLess(np.ptp(corners, axis=0).max(), .5)

    def test_dim_glass_keeps_tracking_only_while_the_edges_are_visible(self) -> None:
        gray = np.full((360, 260), 160, dtype=np.uint8)
        cv2.rectangle(gray, (54, 24), (206, 336), 57, -1)
        cv2.rectangle(gray, (60, 30), (200, 330), 92, -1)
        corners = detect_screen(gray)
        self.assertIsNotNone(corners)
        cv2.rectangle(gray, (60, 30), (200, 330), 79, -1)
        moved = detect_screen(np.roll(gray, 1, axis=1), previous=corners)
        np.testing.assert_allclose(moved, [(61, 30), (201, 30), (201, 330), (61, 330)], atol=2)
        self.assertIsNone(detect_screen(np.full_like(gray, 80), previous=moved))

    def test_dark_toolbar_is_part_of_the_phone_display(self) -> None:
        gray = np.full((360, 260), 180, dtype=np.uint8)
        cv2.rectangle(gray, (54, 24), (206, 336), 35, -1)
        cv2.rectangle(gray, (60, 30), (200, 330), 200, -1)
        cv2.rectangle(gray, (60, 30), (200, 72), 69, -1)
        np.testing.assert_allclose(detect_screen(gray), [(60, 30), (200, 30), (200, 330), (60, 330)], atol=2)

    def test_reflective_rim_does_not_extend_the_top_of_the_glass(self) -> None:
        gray = np.full((640, 440), 44, np.uint8)
        cv2.rectangle(gray, (120, 65), (320, 556), 22, -1)
        cv2.rectangle(gray, (128, 77), (312, 542), 121, -1)
        previous = detect_screen(gray)
        cv2.line(gray, (133, 65), (307, 65), 135, 3)
        for prior in (None, previous):
            np.testing.assert_allclose(detect_screen(gray, previous=prior),
                                       [(128, 77), (312, 77), (312, 542), (128, 542)], atol=2)

    def test_finds_tilted_glass_when_a_hand_hides_one_corner(self) -> None:
        gray = np.full((640, 440), 169, np.uint8)
        cv2.rectangle(gray, (120, 65), (320, 556), 22, -1)
        cv2.rectangle(gray, (128, 77), (312, 542), 121, -1)
        cv2.circle(gray, (300, 390), 30, 169, -1)
        cv2.rectangle(gray, (275, 400), (439, 600), 169, -1)
        rotation = cv2.getRotationMatrix2D((220, 320), -12, 1)
        tilted = cv2.warpAffine(gray, rotation, (440, 640), borderValue=169)
        glass = np.float32([(128, 77), (312, 77), (312, 542), (128, 542)])
        np.testing.assert_allclose(detect_screen(tilted), cv2.transform(glass[None], rotation)[0], atol=2)

    def test_foreground_protection_keeps_sleeve_but_not_isolated_marks_on_grey_glass(self) -> None:
        frame = np.full((300, 200, 3), 20, np.uint8)
        frame[30:270, 40:160] = 125
        frame[210:, :77] = (165, 176, 190)
        frame[80:100, 80:100] = (165, 176, 190)
        corners = ((40, 30), (160, 30), (160, 270), (40, 270))
        image = Image.new("RGB", (120, 240), "blue")
        result = composite_frame(frame, image, corners, 1, ScreenEffects(protect_fingers=True))
        np.testing.assert_array_equal(result[225, 60], frame[225, 60])
        np.testing.assert_array_equal(result[90, 90], (0, 0, 255))

    def test_finger_protection_ignores_broad_dissolve_tint_but_keeps_a_hand(self) -> None:
        frame = np.full((300, 200, 3), 20, np.uint8)
        frame[30:270, 40:160] = 125
        corners = ((40, 30), (160, 30), (160, 270), (40, 270))
        image = Image.new("RGB", (120, 240), "blue")
        for color, expected in [((145, 132, 128), (0, 0, 255)), ((185, 121, 91), (185, 121, 91))]:
            frame[75:192, :98] = color
            result = composite_frame(frame, image, corners, 1, ScreenEffects(protect_fingers=True))
            np.testing.assert_array_equal(result[110, 80], expected)

    def test_grey_display_inside_bezel_keeps_photo_proportions(self) -> None:
        gray = np.full((640, 360), 225, dtype=np.uint8)
        cv2.rectangle(gray, (76, 110), (285, 550), 10, -1)
        cv2.rectangle(gray, (86, 120), (275, 540), 125, -1)
        for point in ((96, 130), (265, 130), (265, 530), (96, 530)):
            cv2.circle(gray, point, 4, 10, -1)
        corners = detect_screen(gray)
        if corners is None:
            self.fail("Expected a clear display inside the bezel.")
        np.testing.assert_allclose(corners, [(86, 120), (275, 120), (275, 540), (86, 540)], atol=2)
        track = ScreenTrack(0, 0, Fraction(24), (tuple((float(x), float(y)) for x, y in corners),))
        photo = Image.new("RGB", (120, 160), "white")
        layer = ScreenLayer(photo, track)
        result = composite_frame(np.zeros((640, 360, 3), np.uint8), layer.fitted_image, corners, 1)
        _, _, width, height = cv2.boundingRect(np.uint8(result[:, :, 0] > 128))
        self.assertAlmostEqual(width / height, photo.width / photo.height, delta=.02)

    def test_tracks_moving_screen_and_exports_with_original_audio(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            video_only = folder / "video-only.mp4"
            source = folder / "source.mp4"
            output = folder / "replaced.mp4"
            initial = np.float32(((80, 40), (200, 40), (200, 200), (80, 200)))
            rng = np.random.default_rng(42)
            screen_texture = np.full((160, 120, 3), 180, dtype=np.uint8)
            for index in range(35):
                point = (int(rng.integers(8, 112)), int(rng.integers(8, 152)))
                cv2.circle(screen_texture, point, 3, (20 + index, 30, 220 - index), -1)
            source_corners = np.float32(((0, 0), (119, 0), (119, 159), (0, 159)))

            with av.open(str(video_only), mode="w") as container:
                stream = container.add_stream("libx264", rate=12)
                stream.codec_context.width, stream.codec_context.height = 320, 240
                stream.codec_context.pix_fmt = "yuv420p"
                for frame_number in range(24):
                    offset = np.float32((frame_number * 1.5, frame_number * 0.5))
                    corners = initial + offset
                    transform = cv2.getPerspectiveTransform(source_corners, corners)
                    warped = cv2.warpPerspective(screen_texture, transform, (320, 240))
                    mask = cv2.warpPerspective(np.full((160, 120), 255, dtype=np.uint8),
                                               transform, (320, 240))
                    pixels = np.full((240, 320, 3), (24, 34, 48), dtype=np.uint8)
                    pixels[mask > 0] = warped[mask > 0]
                    frame = av.VideoFrame.from_ndarray(pixels, format="rgb24")
                    for packet in stream.encode(frame):
                        container.mux(packet)
                for packet in stream.encode():
                    container.mux(packet)

            run_ffmpeg(["-i", str(video_only), "-f", "lavfi", "-i",
                        "sine=frequency=440:sample_rate=48000:duration=2",
                        "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac",
                        "-shortest", str(source)])
            track = track_screen(source, initial, 0, 1.5)
            last = track.corners_at(track.end_frame)
            self.assertIsNotNone(last)
            self.assertIsNone(track.corners_at(18))
            np.testing.assert_allclose(last, initial + (25.5, 8.5), atol=4)

            screen = Image.new("RGBA", (120, 160), (245, 20, 20, 255))
            export_phone_screens(MergeClip.open(source), output, [ScreenLayer(screen, track)], 0.92)
            with av.open(str(output)) as result:
                self.assertEqual((result.streams.video[0].codec_context.width,
                                  result.streams.video[0].codec_context.height), (320, 240))
                self.assertTrue(result.streams.audio)
                self.assertAlmostEqual(float(result.streams.video[0].duration
                                             * result.streams.video[0].time_base), 2, delta=1 / 12)
                stream = result.streams.video[0]
                result.seek(round(1 / float(stream.time_base)), stream=stream)
                frame = next(frame for frame in result.decode(stream)
                             if frame.pts * stream.time_base >= 1)
                center = frame.to_ndarray(format="rgb24")[125, 150]
                self.assertGreater(int(center[0]), 180)
                self.assertLess(int(center[1]), 70)

    def test_composite_warps_only_inside_selected_quad(self) -> None:
        frame = np.zeros((120, 160, 3), dtype=np.uint8)
        screen = Image.new("RGBA", (40, 60), (200, 20, 10, 255))
        corners = ((40, 20), (100, 20), (100, 100), (40, 100))
        result = composite_frame(frame, screen, corners)
        self.assertGreater(int(result[60, 70, 0]), 170)
        self.assertLess(int(result[60, 70, 1]), 40)
        np.testing.assert_array_equal(result[5, 5], (0, 0, 0))

    def test_small_screen_detail_does_not_flash_during_subpixel_motion(self) -> None:
        frame = np.zeros((120, 80, 3), dtype=np.uint8)
        stripes = np.tile(np.arange(161, dtype=np.uint8) % 2 * 255, (321, 1))
        screen = Image.fromarray(stripes)
        corners = np.float32(((20, 20), (60, 20), (60, 100), (20, 100)))
        for shift in (0, .25, .5, .75):
            result = composite_frame(frame, screen, corners + (shift, 0), 1)
            np.testing.assert_allclose(result[30:90, 25:55], 127.5, atol=1)

    def test_rejects_crossed_screen_corners(self) -> None:
        with self.assertRaisesRegex(ValueError, "cross over"):
            validate_corners(((20, 20), (100, 100), (100, 20), (20, 100)), 160, 120)


if __name__ == "__main__":
    unittest.main()
