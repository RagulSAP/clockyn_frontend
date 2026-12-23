import tempfile
import unittest
from pathlib import Path

import av
import cv2
import numpy as np
from PIL import Image

from cleanup import MergeClip, export_phone_screen, run_ffmpeg
from screen_replace import composite_frame, track_screen, validate_corners


class ScreenReplaceTests(unittest.TestCase):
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
            np.testing.assert_allclose(last, initial + (27, 9), atol=4)

            screen = Image.new("RGBA", (120, 160), (245, 20, 20, 255))
            export_phone_screen(MergeClip.open(source), output, screen, track, 0.92)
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

    def test_rejects_crossed_screen_corners(self) -> None:
        with self.assertRaisesRegex(ValueError, "cross over"):
            validate_corners(((20, 20), (100, 100), (100, 20), (20, 100)), 160, 120)


if __name__ == "__main__":
    unittest.main()
