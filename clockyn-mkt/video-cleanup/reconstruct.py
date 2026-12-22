"""Local background reconstruction for the selected parts of a video frame."""

import hashlib
import os
from collections import deque
from collections.abc import Callable, Iterable, Iterator, Sequence
from functools import lru_cache
from itertools import groupby, islice
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import TYPE_CHECKING
from urllib.request import urlopen

import av
import cv2
import numpy as np
import onnxruntime as ort

if TYPE_CHECKING:
    from cleanup import Clip, Region
    from logo import Logo


MODEL = Path(__file__).resolve().parent / ".models" / "lama_fp32.onnx"
MODEL_URL = ("https://huggingface.co/Carve/LaMa-ONNX/resolve/"
             "c3c0c9e468934d62e79c329e35d82dd09ff8c444/lama_fp32.onnx")
SHA256 = "1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6"


def verify_model(path: Path) -> None:
    digest = hashlib.sha256()
    with path.open("rb") as data:
        for block in iter(lambda: data.read(1024 * 1024), b""):
            digest.update(block)
    if digest.hexdigest() != SHA256:
        raise ValueError(f"Invalid LaMa model checksum. Remove {path} and retry.")


def download_model() -> None:
    MODEL.parent.mkdir(exist_ok=True)
    tmp = NamedTemporaryFile(dir=MODEL.parent, delete=False)
    path = Path(tmp.name)
    try:
        with tmp, urlopen(MODEL_URL, timeout=60) as response:
            for block in iter(lambda: response.read(1024 * 1024), b""):
                tmp.write(block)
        verify_model(path)
        path.replace(MODEL)
    finally:
        path.unlink(missing_ok=True)


@lru_cache(maxsize=1)
def model() -> ort.InferenceSession:
    if MODEL.exists():
        verify_model(MODEL)
    else:
        download_model()
    options = ort.SessionOptions()
    options.intra_op_num_threads = min(6, os.cpu_count() or 1)
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return ort.InferenceSession(str(MODEL), options, providers=["CPUExecutionProvider"])


def inpaint(rgb: np.ndarray, mask: np.ndarray) -> np.ndarray:
    # Run at the model's native size on local context, never on a downsized whole frame.
    image = cv2.resize(rgb, (512, 512), interpolation=cv2.INTER_LINEAR)
    hole = cv2.resize(mask, (512, 512), interpolation=cv2.INTER_NEAREST)
    hole = cv2.dilate(hole, np.ones((3, 3), np.uint8))
    result = model().run(None, {
        "image": image.transpose(2, 0, 1)[None].astype(np.float32) / 255,
        "mask": hole[None, None].astype(np.float32),
    })[0][0]
    restored = result.transpose(1, 2, 0).clip(0, 255).round().astype(np.uint8)
    return cv2.resize(restored, (rgb.shape[1], rgb.shape[0]), interpolation=cv2.INTER_CUBIC)


def motion(gray: np.ndarray, target: np.ndarray, mask: np.ndarray) -> np.ndarray | None:
    points = cv2.goodFeaturesToTrack(gray, 120, 0.01, 6, mask=1 - mask)
    if points is None or len(points) < 6:
        return None

    # Seed optical flow with the camera pan, not the stationary mark.
    def texture(image: np.ndarray) -> np.ndarray:
        return (image.astype(np.float32) - cv2.mean(image, mask=1 - mask)[0]) * (1 - mask)

    shift, confidence = cv2.phaseCorrelate(texture(gray), texture(target))
    if confidence > 0.15:
        initial = points + np.asarray(shift, np.float32)
        tracked, status, _ = cv2.calcOpticalFlowPyrLK(
            gray, target, points, initial, flags=cv2.OPTFLOW_USE_INITIAL_FLOW, maxLevel=1)
    else:
        tracked, status, _ = cv2.calcOpticalFlowPyrLK(gray, target, points, None)
    valid = status.ravel() != 0
    if valid.sum() < 6:
        return None
    transform, inliers = cv2.estimateAffinePartial2D(points[valid], tracked[valid], ransacReprojThreshold=2)
    if transform is None or inliers.sum() < 6 or inliers.mean() < 0.55:
        return None
    return transform


def matches(candidate: np.ndarray, current: np.ndarray, ring: np.ndarray) -> bool:
    error = cv2.absdiff(candidate, current)[ring]
    return bool(error.size and error.mean() < 7 and np.mean(error > 24) < 0.04)


