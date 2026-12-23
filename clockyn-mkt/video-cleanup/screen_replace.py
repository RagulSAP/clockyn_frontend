"""Perspective tracking and replacement of a phone's display in video."""

import subprocess
import tempfile
from collections.abc import Callable, Sequence
from concurrent.futures import CancelledError
from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path
from threading import Event

import av
import cv2
import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageChops, ImageDraw


@dataclass(frozen=True)
class ScreenTrack:
    start_frame: int
    end_frame: int
    fps: Fraction
    quads: tuple[tuple[tuple[float, float], ...], ...]

    def corners_at(self, frame: int) -> np.ndarray | None:
        if not self.start_frame <= frame <= self.end_frame:
            return None
        return np.asarray(self.quads[frame - self.start_frame], dtype=np.float32)


def validate_corners(corners: Sequence[Sequence[float]], width: int, height: int) -> np.ndarray:
    points = np.asarray(corners, dtype=np.float32)
    if points.shape != (4, 2) or not np.isfinite(points).all():
        raise ValueError("Click four screen corners clockwise, starting at the top-left.")
    if (points[:, 0].min() < 0 or points[:, 0].max() >= width
            or points[:, 1].min() < 0 or points[:, 1].max() >= height):
        raise ValueError("All four screen corners must be inside the video.")
    contour = np.round(points).astype(np.int32)
    if not cv2.isContourConvex(contour) or abs(cv2.contourArea(contour)) < 64:
        raise ValueError("The four points must outline a visible screen, not cross over each other.")
    return points


def _features(gray: np.ndarray, corners: np.ndarray) -> np.ndarray:
    mask = np.zeros(gray.shape, dtype=np.uint8)
    center = corners.mean(axis=0)
    expanded = center + (corners - center) * 1.12
    cv2.fillConvexPoly(mask, np.round(expanded).astype(np.int32), 255)
    inner = center + (corners - center) * 0.72
    inner_mask = np.zeros(gray.shape, dtype=np.uint8)
    cv2.fillConvexPoly(inner_mask, np.round(inner).astype(np.int32), 255)
    mask[inner_mask > 0] = 0
    points = cv2.goodFeaturesToTrack(gray, maxCorners=240, qualityLevel=0.008,
                                     minDistance=5, blockSize=7, mask=mask)
    if points is None or len(points) < 8:
        cv2.fillConvexPoly(mask, np.round(expanded).astype(np.int32), 255)
        points = cv2.goodFeaturesToTrack(gray, maxCorners=240, qualityLevel=0.008,
                                         minDistance=5, blockSize=7, mask=mask)
    if points is None or len(points) < 8:
        raise ValueError("Not enough visible detail around the screen to track it. "
                         "Choose a clearer frame.")
    return points.astype(np.float32)


def track_screen(path: Path, corners: Sequence[Sequence[float]], start: float, end: float,
                 progress: Callable[[float], None] | None = None) -> ScreenTrack:
    if start < 0 or end <= start:
        raise ValueError("Choose a screen start and a later end time.")
    quads: list[tuple[tuple[float, float], ...]] = []
    with av.open(str(path)) as container:
        if not container.streams.video:
            raise ValueError("The selected file has no video stream.")
        stream = container.streams.video[0]
        fps = stream.average_rate
        if not fps or fps <= 0:
            raise ValueError("Cannot determine the video's frame rate.")
        width, height = stream.codec_context.width, stream.codec_context.height
        start_frame, end_frame = round(start * fps), round(end * fps)
        if start_frame < 0 or end_frame <= start_frame:
            raise ValueError("The selected screen tracking range is too short.")
        previous_gray: np.ndarray | None = None
        points: np.ndarray | None = None
        current_corners = validate_corners(corners, width, height)
        total = end_frame - start_frame
        for frame_number, frame in enumerate(container.decode(stream)):
            if frame_number < start_frame:
                continue
            if frame_number > end_frame:
                break
            if frame.rotation % 360:
                raise ValueError("Rotate this video and save it before tracking its screen.")
            gray = frame.to_ndarray(format="gray")
            if previous_gray is None:
                points = _features(gray, current_corners)
                quads.append(tuple(tuple(map(float, point)) for point in current_corners))
            else:
                assert points is not None
                moved, status, errors = cv2.calcOpticalFlowPyrLK(
                    previous_gray, gray, points, None, winSize=(21, 21), maxLevel=3,
                    criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01),
                )
                if moved is None or status is None or errors is None:
                    raise ValueError(f"Screen tracking lost at {frame_number / float(fps):.2f}s.")
                valid = (status.reshape(-1) == 1) & (errors.reshape(-1) < 40)
                before, after = points.reshape(-1, 2)[valid], moved.reshape(-1, 2)[valid]
                matrix, inliers = cv2.findHomography(before, after, cv2.RANSAC, 3.0)
                if matrix is None or inliers is None or int(inliers.sum()) < 6:
                    raise ValueError(f"Screen tracking lost at {frame_number / float(fps):.2f}s. "
                                     "Choose a shorter shot or a clearer starting frame.")
                current_corners = cv2.perspectiveTransform(current_corners[None, :, :], matrix)[0]
                if (not np.isfinite(current_corners).all()
                        or not cv2.isContourConvex(np.round(current_corners).astype(np.int32))
                        or abs(cv2.contourArea(np.round(current_corners).astype(np.int32))) < 64):
                    raise ValueError(f"The tracked screen became ambiguous at {frame_number / float(fps):.2f}s.")
                inlier_points = after[inliers.reshape(-1) == 1]
                points = inlier_points.reshape(-1, 1, 2).astype(np.float32)
                if len(points) < 24:
                    points = _features(gray, current_corners)
                quads.append(tuple(tuple(map(float, point)) for point in current_corners))
            previous_gray = gray
            if progress and frame_number % 12 == 0:
                progress(min(1.0, (frame_number - start_frame) / total))
        if len(quads) != end_frame - start_frame + 1:
            raise ValueError("The chosen tracking range extends beyond the video.")
    if progress:
        progress(1.0)
    return ScreenTrack(start_frame, end_frame, fps, tuple(quads))


