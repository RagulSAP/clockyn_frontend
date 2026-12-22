import tempfile
import unittest
from pathlib import Path

from cleanup import Clip, export, preview, run_ffmpeg, selection


class CleanupTests(unittest.TestCase):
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

            def audio(path: Path) -> bytes:
                return run_ffmpeg(["-i", str(path), "-vn", "-c:a", "copy", "-f", "adts", "-"])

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


if __name__ == "__main__":
    unittest.main()