def border(mask: np.ndarray) -> np.ndarray:
    return (cv2.dilate(mask, np.ones((49, 49), np.uint8)) - mask).astype(bool)


def align(anchor: np.ndarray, current: np.ndarray, mask: np.ndarray) -> np.ndarray | None:
    """Reuse a repair only if its surrounding texture still matches this frame."""
    ring = border(mask)
    if matches(anchor, current, ring):
        return anchor
    transform = motion(cv2.cvtColor(anchor, cv2.COLOR_RGB2GRAY),
                       cv2.cvtColor(current, cv2.COLOR_RGB2GRAY), mask)
    if transform is None:
        return None
    # Never extend an old image beyond its edges into a newly revealed area.
    height, width = mask.shape
    x, y, w, h = cv2.boundingRect(mask)
    corners = np.array([[x, y], [x+w-1, y], [x, y+h-1], [x+w-1, y+h-1]], np.float32)
    source = cv2.transform(corners[None], cv2.invertAffineTransform(transform))[0]
    if (source < 0).any() or (source >= [width-1, height-1]).any():
        return None
    shifted = cv2.warpAffine(anchor, transform, (width, height), flags=cv2.INTER_CUBIC,
                             borderMode=cv2.BORDER_REPLICATE)
    return shifted if matches(shifted, current, ring) else None


def recover(crop: np.ndarray, missing: np.ndarray, blocked: np.ndarray,
            references: Iterable[np.ndarray]) -> None:
    """Copy newly visible detail once, leaving unmatched pixels for reconstruction."""
    gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
    ring = border(missing) & (blocked == 0)
    if not ring.any():
        return
    # Keep the cubic interpolation footprint away from marks and frame edges.
    clean = cv2.erode((1 - blocked) * 255, np.ones((3, 3), np.uint8),
                      borderType=cv2.BORDER_CONSTANT, borderValue=0)
    size = (crop.shape[1], crop.shape[0])
    for source in references:
        if matches(source, crop, ring):
            continue
        transform = motion(cv2.cvtColor(source, cv2.COLOR_RGB2GRAY), gray, blocked)
        if transform is None:
            continue
        visible = cv2.warpAffine(clean, transform, size, flags=cv2.INTER_LINEAR) == 255
        revealed = visible & (missing != 0)
        overlap = visible & ring
        if not revealed.any() or overlap.sum() < 0.35 * ring.sum():
            continue
        candidate = cv2.warpAffine(source, transform, size, flags=cv2.INTER_CUBIC)
        if not matches(candidate, crop, overlap):
            continue
        crop[revealed] = candidate[revealed]
        missing[revealed] = 0
        if not missing.any():
            break