def composite_frame(frame: np.ndarray, screen: Image.Image, corners: Sequence[Sequence[float]],
                    opacity: float = 0.92) -> np.ndarray:
    if frame.ndim != 3 or frame.shape[2] != 3:
        raise ValueError("Expected an RGB video frame.")
    if not 0 < opacity <= 1:
        raise ValueError("Screen opacity must be greater than 0 and at most 1.")
    height, width = frame.shape[:2]
    target = validate_corners(corners, width, height)
    premultiplied, alpha = _prepare_screen(screen)
    return _composite_prepared(frame, premultiplied, alpha, target, opacity)


def _prepare_screen(screen: Image.Image) -> tuple[np.ndarray, np.ndarray]:
    source = screen.convert("RGBA")
    source_width, source_height = source.size
    if source_width < 2 or source_height < 2:
        raise ValueError("Choose a valid screen image.")
    mask = Image.new("L", source.size, 0)
    radius = max(1, round(min(source.size) * 0.035))
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, source_width - 1, source_height - 1),
                                           radius=radius, fill=255)
    source.putalpha(ImageChops.multiply(source.getchannel("A"), mask))
    pixels = np.asarray(source, dtype=np.float32) / 255
    return pixels[:, :, :3] * pixels[:, :, 3:4], pixels[:, :, 3]


def _composite_prepared(frame: np.ndarray, premultiplied: np.ndarray, alpha: np.ndarray,
                        target: np.ndarray, opacity: float) -> np.ndarray:
    height, width = frame.shape[:2]
    source_height, source_width = alpha.shape
    start = np.float32(((0, 0), (source_width - 1, 0),
                        (source_width - 1, source_height - 1), (0, source_height - 1)))
    transform = cv2.getPerspectiveTransform(start, target)
    warped_rgb = cv2.warpPerspective(premultiplied, transform,
                                     (width, height), flags=cv2.INTER_LINEAR)
    warped_alpha = cv2.warpPerspective(alpha, transform, (width, height),
                                       flags=cv2.INTER_LINEAR) * opacity
    result = frame.astype(np.float32) * (1 - warped_alpha[:, :, None])
    result += warped_rgb * opacity * 255
    return np.clip(result, 0, 255).astype(np.uint8)


def render_screen_replacement(source: Path, output: Path, screen: Image.Image, track: ScreenTrack,
                              opacity: float = 0.92, progress: Callable[[float], None] | None = None,
                              cancel: Event | None = None) -> None:
    if not 0 < opacity <= 1:
        raise ValueError("Screen opacity must be greater than 0 and at most 1.")
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    with av.open(str(source)) as container:
        if not container.streams.video:
            raise ValueError("The selected file has no video stream.")
        stream = container.streams.video[0]
        width, height = stream.codec_context.width, stream.codec_context.height
        if stream.average_rate != track.fps:
            raise ValueError("The source video changed after tracking. Track the screen again.")
        rate = f"{track.fps.numerator}/{track.fps.denominator}"
        command = [
            ffmpeg, "-v", "error", "-xerror",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-video_size", f"{width}x{height}",
            "-framerate", rate, "-i", "pipe:0", "-i", str(source),
            "-map", "0:v:0", "-map", "1:a?", "-c:v", "libx264", "-crf", "17",
            "-preset", "fast", "-pix_fmt", "yuv420p", "-c:a", "copy", "-shortest",
            "-movflags", "+faststart", str(output),
        ]
        total_frames = stream.frames
        if not total_frames and stream.duration and stream.time_base:
            total_frames = round(float(stream.duration * stream.time_base) * float(track.fps))
        premultiplied, alpha = _prepare_screen(screen)
        with tempfile.TemporaryFile() as errors:
            process = subprocess.Popen(
                command, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=errors,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            try:
                assert process.stdin is not None
                for frame_number, video_frame in enumerate(container.decode(stream)):
                    if cancel and cancel.is_set():
                        raise CancelledError()
                    if video_frame.rotation % 360:
                        raise ValueError("Rotate this video and save it before replacing its screen.")
                    pixels = video_frame.to_ndarray(format="rgb24")
                    corners = track.corners_at(frame_number)
                    if corners is not None:
                        target = validate_corners(corners, width, height)
                        pixels = _composite_prepared(pixels, premultiplied, alpha, target, opacity)
                    process.stdin.write(pixels.tobytes())
                    if progress and frame_number % 12 == 0 and total_frames:
                        progress(min(1.0, (frame_number + 1) / total_frames))
                process.stdin.close()
                return_code = process.wait()
                errors.seek(0)
                message = errors.read().decode(errors="replace").strip()
                if return_code:
                    raise RuntimeError(message or "FFmpeg could not encode the screen replacement.")
            except BaseException:
                if process.poll() is None:
                    process.kill()
                    process.wait()
                raise
    if progress:
        progress(1.0)
