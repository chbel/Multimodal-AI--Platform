"""Image validation, metadata and model-ready encoding shared by the vision endpoints."""
from __future__ import annotations

import base64
import io
from dataclasses import dataclass
from typing import List

from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps, ImageStat, UnidentifiedImageError

MAX_UPLOAD_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 40_000_000  # ~ 8000 x 5000; a small file can still decode to gigabytes
Image.MAX_IMAGE_PIXELS = MAX_PIXELS
MODEL_MAX_SIDE = 1280


@dataclass
class PreparedImage:
    image: Image.Image
    width: int
    height: int
    format: str
    size_bytes: int
    data_url: str  # resized JPEG for the model

    def metadata(self) -> dict:
        return {
            "width": self.width,
            "height": self.height,
            "format": self.format,
            "size_kb": round(self.size_bytes / 1024, 1),
            "average_color": average_color(self.image),
            "dominant_colors": dominant_colors(self.image),
            "brightness": round(brightness(self.image), 1),
        }


async def prepare_upload(file: UploadFile) -> PreparedImage:
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image is larger than 8 MB")
    try:
        probe = Image.open(io.BytesIO(raw))
        if probe.width * probe.height > MAX_PIXELS:
            raise HTTPException(status_code=413, detail=f"Image is {probe.width} x {probe.height} px; the limit is 40 megapixels")
        probe.verify()
        image = Image.open(io.BytesIO(raw))
        fmt = (image.format or "unknown").upper()
        image = ImageOps.exif_transpose(image)
        image.load()
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise HTTPException(status_code=413, detail="Image has too many pixels; the limit is 40 megapixels")
    except (UnidentifiedImageError, OSError, ValueError):
        raise HTTPException(status_code=400, detail="Invalid image file")
    width, height = image.size
    return PreparedImage(image=image, width=width, height=height, format=fmt, size_bytes=len(raw), data_url=to_data_url(image))


def to_data_url(image: Image.Image, max_side: int = MODEL_MAX_SIDE) -> str:
    copy = image.convert("RGB")
    copy.thumbnail((max_side, max_side))
    buffer = io.BytesIO()
    copy.save(buffer, format="JPEG", quality=85)
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")


def average_color(image: Image.Image) -> str:
    r, g, b = ImageStat.Stat(image.convert("RGB").resize((64, 64))).mean[:3]
    return f"#{int(r):02x}{int(g):02x}{int(b):02x}"


def dominant_colors(image: Image.Image, count: int = 5) -> List[str]:
    small = image.convert("RGB").resize((96, 96))
    quantized = small.quantize(colors=count, method=Image.Quantize.MEDIANCUT)
    palette = quantized.getpalette() or []
    ranked = sorted(quantized.getcolors() or [], reverse=True)
    return [f"#{palette[i * 3]:02x}{palette[i * 3 + 1]:02x}{palette[i * 3 + 2]:02x}" for _, i in ranked[:count]]


def brightness(image: Image.Image) -> float:
    return ImageStat.Stat(image.convert("L").resize((64, 64))).mean[0]


def image_content(data_url: str, text: str) -> list:
    """OpenAI/OpenRouter multimodal message content."""
    return [{"type": "text", "text": text}, {"type": "image_url", "image_url": {"url": data_url}}]