class Reconstruction:
    def __init__(self) -> None:
        self.anchors: dict[Region, np.ndarray] = {}

    def repair(self, rgb: np.ndarray, active: Sequence["Region"], references: Sequence[np.ndarray] = ()) -> None:
        height, width = rgb.shape[:2]
        fresh = {}
        for r in active:
            side = max(192, 3 * max(r.width, r.height))
            left = max(0, min(width - side, r.x + (r.width - side) // 2))
            top = max(0, min(height - side, r.y + (r.height - side) // 2))
            area = np.s_[top:top+side, left:left+side]
            crop = rgb[area]
            x, y = r.x - left, r.y - top
            mask = np.zeros(crop.shape[:2], np.uint8)
            mask[y:y+r.height, x:x+r.width] = 1
            if mask.all():
                raise ValueError("Leave some clean background around the selected area.")
            missing = mask.copy()
            blocked = mask.copy()
            for other in active:
                if other != r:
                    ox, oy = other.x - left, other.y - top
                    cv2.rectangle(blocked, (ox, oy), (ox+other.width-1, oy+other.height-1), 1, -1)
            recover(crop, missing, blocked, (frame[area] for frame in references))
            if not missing.any():
                fresh[r] = area
                continue
            anchor = self.anchors.get(r)
            restored = align(anchor, crop, mask) if anchor is not None else None
            if restored is None:
                restored = inpaint(crop, missing)
                fresh[r] = area
            crop[missing != 0] = restored[missing != 0]
        # Save fresh repairs only after all other marks in their context are gone.
        for r, area in fresh.items():
            self.anchors[r] = rgb[area].copy()


def oriented_rgb(frame: av.VideoFrame) -> np.ndarray:
    if frame.rotation % 90:
        raise ValueError("AI reconstruction supports right-angle video rotations only.")
    return np.ascontiguousarray(np.rot90(frame.to_ndarray(format="rgb24"), frame.rotation // 90))


def estimate_opacity(samples: np.ndarray) -> np.ndarray | None:
    """Accept a fixed white overlay only if it explains several different backgrounds."""
    # A light overlay lifts the dark end of the brightness range at the same pixels.
    gray = np.stack([cv2.cvtColor(image, cv2.COLOR_RGB2GRAY) for image in samples])
    low = np.percentile(gray, 10, axis=0).astype(np.float32)
    rim = np.ones(low.shape, bool)
    rim[2:-2, 2:-2] = False
    background = np.median(low[rim])
    if background > 210:
        return None
    alpha = (low - background) / (255 - background)
    peak = np.percentile(alpha, 98)
    if not 0.12 < peak < 0.65:
        return None
    mask = (alpha > peak / 2).astype(np.uint8)
    core = cv2.erode(mask, np.ones((3, 3), np.uint8)) != 0
    outline = cv2.dilate(mask, np.ones((3, 3), np.uint8)) != 0
    ring = (cv2.dilate(mask, np.ones((11, 11), np.uint8)) != 0) & ~outline
    if core.sum() < 12 or ring.sum() < 12:
        return None
    opacity = np.median(alpha[core])
    if not 0.12 < opacity < 0.65 or alpha[core].std() > 0.04 or alpha[ring].std() > 0.04:
        return None
    outside = np.median(samples[:, ring], axis=1)
    inside = np.median(samples[:, core], axis=1)
    predicted = outside * (1 - opacity) + 255 * opacity
    consistent = np.max(np.abs(inside - predicted), axis=1) < 15
    if outside.mean(axis=1).std() < 12 or consistent.mean() < 0.8:
        return None
    alpha[~outline | (alpha < opacity * 0.05)] = 0
    alpha[core | (alpha > opacity * 0.93)] = opacity
    return alpha


@lru_cache(maxsize=8)
def light_overlay(clip: "Clip", region: "Region", _mtime_ns: int) -> np.ndarray | None:
    """Sample the selected interval once for both scrubbing and export."""
    duration = (region.end if region.end is not None else clip.duration) - region.start
    count = min(48, int(duration * clip.fps))
    if count < 16 or region.width * region.height > 256 * 256:
        return None
    samples = []
    with av.open(str(clip.path)) as source:
        video = source.streams.video[0]
        offset = video.start_time or 0
        step = duration / count
        frames = source.decode(video)
        for i in range(count):
            time = region.start + i * step
            if (i == 0 and region.start > 0) or (i > 0 and step > 2):
                source.seek(offset + int(time / video.time_base), stream=video)
                frames = source.decode(video)
            for frame in frames:
                if frame.pts is None:
                    raise ValueError("Cannot analyze a video frame without a timestamp.")
                seconds = float((frame.pts - offset) * video.time_base)
                if region.end is not None and seconds >= region.end:
                    break
                if seconds + 0.5 / clip.fps < time or seconds < region.start:
                    continue
                rgb = oriented_rgb(frame)
                x, y = region.x, region.y
                samples.append(rgb[y:y+region.height, x:x+region.width].copy())
                break
            if len(samples) == i:
                break
    return estimate_opacity(np.stack(samples)) if len(samples) >= 16 else None


def unblend(patch: np.ndarray, alpha: np.ndarray) -> None:
    # Invert the original blend instead of synthesizing moving detail. Chroma has
    # softer edges than luma in subsampled MP4s.
    luma = cv2.cvtColor(patch, cv2.COLOR_RGB2GRAY).astype(np.float32)
    chroma = patch - luma[:, :, None]
    color_alpha = cv2.GaussianBlur(alpha, (5, 5), 0.9)
    restored = (luma - 255 * alpha) / (1 - alpha)
    rgb = restored[:, :, None] + chroma / (1 - color_alpha[:, :, None])
    patch[:] = rgb.round().clip(0, 255).astype(np.uint8)
    # Suppress compression ringing only on the narrow contour, not the whole box.
    mask = (alpha > alpha.max() / 2).astype(np.uint8)
    edge = cv2.morphologyEx(mask, cv2.MORPH_GRADIENT, np.ones((5, 5), np.uint8)) != 0
    patch[edge] = cv2.bilateralFilter(patch, 9, 35, 2.4)[edge]


def nearby(samples: Iterable[tuple[int, float, np.ndarray]], time: float) -> Iterator[np.ndarray]:
    # Try wide displacements for coverage, then closer matches for precision.
    originals = [rgb for _, seconds, rgb in samples if abs(seconds - time) <= 1]
    distance = len(originals)
    while distance:
        yield originals[distance - 1]
        distance //= 2


def repaired_frames(frames: Iterable[av.VideoFrame], video: av.VideoStream, clip: "Clip",
                    regions: list["Region"], start: float | None = None,
                    progress: Callable[[float], None] | None = None) -> Iterator[tuple[int, np.ndarray]]:
    # Bound the original RGB window to one second each way and about 160 MiB total.
    capacity = (160 * 1024**2) // (clip.width * clip.height * 3)
    radius = min(24, round(clip.fps), max(0, (capacity - 1) // 2))

    def samples() -> Iterator[tuple[int, float, np.ndarray]]:
        for frame in frames:
            if frame.pts is None:
                raise ValueError("Cannot preserve timing: video frame has no timestamp.")
            seconds = float((frame.pts - (video.start_time or 0)) * video.time_base)
            if start is not None and seconds + 1e-7 < start - (1 if regions else 0):
                continue
            rgb = oriented_rgb(frame)
            if rgb.shape[:2] != (clip.height, clip.width):
                raise ValueError("The video frame size changed during processing.")
            yield frame.pts, seconds, rgb

    # Never borrow from another box timing range or an already edited frame.
    for active, group in groupby(samples(), key=lambda item: tuple(r for r in regions if r.active(item[1]))):
        engine = Reconstruction()
        alpha = light_overlay(clip, active[0], clip.path.stat().st_mtime_ns) if len(active) == 1 else None
        lookahead = radius if active and alpha is None else 0
        past: deque[tuple[int, float, np.ndarray]] = deque(maxlen=lookahead)
        future = deque(islice(group, lookahead + 1))
        while future:
            pts, seconds, original = future.popleft()
            if start is None or seconds + 1e-7 >= start:
                if progress:
                    progress(seconds / clip.duration)
                rgb = original
                if alpha is not None:
                    r = active[0]
                    unblend(rgb[r.y:r.y+r.height, r.x:r.x+r.width], alpha)
                elif active:
                    references = [*nearby(reversed(past), seconds), *nearby(future, seconds)]
                    rgb = original.copy()
                    engine.repair(rgb, active, references)
                yield pts, rgb
            past.append((pts, seconds, original))
            following = next(group, None)
            if following is not None:
                future.append(following)


def preview(clip: "Clip", display: tuple[int, int], time: float, regions: list["Region"]) -> bytes:
    with av.open(str(clip.path)) as source:
        video = source.streams.video[0]
        offset = video.start_time or 0
        seek = max(0, time - 1) if regions else time
        source.seek(offset + int(seek / video.time_base), stream=video)
        for _, rgb in repaired_frames(source.decode(video), video, clip, regions, start=time):
            scaled = cv2.resize(rgb, display, interpolation=cv2.INTER_AREA)
            ok, data = cv2.imencode(".png", cv2.cvtColor(scaled, cv2.COLOR_RGB2BGR))
            if not ok:
                raise RuntimeError("Could not encode the reconstructed preview.")
            return data.tobytes()
    raise ValueError("No frame at this position. Move the timeline slightly earlier.")


def render(clip: "Clip", regions: list["Region"], path: Path,
           progress: Callable[[float], None] | None, logo: "Logo | None" = None) -> None:
    with av.open(str(clip.path)) as source, av.open(str(path), "w", options={"movflags": "+faststart"}) as dest:
        video = source.streams.video[0]
        output = dest.add_stream("libx264", rate=video.average_rate, options={"crf": "17", "preset": "fast"})
        encoder = output.codec_context
        encoder.width, encoder.height = clip.width, clip.height
        encoder.pix_fmt = "yuv420p"
        encoder.time_base = video.time_base
        audio = {s.index: dest.add_stream_from_template(s) for s in source.streams.audio}

        def decode() -> Iterator[av.VideoFrame]:
            for packet in source.demux(video, *source.streams.audio):
                if packet.stream.index in audio:
                    if packet.dts is not None:
                        packet.stream = audio[packet.stream.index]
                        dest.mux(packet)
                else:
                    yield from packet.decode()

        for pts, rgb in repaired_frames(decode(), video, clip, regions, progress=progress):
            if logo:
                logo.paint(rgb)
            repaired = av.VideoFrame.from_ndarray(rgb, format="rgb24")
            repaired.pts, repaired.time_base = pts, video.time_base
            dest.mux(output.encode(repaired))
        dest.mux(output.encode())
        if progress:
            progress(1.0)
