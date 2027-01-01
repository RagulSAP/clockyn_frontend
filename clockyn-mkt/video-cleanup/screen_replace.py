"""Perspective tracking and replacement of a phone's display in video."""

import math
import re
import subprocess
import tempfile
from collections.abc import Callable, Generator, Iterator, Sequence
from concurrent.futures import CancelledError
from contextlib import closing
from dataclasses import dataclass
from fractions import Fraction
from functools import cached_property
from pathlib import Path
from threading import Event

import av
import cv2
import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageOps

from logo import load_image


@dataclass(frozen=True)
class ScreenCue:
    path: Path
    start: float
    end: float


def suggested_times(path: Path, duration: float) -> tuple[str, str]:
    absolute = re.fullmatch(r"(\d{3,}(?:\.\d+)?)-(\d{3,}(?:\.\d+)?)-.+", path.stem)
    if absolute:
        first, stop = absolute.groups()
        if 0 <= float(first) < float(stop) <= duration:
            return re.sub(r"^0+(?=\d)", "", first), re.sub(r"^0+(?=\d)", "", stop)
        return "", ""
    match = re.fullmatch(r"0([1-4])-(\d{2})-(\d{2})-.+", path.stem)
    if not match:
        return "", ""
    clip, start, end = map(int, match.groups())
    if not 0 <= start < end <= 15:
        return "", ""
    offset = (clip - 1) * 15 if abs(duration - 60) < 0.5 else 0
    return str(start + offset), str(end + offset)


def frame_range(start: float, end: float, duration: float, fps: float) -> tuple[int, int]:
    if not 0 <= start < end <= duration:
        raise ValueError(f"Choose a start and a later stop between 0 and {duration:g} seconds.")
    first, stop = (math.ceil(t * fps - 1e-6) for t in (start, end))
    if first >= stop:
        raise ValueError("The selected range does not contain a video frame.")
    return first, stop


Quad = tuple[tuple[float, float], ...]


@dataclass(frozen=True)
class ScreenTrack:
    start_frame: int
    end_frame: int
    fps: Fraction
    quads: tuple[Quad | None, ...]

    def corners_at(self, frame: int) -> np.ndarray | None:
        if not self.start_frame <= frame <= self.end_frame:
            return None
        corners = self.quads[frame - self.start_frame]
        return None if corners is None else np.asarray(corners, dtype=np.float32)

    def _frame_ranges(self, *, missing: bool) -> Iterator[tuple[int, int]]:
        start = None
        for frame, corners in enumerate(self.quads, self.start_frame):
            if (corners is None) == missing:
                if start is None:
                    start = frame
            elif start is not None:
                yield start, frame
                start = None
        if start is not None:
            yield start, self.end_frame + 1

    def missing_ranges(self) -> list[tuple[float, float]]:
        return [(float(first / self.fps), float(stop / self.fps))
                for first, stop in self._frame_ranges(missing=True)]

    def detected_runs(self) -> Iterator["ScreenTrack"]:
        for first, stop in self._frame_ranges(missing=False):
            quads = self.quads[first - self.start_frame:stop - self.start_frame]
            yield ScreenTrack(first, stop - 1, self.fps, quads)


@dataclass(frozen=True)
class ScreenLayer:
    image: Image.Image
    track: ScreenTrack
    path: Path | None = None

    @cached_property
    def fitted_size(self) -> tuple[int, int]:
        points = np.float32([q for q in self.track.quads if q is not None])
        if not len(points):
            raise ValueError("No display found in this time range.")
        lengths = np.linalg.norm(np.roll(points, -1, axis=1) - points, axis=2)
        widths, heights = lengths[:, ::2].mean(1), lengths[:, 1::2].mean(1)
        # Keep one stable fit across the shot; do not stretch the UI or crop its controls.
        ratio = float(np.median(widths / heights))
        width = max(2, min(round(max(widths) * 1.5), max(self.image.width, round(self.image.height * ratio))))
        height = max(2, round(width / ratio))
        return width, height

    def fit(self, image: Image.Image) -> Image.Image:
        return ImageOps.pad(image, self.fitted_size, Image.Resampling.LANCZOS, color="#101010")

    @cached_property
    def fitted_image(self) -> Image.Image:
        return self.fit(self.image)


def _recording_frames(path: Path, start: float) -> Generator[tuple[float, av.VideoFrame], None, None]:
    with av.open(str(path)) as source:
        if not source.streams.video:
            raise ValueError(f"{path.name}: choose an MP4 with a video stream.")
        stream = source.streams.video[0]
        if not stream.time_base or not stream.duration:
            raise ValueError(f"{path.name}: cannot read recording timing.")
        origin = stream.start_time or 0
        if start > 0:
            source.seek(origin + min(int(start / stream.time_base), stream.duration - 1), stream=stream)
        for frame in source.decode(stream):
            if frame.pts is None or frame.rotation % 90:
                raise ValueError(f"{path.name}: invalid frame timing or unsupported rotation.")
            yield float((frame.pts - origin) * stream.time_base), frame


