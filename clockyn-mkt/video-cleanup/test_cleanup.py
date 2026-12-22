import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np
from PIL import Image

import reconstruct
from cleanup import Clip, Region, export, preview, run_ffmpeg, selection
from logo import Logo, load_image


class CleanupTests(unittest.TestCase):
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
