"""Versioned Studio projects link to local media; no images or recordings are embedded."""

import json
import math
import tempfile
from dataclasses import asdict
from fractions import Fraction
from pathlib import Path
from typing import TYPE_CHECKING

from screen_replace import ScreenTrack, validate_corners

if TYPE_CHECKING:
    from cleanup import Clip, Editor


def save_project(editor: "Editor", path: Path) -> None:
    if path.suffix.lower() != ".clockyn":
        raise ValueError("Choose a .clockyn project filename.")
    links = {}

    def link(file: Path | None) -> str | None:
        if file is None:
            return None
        name = str(file.resolve(strict=True))
        stat = file.stat()
        links[name] = [stat.st_size, stat.st_mtime_ns]
        return name

    def track(value: ScreenTrack) -> dict:
        return {"first": value.start_frame, "fps": str(value.fps), "quads": value.quads}

    data = {
        "version": 1, "links": links, "tool": editor.tool.get(),
        "source": link(editor.clip.path if editor.clip else None),
        "music": {"file": link(editor.music.path), "volume": editor.music.volume} if editor.music else None,
        "positions": [editor.edit_time, editor.screen_time, editor.phone_time, editor.time.get()],
        "cleanup": {"regions": [asdict(r) for r in editor.regions], "ai": editor.ai.get(),
                    "preview": editor.show_result.get(), "start": editor.start.get(), "end": editor.end.get()},
        "logo": {"file": link(editor.logo_path), "size": editor.size_slider.get(),
                 "opacity": editor.opacity_slider.get(), "center": editor.logo.center if editor.logo else None},
        "merge": {"clips": [link(c.path) for c in editor.merge_clips], "selected": editor.merge_index,
                  "transition": editor.transition_menu.get()},
        "screens": link(editor.screen_clip.path if editor.screen_clip else None),
        "phone": {"method": editor.phone_method.get(), "opacity": editor.phone_opacity.get(),
                  "fingers": editor.protect_fingers.get(), "cinematic": editor.cinematic.get(),
                  "shots": [asdict(s) for s in editor.phone_shots],
                  "rows": [[link(row.path), row.start.get(), row.end.get()] for row in editor.phone_rows],
                  "tracks": [track(layer.track) for layer in editor.auto_layers],
                  "manual": link(editor.phone_screen_path), "points": editor.phone_points,
                  "marking": editor.phone_marking, "start": editor.phone_start, "end": editor.phone_end_entry.get(),
                  "track": track(editor.manual_layer.track) if editor.manual_layer else None},
    }
    if str(path.resolve()) in links:
        raise ValueError("Do not save a project over linked media.")
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        draft = Path(tmp) / "project.json"
        draft.write_text(json.dumps(data, allow_nan=False, separators=(",", ":")), encoding="utf-8")
        draft.replace(path)


def read_project(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or data.get("version") != 1:
        raise ValueError("This is not a supported Clockyn Studio project.")
    links = data["links"]
    phone = data["phone"]
    files = [data["source"], data["screens"], data["logo"]["file"], phone["manual"],
             *data["merge"]["clips"], *(row[0] for row in phone["rows"])]
    if data.get("music") is not None:
        files.append(data["music"]["file"])
    for name in set(files) - {None}:
        file = Path(name)
        if not file.is_absolute() or not file.is_file():
            raise ValueError(f"Linked media not found. Restore it at:\n{file}")
        stat = file.stat()
        if links[name] != [stat.st_size, stat.st_mtime_ns]:
            raise ValueError(f"Linked media changed. Restore the original before using its saved edits:\n{file}")
    if (data["tool"] not in ("Clean up", "Logo", "Merge", "Screens", "Phone")
            or phone["method"] not in ("Auto", "Manual")
            or not 65 <= phone["opacity"] <= 100
            or not math.isfinite(phone["start"]) or phone["start"] < 0
            or len(data["positions"]) != 4
            or not all(math.isfinite(t) and t >= 0 for t in data["positions"])):
        raise ValueError("Invalid project settings.")
    cleanup = data["cleanup"]
    if not all(isinstance(flag, bool) for flag in (phone["fingers"], phone["cinematic"], phone["marking"],
                                                    cleanup["ai"], cleanup["preview"])):
        raise ValueError("Invalid project switches.")
    if not all(isinstance(t, str) for t in (cleanup["start"], cleanup["end"], phone["end"])):
        raise ValueError("Invalid project time fields.")
    for name, start, end in phone["rows"]:
        if not all(isinstance(value, str) for value in (name, start, end)):
            raise ValueError("Invalid screen row.")
    return data


def read_track(data: dict, clip: "Clip") -> ScreenTrack:
    first, fps = data["first"], Fraction(data["fps"])
    quads = []
    for quad in data["quads"]:
        if quad is not None:
            validate_corners(quad, clip.width, clip.height)
            quad = tuple((float(x), float(y)) for x, y in quad)
        quads.append(quad)
    if (not isinstance(first, int) or first < 0 or not quads or not math.isclose(float(fps), clip.fps)
            or first + len(quads) > math.ceil(clip.duration * fps)):
        raise ValueError("The saved track does not match this clip.")
    return ScreenTrack(first, first + len(quads) - 1, fps, tuple(quads))