def _recording_image(frame: av.VideoFrame) -> Image.Image:
    return Image.fromarray(np.rot90(frame.to_ndarray(format="rgb24"), frame.rotation // 90))


def load_screen(path: Path) -> Image.Image:
    if path.suffix.lower() != ".mp4":
        return load_image(path)
    with closing(_recording_frames(path, 0)) as frames:
        first = next(frames, None)
        if first is None:
            raise ValueError(f"{path.name}: no recording frames found.")
        return _recording_image(first[1])


@dataclass(frozen=True)
class ScreenEffects:
    protect_fingers: bool = False
    cinematic: bool = False


class ScreenRenderer:
    """Keep just the active recording and one look-ahead frame, even for long exports."""

    def __init__(self, layers: Sequence[ScreenLayer], opacity: float, effects: ScreenEffects):
        if not 0 < opacity <= 1:
            raise ValueError("Screen opacity must be greater than 0 and at most 1.")
        self.layers = layers
        self.opacity = opacity
        self.effects = effects
        self.active: ScreenLayer | None = None
        self.frames: Generator[tuple[float, av.VideoFrame], None, None] | None = None
        self.next_frame: tuple[float, av.VideoFrame] | None = None
        self.screen: np.ndarray | None = None
        self.last = -1

    def close(self) -> None:
        if self.frames is not None:
            self.frames.close()
        self.frames = self.next_frame = self.active = self.screen = None

    def render(self, pixels: np.ndarray, number: int) -> np.ndarray:
        for layer in self.layers:
            corners = layer.track.corners_at(number)
            if corners is None:
                continue
            time = float((number - layer.track.start_frame) / layer.track.fps)
            if self.active is not layer or number < self.last:
                self.close()
                self.active = layer
                if layer.path and layer.path.suffix.lower() == ".mp4":
                    self.frames = _recording_frames(layer.path, time)
                    self.next_frame = next(self.frames, None)
                    if self.next_frame is None:
                        raise ValueError(f"{layer.path.name}: no recording frames found.")
                else:
                    self.screen = _prepare_screen(layer.fitted_image)
            self.last = number
            if self.frames is not None:
                current = None
                while self.next_frame and (self.next_frame[0] <= time + 1e-7 or
                                           (current is None and self.screen is None)):
                    current = self.next_frame[1]
                    self.next_frame = next(self.frames, None)
                if current is not None:
                    self.screen = _prepare_screen(layer.fit(_recording_image(current)))
            assert self.screen is not None
            target = validate_corners(corners, pixels.shape[1], pixels.shape[0])
            return _composite_prepared(pixels, self.screen, target, self.opacity, self.effects)
        return pixels


def _refine_phone_top(gray: np.ndarray, points: np.ndarray) -> None:
    """A dark app toolbar can look like the bezel. Check for the full-width glass edge above it."""
    left, right = points[:2]
    width = np.linalg.norm(right - left)
    x = max(0, int(min(left[0], right[0]) - .16 * width))
    y = max(0, int(min(left[1], right[1]) - .42 * width))
    patch = gray[y:int(max(left[1], right[1]) + .12 * width),
                 x:int(max(left[0], right[0]) + .16 * width)]
    lines = cv2.createLineSegmentDetector(cv2.LSD_REFINE_NONE).detect(patch)[0]
    if lines is None:
        return
    sides = points[[3, 2]] - points[:2]
    best_depth = 3.
    best = None
    for line in lines:
        b, a = line.reshape(2, 2) + np.float32([x, y])
        span = np.linalg.norm(b - a)
        if not .72 * width < span < 1.08 * width or (b - a) @ (right - left) < .98 * width * span:
            continue
        normal = np.float32((a[1] - b[1], b[0] - a[0])) / span
        depth = (points[:2] - a) @ normal
        reach = sides @ normal
        if depth.min() < best_depth or depth.max() > .39 * width or reach.min() <= 0:
            continue
        projected = points[:2] - sides * (depth / reach)[:, None]
        if np.max(np.linalg.norm(projected - [a, b], axis=1)) > .17 * width:
            continue
        # A shiny rim has another dark band before the glass; a toolbar stays lit.
        offsets = np.r_[-2, 2:int(depth.min())].astype(np.float32)
        samples = np.linspace(a, b, 32)[:, None, :] + normal * offsets[:, None]
        values = cv2.remap(gray, samples.astype(np.float32), None, cv2.INTER_LINEAR)
        profile = np.median(values, axis=0)
        if profile[0] < 75 and profile[1:].min() > max(profile[0] + 16, profile[1] - 15):
            best, best_depth = projected, depth.min()
    if best is not None and best.min() > 0 and (best < np.array(gray.shape[::-1]) - 1).all():
        points[:2] = best


def _fit_edges(samples: np.ndarray, valid: np.ndarray) -> np.ndarray | None:
    lines = []
    for side, keep in zip(samples, valid):
        vx, vy, x, y = cv2.fitLine(side[keep].astype(np.float32), cv2.DIST_HUBER, 0, .01, .01).ravel()
        lines.append((-vy, vx, x * vy - y * vx))
    line_array = np.float32(lines)
    cross = np.cross(np.roll(line_array, 1, axis=0), line_array)
    if np.min(np.abs(cross[:, 2])) < .5:
        return None
    return cross[:, :2] / cross[:, 2:]


def _edge_quad(gray: np.ndarray, points: np.ndarray, *, tracking: bool = False,
               plate: bool = False) -> tuple[np.ndarray, float] | None:
    """Refine rounded contour corners using the straight glass-to-bezel transitions."""
    edges = np.roll(points, -1, axis=0) - points
    lengths = np.linalg.norm(edges, axis=1)
    normals = np.column_stack((-edges[:, 1], edges[:, 0])) / lengths[:, None]
    radius = (max(13, round(min(lengths) * .18)) if plate
              else max(5, round(min(lengths) * (.04 if tracking else .095))))
    depth = max(6, min(13, round(.08 * min(lengths)))) if plate else 6
    offsets = np.arange(-radius, radius + depth - 2, dtype=np.float32)
    samples = points[:, None, :] + edges[:, None, :] * np.linspace(.09, .91, 40)[None, :, None]
    grid = samples[:, :, None, :] + normals[:, None, None, :] * offsets[None, None, :, None]
    values = cv2.remap(gray, grid.reshape(-1, len(offsets), 2).astype(np.float32), None,
                       cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
    # Require the light side to continue into the display, not just a narrow metal highlight.
    count = len(offsets) - depth
    inside = np.minimum(values[:, 3:3+count], values[:, 6:6+count])
    top = slice(0, samples.shape[1])
    for step in range(7, depth + 1):
        inside[top] = np.minimum(inside[top], values[top, step:step+count])
    contrast = (inside - values[:, :count]).reshape(4, -1, count)
    # Prefer the closest strong edge when refining an already located bezel.
    distance = np.abs(offsets[:count] + 1.5)
    if plate:
        # A shiny outer rim can have more contrast than the glass. Prefer the edge that
        # leads into the flat screen, not a bright reflection or a corner marker.
        x, y = points.mean(0).astype(int)
        shade = np.median(gray[max(0, y-10):y+10, max(0, x-10):x+10])
        score = contrast - distance * 1.4 - .9 * np.abs(inside.reshape(contrast.shape) - shade)
        score[0] -= distance * (depth - 6) * 2
        strongest = score.argmax(axis=2)
    else:
        strongest = (contrast - distance * (3 if tracking else 0)).argmax(axis=2)
    outside = np.take_along_axis(values, strongest.reshape(-1, 1), axis=1).reshape(4, -1)
    # Locate the contrast peak between samples so the fit doesn't hop between whole pixels.
    neighbors = np.clip(strongest[:, :, None] + [-1, 0, 1], 0, contrast.shape[2] - 1)
    left, strength, right = np.moveaxis(np.take_along_axis(contrast, neighbors, axis=2), 2, 0)
    if plate:
        valid = (strength > 9) & (outside < 124)
    else:
        valid = (strength >= (16 if tracking else 24)) & (outside < 105)
    support = valid.mean()
    if valid.mean(axis=1).min() < (.15 if plate else .5) or support < (.55 if plate else .72):
        return None
    curvature = 2 * strength - left - right
    delta = np.divide(.5 * (right - left), curvature, out=np.zeros_like(strength), where=curvature > 0)
    peak = offsets[strongest] + 1.5 + np.clip(delta, -.5, .5)
    boundary = samples + normals[:, None, :] * peak[:, :, None]
    if plate:
        # Ignore the camera slot and tracking dots when a straight edge spans the glass.
        for side in (0, 2):
            median = np.median(peak[side, valid[side]])
            aligned = valid[side] & (np.abs(peak[side] - median) < 3)
            if aligned.sum() <= 10:
                continue
            indices = np.flatnonzero(aligned)
            if indices[0] >= len(aligned) // 2 or indices[-1] < len(aligned) // 2:
                # With glare over half an edge, don't extrapolate a slope across the hidden half.
                boundary[side] = samples[side] + normals[side] * median
            elif np.ptp(indices) > 16:
                valid[side] = aligned
    elif valid[0, :10].sum() >= 5 and valid[0, -10:].sum() >= 5:
        valid[0, 10:-10] = False
    fitted = _fit_edges(boundary, valid)
    if (fitted is None or np.max(np.linalg.norm(fitted - points, axis=1)) > 2 * radius
            or fitted.min() < 1 or (fitted >= np.array(gray.shape[::-1]) - 1).any()
            or not cv2.isContourConvex(fitted)):
        return None
    adjustment = np.mean(np.abs(fitted - points)) / radius
    return fitted, float(support / (1 + adjustment))


def _landscape(points: np.ndarray) -> bool:
    sides = np.linalg.norm(np.roll(points, -1, axis=0) - points, axis=1)
    return bool(sides[0] + sides[2] > sides[1] + sides[3])


def _marked_phone(original: np.ndarray, gray: np.ndarray, scale: float) -> np.ndarray | None:
    """Find small, tilted tracking plates even when the thin bezel blurs into a hand."""
    gradient = cv2.morphologyEx(gray, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
    flat = cv2.inRange(gradient, 0, 7) & cv2.inRange(gray, 55, 210)
    flat = cv2.morphologyEx(flat, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    found = None
    for contour in cv2.findContours(flat, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)[0]:
        area = -cv2.contourArea(contour, oriented=True)
        if not .008 * gray.size < area < .085 * gray.size:
            continue
        rect = cv2.minAreaRect(contour)
        if area < .7 * rect[1][0] * rect[1][1] or min(rect[1]) < 24:
            continue
        points = cv2.boxPoints(rect) / scale
        top = np.argmin((points + np.roll(points, -1, axis=0))[:, 1])
        points = np.roll(points, -int(top), axis=0)
        width, height = np.linalg.norm(np.diff(points[:3], axis=0), axis=1)
        if not .30 < width / height < .67:
            continue
        result = _edge_quad(original, points, plate=True)
        fitted = result[0] if result is not None else None
        if fitted is None or np.linalg.norm((fitted[1] - fitted[0]) - (fitted[2] - fitted[3])) > .22 * width:
            # During a fast lift the narrow ends blur first. Use their flat interior
            # only if the enclosing quadrilateral is tight and all four dots survive.
            hull = cv2.convexHull(contour)
            if len(hull) < 4:
                continue
            quad = cv2.approxPolyN(hull, 4).reshape(4, 2).astype(np.float32)
            if area < .82 * cv2.contourArea(quad):
                continue
            top = np.argmin((quad + np.roll(quad, -1, axis=0))[:, 1])
            fitted = np.roll(quad, -int(top), axis=0) / scale
            if (fitted.min() < 1 or (fitted >= np.array(original.shape[::-1]) - 1).any()
                    or _landscape(fitted)):
                continue
            result = None
        target = np.float32([(0, 0), (63, 0), (63, 127), (0, 127)])
        patch = cv2.warpPerspective(original, cv2.getPerspectiveTransform(fitted, target), (64, 128))
        center = patch[14:-14, 10:-10]
        shade = np.median(center)
        deviation = np.abs(center - shade)
        if shade < 75 or np.median(deviation) > 5 or (deviation < 12).mean() < .83:
            continue
        # Require three distinct marks: one may disappear behind glare or a fingertip.
        corners = [patch[y:y+17, x:x+14] for y in (4, 107) for x in (4, 46)]
        dark, mid, light = np.percentile(corners, [5, 50, 95], axis=(1, 2))
        marks = np.where(np.abs(mid - shade) < 25, light - dark, 0)
        if marks.min() <= 18 and (result is None or (marks > 27).sum() < 3):
            continue
        if found is not None:
            return None
        found = fitted
    return found


def detect_screen(gray: np.ndarray, landscape: bool | None = False,
                  previous: np.ndarray | None = None) -> np.ndarray | None:
    """Find one unambiguous, light or grey display inside a contrasting dark bezel."""
    height, width = gray.shape
    original = gray
    scale = min(1., 960 / max(width, height))
    if scale < 1:
        gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    gray = cv2.GaussianBlur(gray, (3, 3), 0)
    if not landscape and (previous is None or cv2.contourArea(previous) < .1 * original.size):
        plate = _marked_phone(original, gray, scale)
        if plate is not None:
            return plate
    if previous is not None:
        result = _edge_quad(gray, previous * scale, tracking=True)
        if result is not None:
            fitted, _ = result
            if not _landscape(fitted):
                _refine_phone_top(gray, fitted)
            return fitted / scale
        if scale < 1 and cv2.contourArea(previous) < .1 * original.size:
            # A thin bezel may be lost to downsampling during a dissolve.
            result = _edge_quad(original, previous, tracking=True)
            if result is not None:
                return result[0]
    candidates: list[tuple[float, np.ndarray]] = []
    edges = cv2.dilate(cv2.Canny(gray, 35, 70), np.ones((3, 3), np.uint8))
    local = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                                  cv2.THRESH_BINARY, 31, 4)
    masks = [cv2.bitwise_not(edges), local]
    masks.extend(cv2.threshold(gray, level, 255, cv2.THRESH_BINARY)[1]
                 for level in (55, 95, 145, 195))
    # A hand can join a placeholder screen to the background in every brightness mask.
    kernel = np.ones((5, 5), np.uint8)
    gradient = cv2.morphologyEx(gray, cv2.MORPH_GRADIENT, kernel)
    flat = cv2.morphologyEx(cv2.inRange(gradient, 0, 7), cv2.MORPH_OPEN,
                            cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
    flat = cv2.dilate(flat, kernel)
    masks.append(flat)
    for mask in masks:
        # A dark bezel can enclose the display completely against a bright background.
        contours, _ = cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        for contour in contours:
            area = -cv2.contourArea(contour, oriented=True)
            if not .018 * gray.size < area < .9 * gray.size:
                continue
            hull = cv2.convexHull(contour)
            if len(hull) < 4 or area < .78 * cv2.contourArea(hull):
                continue
            if mask is flat:
                # Intersect the visible sides across a hidden corner, then verify all four edges.
                poly = cv2.approxPolyN(hull, 4).reshape(-1, 1, 2)
                if area < .8 * cv2.contourArea(poly):
                    continue
            else:
                poly = cv2.approxPolyDP(hull, .026 * cv2.arcLength(hull, True), True)
            if len(poly) != 4:
                continue
            points = poly[:, 0].astype(np.float32)
            if cv2.contourArea(points, oriented=True) < 0:
                points = points[::-1]
            points = np.roll(points, -int(points.sum(axis=1).argmin()), axis=0)
            sides = np.linalg.norm(np.roll(points, -1, axis=0) - points, axis=1)
            ratio = (sides[0] + sides[2]) / (sides[1] + sides[3])
            wide = ratio > 1 if landscape is None else landscape
            low, high = (1.2, 2.5) if wide else (.32, .72)
            if not low <= ratio <= high:
                continue
            if min(sides) < 24 or np.min(sides / np.roll(sides, 2)) < .58:
                continue
            result = _edge_quad(gray, points)
            if result is None:
                continue
            fitted, support = result
            candidates.append((support * math.sqrt(area), fitted))
    if not candidates:
        return None
    score, best = max(candidates, key=lambda item: item[0])
    for other_score, other in candidates:
        if other_score >= .8 * score and np.linalg.norm(other.mean(0) - best.mean(0)) > .15 * score:
            return None
    if not _landscape(best):
        _refine_phone_top(gray, best)
    return best / scale


@dataclass(frozen=True)
class DeviceShot:
    start: float
    stop: float
    landscape: bool


def scan_screens(path: Path, progress: Callable[[float], None] | None = None) -> list[DeviceShot]:
    """Find sustained display shots independently of any assigned media."""
    shots = []
    with av.open(str(path)) as source:
        if not source.streams.video:
            raise ValueError("The selected file has no video stream.")
        stream = source.streams.video[0]
        if not stream.average_rate or not stream.duration or not stream.time_base:
            raise ValueError("Cannot determine video timing.")
        fps = float(stream.average_rate)
        duration = float(stream.duration * stream.time_base)
        first = stop = 0
        previous = view = None

        def finish(end: int) -> None:
            if previous is not None and end - first >= max(2, round(fps * .2)):
                shots.append(DeviceShot(first / fps, min(duration, end / fps), _landscape(previous)))

        for number, frame in enumerate(source.decode(stream)):
            if frame.rotation % 360:
                raise ValueError("Rotate this video and save it before scanning for displays.")
            if progress and number % 6 == 0:
                progress(min(1., number / fps / duration))
            gray = frame.to_ndarray(format="gray")
            current = cv2.resize(gray, (64, 64), interpolation=cv2.INTER_AREA)
            # Similar views can still be separate shots of the same device.
            cut = view is not None and cv2.absdiff(view, current).mean() > 15
            points = detect_screen(gray, None, None if cut else previous)
            if previous is not None:
                area = cv2.contourArea(previous)
                # A small handset being lifted can travel most of its width in a frame.
                travel = (.65 if area < .1 * gray.size and not _landscape(previous) else .35) * math.sqrt(area)
                if (cut or points is None or _landscape(previous) != _landscape(points)
                        or np.linalg.norm(points - previous, axis=1).max() > travel):
                    finish(number)
                    previous = None
            if previous is None:
                first = number
            previous, view, stop = points, current, number + 1
        finish(stop)
    if progress:
        progress(1.)
    return shots


def _near_detection(points: np.ndarray, detected: np.ndarray) -> bool:
    shortest = np.linalg.norm(np.roll(detected, -1, axis=0) - detected, axis=1).min()
    # A moving fingertip can pull optical flow several pixels off a stationary bezel.
    return bool(np.linalg.norm(points - detected, axis=1).max() <= min(3., .04 * shortest))


def _bezel_motion(previous_gray: np.ndarray, gray: np.ndarray,
                  previous: np.ndarray, detected: np.ndarray) -> np.ndarray | None:
    """Measure movement along the glass edges, not the changing app content or a single fingertip."""
    samples = np.linspace(previous, np.roll(previous, -1, axis=0), 17, axis=1, dtype=np.float32).reshape(-1, 2)
    moved, status, errors = cv2.calcOpticalFlowPyrLK(
        previous_gray, gray, samples, None, winSize=(27, 27), maxLevel=1)
    if moved is None or status is None or errors is None:
        return None
    tracked = np.flatnonzero((status == 1) & (errors < 12))
    if len(tracked) < 8:
        return None
    # Reject points moving independently of the bezel, even when optical flow tracked them well.
    model, inliers = cv2.estimateAffinePartial2D(
        samples[tracked], moved[tracked], ransacReprojThreshold=2., refineIters=0)
    if model is None or inliers is None or inliers.mean() < .5:
        return None
    valid = np.zeros(len(samples), dtype=bool)
    valid[tracked] = inliers.ravel()
    sides = valid.reshape(4, -1)
    for side in sides:
        indices = np.flatnonzero(side)
        if len(indices) < 2 or indices[-1] - indices[0] < 5:
            return None
    # Keep the shape fixed for a still phone or a pure pan; otherwise follow perspective changes.
    flow = moved[valid] - samples[valid]
    translation = np.median(flow, axis=0)
    if np.median(np.linalg.norm(flow - translation, axis=1)) < .1:
        predicted = previous + translation
    else:
        predicted = _fit_edges(moved.reshape(4, -1, 2), sides)
    if predicted is None or not _near_detection(predicted, detected):
        return None
    return predicted - previous


def _stabilize(detections: list[np.ndarray | None], motion: list[np.ndarray | None],
               fps: Fraction, width: int, height: int) -> None:
    """Smooth only the detection error relative to the moving device, without delaying a pan."""
    starts = [i for i, shift in enumerate(motion) if shift is None]
    for start, stop in zip(starts, starts[1:] + [len(detections)]):
        if stop - start < 2:
            continue
        raw = np.stack(detections[start:stop])
        travel = np.zeros_like(raw)
        travel[1:] = np.cumsum(motion[start + 1:stop], axis=0)
        # Filter down the time axis only, keeping all eight corner coordinates independent.
        offsets = (raw - travel).reshape(-1, 8)
        smooth = cv2.GaussianBlur(offsets, (1, 0), sigmaX=0, sigmaY=max(1., float(fps) / 8))
        for i, points in enumerate(travel + smooth.reshape(raw.shape)):
            if (_near_detection(points, raw[i]) and points.min() >= 0 and (points < (width, height)).all()
                    and cv2.isContourConvex(np.round(points).astype(np.int32))):
                detections[start + i] = points


def auto_track_screens(path: Path, cues: Sequence[ScreenCue],
                       progress: Callable[[float], None] | None = None) -> list[ScreenLayer]:
    if not cues:
        raise ValueError("Add at least one screen image.")
    ordered = sorted(cues, key=lambda cue: cue.start)
    layers = []
    with av.open(str(path)) as container:
        if not container.streams.video:
            raise ValueError("The selected file has no video stream.")
        stream = container.streams.video[0]
        fps = stream.average_rate
        if not fps or not stream.duration or not stream.time_base:
            raise ValueError("Cannot determine video timing.")
        duration = float(stream.duration * stream.time_base)
        ranges = []
        for cue in ordered:
            if ranges and cue.start < ranges[-1][0].end:
                raise ValueError(f"{cue.path.name}: screen times overlap. Use one replacement at a time.")
            first, stop = frame_range(cue.start, cue.end, duration, float(fps))
            ranges.append((cue, first, stop))
        frames = enumerate(container.decode(stream))
        for cue, first, stop in ranges:
            image = load_screen(cue.path)
            detections: list[np.ndarray | None] = []
            motion: list[np.ndarray | None] = []
            previous = None
            previous_gray = None
            previous_view = None
            for number, frame in frames:
                if progress and number % 12 == 0:
                    progress(number / ranges[-1][2])
                if number < first:
                    continue
                if frame.rotation % 360:
                    raise ValueError("Rotate this video and save it before detecting the screen.")
                gray = frame.to_ndarray(format="gray")
                view = cv2.resize(gray, (64, 64), interpolation=cv2.INTER_AREA)
                if previous_view is not None and cv2.absdiff(previous_view, view).mean() > 20:
                    previous = None
                points = detect_screen(gray, image.width > image.height, previous)
                shift = None
                if previous_gray is not None and previous is not None and points is not None:
                    shift = _bezel_motion(previous_gray, gray, previous, points)
                motion.append(shift)
                detections.append(points)
                previous, previous_gray, previous_view = points, gray, view
                if number + 1 == stop:
                    break
            if len(detections) != stop - first:
                raise ValueError(f"{cue.path.name}: the selected range extends beyond the last video frame.")
            _stabilize(detections, motion, fps, stream.codec_context.width, stream.codec_context.height)
            quads = tuple(None if p is None else tuple((float(x), float(y)) for x, y in p) for p in detections)
            layers.append(ScreenLayer(image, ScreenTrack(first, stop - 1, fps, quads), cue.path))
    if progress:
        progress(1.)
    return layers


def validate_corners(corners: Sequence[Sequence[float]] | np.ndarray, width: int, height: int) -> np.ndarray:
    points = np.asarray(corners, dtype=np.float32)
    if points.shape != (4, 2) or not np.isfinite(points).all():
        raise ValueError("Click four screen corners clockwise, starting at the top-left.")
    if (points[:, 0].min() < 0 or points[:, 0].max() >= width
            or points[:, 1].min() < 0 or points[:, 1].max() >= height):
        raise ValueError("All four screen corners must be inside the video.")
    contour = np.round(points).astype(np.int32)
    if not cv2.isContourConvex(contour) or abs(cv2.contourArea(contour)) < 64:
        raise ValueError("The four points must outline a visible screen, not cross over each other.")
    if cv2.contourArea(contour, oriented=True) < 0:
        raise ValueError("Click top-left, top-right, bottom-right, then bottom-left.")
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


def track_screen(path: Path, corners: Sequence[Sequence[float]] | np.ndarray, start: float, end: float,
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
        if not stream.duration or not stream.time_base:
            raise ValueError("Cannot determine video duration.")
        start_frame, stop = frame_range(start, end, float(stream.duration * stream.time_base), float(fps))
        end_frame = stop - 1
        previous_gray: np.ndarray | None = None
        points: np.ndarray | None = None
        current_corners = validate_corners(corners, width, height)
        total = stop - start_frame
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
                lost = (f"Screen tracking lost at {frame_number / float(fps):.2f}s. "
                        "Stop at the cut or use Auto to detect the next display.")
                if len(before) < 6:
                    raise ValueError(lost)
                matrix, inliers = cv2.findHomography(before, after, cv2.RANSAC, 3.0)
                if matrix is None or inliers is None or int(inliers.sum()) < 6 or inliers.mean() < .55:
                    raise ValueError(lost)
                next_corners = cv2.perspectiveTransform(current_corners[None, :, :], matrix)[0]
                try:
                    validate_corners(next_corners, width, height)
                except ValueError as exc:
                    raise ValueError(lost) from exc
                scale = cv2.contourArea(next_corners) / cv2.contourArea(current_corners)
                if not .7 <= scale <= 1.4:
                    raise ValueError(lost)
                current_corners = next_corners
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


def composite_frame(frame: np.ndarray, screen: Image.Image, corners: Sequence[Sequence[float]] | np.ndarray,
                    opacity: float = 0.92, effects: ScreenEffects = ScreenEffects()) -> np.ndarray:
    if frame.ndim != 3 or frame.shape[2] != 3:
        raise ValueError("Expected an RGB video frame.")
    if not 0 < opacity <= 1:
        raise ValueError("Screen opacity must be greater than 0 and at most 1.")
    height, width = frame.shape[:2]
    target = validate_corners(corners, width, height)
    return _composite_prepared(frame, _prepare_screen(screen), target, opacity, effects)


def _prepare_screen(screen: Image.Image) -> np.ndarray:
    source = screen.convert("RGBA")
    source_width, source_height = source.size
    if source_width < 2 or source_height < 2:
        raise ValueError("Choose a valid screen image.")
    mask = Image.new("L", source.size, 0)
    radius = max(1, round(min(source.size) * (0.08 if source_height > source_width else 0.015)))
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, source_width - 1, source_height - 1),
                                           radius=radius, fill=255)
    source.putalpha(ImageChops.multiply(source.getchannel("A"), mask))
    pixels = np.asarray(source, dtype=np.float32) / 255
    pixels[:, :, :3] *= pixels[:, :, 3:4]
    return pixels


def _finger_mask(frame: np.ndarray, target: np.ndarray) -> np.ndarray:
    """Keep foreground that continues outside the glass, not isolated icons or tracking dots."""
    x, y, w, h = cv2.boundingRect(target)
    pad = max(5, round(min(w, h) * .06))
    left, top = max(0, x - pad), max(0, y - pad)
    patch = frame[top:y+h+pad, left:x+w+pad]
    glass = np.zeros(patch.shape[:2], np.uint8)
    cv2.fillConvexPoly(glass, np.rint(target - (left, top)).astype(np.int32), 1)
    colors = cv2.cvtColor(patch, cv2.COLOR_RGB2YCrCb)
    foreground = cv2.inRange(colors, (22, 134, 67), (250, 183, 129))
    strong = colors[:, :, 1] > 140
    # A light sleeve or glove can also cross a plain grey tracking screen.
    step = max(1, min(w, h) // 24)
    samples = patch[::step, ::step][glass[::step, ::step] != 0]
    if samples.size:
        shade = float(np.median(samples))
        if 60 < shade < 205 and (np.abs(samples - shade).max(axis=1) < 14).mean() > .7:
            sleeve = cv2.inRange(patch, (shade + 20,) * 3, (255,) * 3)
            foreground |= sleeve
            strong |= sleeve != 0
    kernel = np.ones((3, 3), np.uint8)
    foreground = cv2.morphologyEx(foreground, cv2.MORPH_OPEN, kernel)
    count, labels = cv2.connectedComponents(foreground)
    outside = np.bincount(labels[cv2.dilate(glass, kernel) == 0], minlength=count)
    inside = np.bincount(labels[glass != 0], minlength=count)
    area = glass.sum()
    keep = (outside >= pad) & (inside >= pad) & (inside < area * .45)
    # A dissolve can tint most of the glass without a real hand crossing it.
    if (keep & (inside > area * .1)).any():
        core = np.bincount(labels[strong & (glass != 0)], minlength=count)
        keep &= (inside <= area * .1) | (core >= inside * .1)
    keep[0] = False
    mask = cv2.GaussianBlur(keep[labels].astype(np.float32), (5, 5), 1)
    return mask[y-top:y-top+h, x-left:x-left+w]


def _composite_prepared(frame: np.ndarray, screen: np.ndarray, target: np.ndarray,
                        opacity: float, effects: ScreenEffects) -> np.ndarray:
    x, y, width, height = cv2.boundingRect(target)
    region = frame[y:y+height, x:x+width]
    source_height, source_width = screen.shape[:2]
    start = np.float32(((0, 0), (source_width - 1, 0),
                        (source_width - 1, source_height - 1), (0, source_height - 1)))
    # Average subpixel samples when shrinking fine text. Keep pixel centers aligned at every scale.
    ratio = cv2.contourArea(start) / max(1., cv2.contourArea(target))
    scale = min(4, math.ceil(math.sqrt(ratio)))
    local = target - np.float32((x, y))
    transform = cv2.getPerspectiveTransform(start, (local + .5) * scale - .5)
    warped = cv2.warpPerspective(screen, transform, (width * scale, height * scale))
    if scale > 1:
        warped = cv2.resize(warped, (width, height), interpolation=cv2.INTER_AREA)
    if effects.cinematic:
        # Transfer only broad illumination, not the old text or tracking dots.
        light = cv2.cvtColor(region, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
        alpha = warped[:, :, 3]
        weights = cv2.resize(alpha, (8, 8), interpolation=cv2.INTER_AREA)
        light = cv2.resize(light * alpha, (8, 8), interpolation=cv2.INTER_AREA) / np.maximum(weights, .01)
        light = cv2.resize(cv2.GaussianBlur(light, (3, 3), 0), (width, height))[:, :, None]
        warped[:, :, :3] *= .76 + .22 * light
        warped[:, :, :3] += .04 * light * warped[:, :, 3:4]
    if effects.protect_fingers:
        warped *= 1 - _finger_mask(frame, target)[:, :, None]
    result = region.astype(np.float32) * (1 - warped[:, :, 3:4] * opacity)
    result += warped[:, :, :3] * opacity * 255
    output = frame.copy()
    output[y:y+height, x:x+width] = np.clip(result, 0, 255).astype(np.uint8)
    return output


def render_screen_replacement(source: Path, output: Path, layers: Sequence[ScreenLayer],
                              opacity: float = 0.92, progress: Callable[[float], None] | None = None,
                              cancel: Event | None = None, effects: ScreenEffects = ScreenEffects()) -> None:
    if not any(any(layer.track.quads) for layer in layers):
        raise ValueError("No phone screen was tracked. Check the times and display visibility.")
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    with av.open(str(source)) as container:
        if not container.streams.video:
            raise ValueError("The selected file has no video stream.")
        stream = container.streams.video[0]
        width, height = stream.codec_context.width, stream.codec_context.height
        if not stream.average_rate or any(stream.average_rate != layer.track.fps for layer in layers):
            raise ValueError("The source video changed after tracking. Track the screen again.")
        fps = stream.average_rate
        rate = f"{fps.numerator}/{fps.denominator}"
        # Raw frames start at zero. Restore the video stream's offset against the untouched source audio.
        video_start = float((stream.start_time or 0) * stream.time_base)
        command = [
            ffmpeg, "-v", "error", "-xerror", "-copyts", "-itsoffset", str(video_start),
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-video_size", f"{width}x{height}",
            "-framerate", rate, "-i", "pipe:0", "-i", str(source),
            "-map", "0:v:0", "-map", "1:a?", "-fps_mode", "passthrough", "-c:v", "libx264", "-crf", "17",
            "-preset", "fast", "-pix_fmt", "yuv420p", "-c:a", "copy",
            "-movflags", "+faststart", str(output),
        ]
        total_frames = stream.frames
        if not total_frames and stream.duration and stream.time_base:
            total_frames = round(float(stream.duration * stream.time_base) * float(fps))
        with closing(ScreenRenderer(layers, opacity, effects)) as renderer, tempfile.TemporaryFile() as errors:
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
                    pixels = renderer.render(video_frame.to_ndarray(format="rgb24"), frame_number)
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
