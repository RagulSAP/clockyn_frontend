"""One still logo, positioned in the displayed video's native pixel coordinates."""

from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps


def load_image(path: Path) -> Image.Image:
    with Image.open(path, formats=["PNG", "JPEG", "WEBP"]) as source:
        if getattr(source, "is_animated", False):
            raise ValueError("Choose a still PNG, JPEG or WebP image.")
        image = ImageOps.exif_transpose(source).convert("RGBA")
    if image.getbbox() is None:
        raise ValueError("The logo is completely transparent. Choose a visible image.")
    return image


@dataclass(frozen=True)
class Logo:
    image: Image.Image
    x: int
    y: int

    @property
    def center(self) -> tuple[float, float]:
        return self.x + self.image.width / 2, self.y + self.image.height / 2

    def move(self, frame: tuple[int, int], x: float, y: float) -> "Logo":
        return Logo(self.image, min(max(0, round(x)), frame[0] - self.image.width),
                    min(max(0, round(y)), frame[1] - self.image.height))

    @classmethod
    def place(cls, source: Image.Image, frame: tuple[int, int], center: tuple[float, float],
              size: float, opacity: float) -> "Logo":
        if not 0 < size <= 100 or not 0 < opacity <= 100:
            raise ValueError("Size and opacity must be between 0 (exclusive) and 100%.")
        scale = min(frame[0] / source.width, frame[1] / source.height) * size / 100
        width = max(1, round(source.width * scale))
        height = max(1, round(source.height * scale))
        image = source.resize((width, height), Image.Resampling.LANCZOS)
        if opacity < 100:
            image.putalpha(image.getchannel("A").point(lambda a: a * opacity / 100))
        return cls(image, 0, 0).move(frame, center[0] - width / 2, center[1] - height / 2)

    def paint(self, rgb: np.ndarray) -> None:
        patch = rgb[self.y:self.y + self.image.height, self.x:self.x + self.image.width]
        background = Image.fromarray(patch)
        background.paste(self.image, mask=self.image)
        patch[:] = np.asarray(background)
