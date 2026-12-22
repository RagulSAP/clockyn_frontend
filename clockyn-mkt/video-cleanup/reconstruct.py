"""Local background reconstruction for the selected parts of a video frame."""

import hashlib
import os
from collections.abc import Callable
from functools import lru_cache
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


def align(anchor: np.ndarray, current: np.ndarray, mask: np.ndarray) -> np.ndarray | None:
    """Reuse a repair only if its surrounding texture still matches this frame."""
    ring = (cv2.dilate(mask, np.ones((49, 49), np.uint8)) - mask).astype(bool)
    if not ring.any():
        return None

    def matches(candidate: np.ndarray) -> bool:
        error = cv2.absdiff(candidate, current)[ring]
        return error.mean() < 7 and np.mean(error > 24) < 0.04

    if matches(anchor):
        return anchor
    gray = cv2.cvtColor(anchor, cv2.COLOR_RGB2GRAY)
    target = cv2.cvtColor(current, cv2.COLOR_RGB2GRAY)
    points = cv2.goodFeaturesToTrack(gray, 120, 0.01, 6, mask=1 - mask)
    if points is None or len(points) < 6:
        return None
    tracked, status, _ = cv2.calcOpticalFlowPyrLK(gray, target, points, None)
    valid = status.ravel() != 0
    if valid.sum() < 6:
        return None
    transform, inliers = cv2.estimateAffinePartial2D(points[valid], tracked[valid], ransacReprojThreshold=2)
    if transform is None or inliers.sum() < 6 or inliers.mean() < 0.55:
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
    return shifted if matches(shifted) else None


class Reconstruction:
    def __init__(self) -> None:
        self.anchors: dict[Region, np.ndarray] = {}

    def repair(self, rgb: np.ndarray, active: list["Region"]) -> None:
        height, width = rgb.shape[:2]
        self.anchors = {r: self.anchors[r] for r in active if r in self.anchors}
        for r in active:
            side = max(192, 3 * max(r.width, r.height))
            left = max(0, min(width - side, r.x + (r.width - side) // 2))
            top = max(0, min(height - side, r.y + (r.height - side) // 2))
            crop = rgb[top:top+side, left:left+side]
            x, y = r.x - left, r.y - top
            patch = np.s_[y:y+r.height, x:x+r.width]
            mask = np.zeros(crop.shape[:2], np.uint8)
            mask[patch] = 1
            if mask.all():
                raise ValueError("Leave some clean background around the selected area.")
            anchor = self.anchors.get(r)
            restored = align(anchor, crop, mask) if anchor is not None else None
            if restored is None:
                restored = inpaint(crop, mask)
                # Keep a fresh keyframe instead of warping a warped patch repeatedly.
                keyframe = crop.copy()
                keyframe[patch] = restored[patch]
                self.anchors[r] = keyframe
            crop[patch] = restored[patch]


def oriented_rgb(frame: av.VideoFrame) -> np.ndarray:
    if frame.rotation % 90:
        raise ValueError("AI reconstruction supports right-angle video rotations only.")
    return np.ascontiguousarray(np.rot90(frame.to_ndarray(format="rgb24"), frame.rotation // 90))


def preview(clip: "Clip", display: tuple[int, int], time: float, regions: list["Region"]) -> bytes:
    with av.open(str(clip.path)) as source:
        video = source.streams.video[0]
        offset = video.start_time or 0
        source.seek(offset + int(time / video.time_base), stream=video)
        for frame in source.decode(video):
            if frame.pts is None:
                raise ValueError("Cannot preview a video frame without a timestamp.")
            seconds = float((frame.pts - offset) * video.time_base)
            if seconds + 1e-7 < time:
                continue
            rgb = oriented_rgb(frame)
            Reconstruction().repair(rgb, [r for r in regions if r.active(seconds)])
            scaled = cv2.resize(rgb, display, interpolation=cv2.INTER_AREA)
            ok, data = cv2.imencode(".png", cv2.cvtColor(scaled, cv2.COLOR_RGB2BGR))
            if not ok:
                raise RuntimeError("Could not encode the reconstructed preview.")
            return data.tobytes()
    raise ValueError("No frame at this position. Move the timeline slightly earlier.")


def render(clip: "Clip", regions: list["Region"], path: Path,
           progress: Callable[[float], None] | None, logo: "Logo | None" = None) -> None:
    engine = Reconstruction()
    with av.open(str(clip.path)) as source, av.open(str(path), "w", options={"movflags": "+faststart"}) as dest:
        video = source.streams.video[0]
        output = dest.add_stream("libx264", rate=video.average_rate, options={"crf": "17", "preset": "fast"})
        encoder = output.codec_context
        encoder.width, encoder.height = clip.width, clip.height
        encoder.pix_fmt = "yuv420p"
        encoder.time_base = video.time_base
        audio = {s.index: dest.add_stream_from_template(s) for s in source.streams.audio}
        for packet in source.demux(video, *source.streams.audio):
            if packet.stream.index in audio:
                if packet.dts is not None:
                    packet.stream = audio[packet.stream.index]
                    dest.mux(packet)
                continue
            for frame in packet.decode():
                if frame.pts is None:
                    raise ValueError("Cannot preserve timing: video frame has no timestamp.")
                seconds = float((frame.pts - (video.start_time or 0)) * video.time_base)
                if progress:
                    progress(seconds / clip.duration)
                rgb = oriented_rgb(frame)
                if rgb.shape[:2] != (clip.height, clip.width):
                    raise ValueError("The video frame size changed during export.")
                engine.repair(rgb, [r for r in regions if r.active(seconds)])
                if logo:
                    logo.paint(rgb)
                repaired = av.VideoFrame.from_ndarray(rgb, format="rgb24")
                repaired.pts, repaired.time_base = frame.pts, video.time_base
                dest.mux(output.encode(repaired))
        dest.mux(output.encode())
        if progress:
            progress(1.0)
