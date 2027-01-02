"""Regression tests for untrusted evidence image decoding (no database)."""
import base64
from io import BytesIO

import pytest
from PIL import Image

from app.core.exceptions import AppException
from app.services.returns import MAX_EVIDENCE_BASE64, sanitize


def encoded(raw):
    return base64.b64encode(raw).decode("ascii")


def picture(fmt="PNG", size=(8, 5), **kwargs):
    buffer = BytesIO()
    Image.new("RGB", size, color="blue").save(buffer, fmt, **kwargs)
    return buffer.getvalue()


@pytest.mark.parametrize("fmt", ["JPEG", "PNG"])
def test_reencode_supported_images(fmt):
    output = base64.b64decode(sanitize(encoded(picture(fmt))))
    with Image.open(BytesIO(output)) as image:
        assert image.format == "JPEG"
        assert image.mode == "RGB"
        assert image.size == (8, 5)
        image.load()


def test_thumbnail_and_metadata_stripped():
    exif = Image.Exif()
    exif[270] = "private photo description"
    output = base64.b64decode(
        sanitize(encoded(picture("JPEG", size=(2048, 1024), exif=exif)))
    )
    with Image.open(BytesIO(output)) as image:
        assert image.size == (1600, 800)
        assert 270 not in image.getexif()


def test_animated_png_is_rejected():
    buffer = BytesIO()
    Image.new("RGB", (8, 5), "blue").save(
        buffer, "PNG", save_all=True,
        append_images=[Image.new("RGB", (8, 5), "red")],
        duration=100, loop=0,
    )
    assert_rejected(encoded(buffer.getvalue()))


def assert_rejected(value):
    with pytest.raises(AppException) as error:
        sanitize(value)
    assert error.value.code == "INVALID_IMAGE"
    assert error.value.status_code == 422


@pytest.mark.parametrize("value", ["", "not base64!", "a" * (MAX_EVIDENCE_BASE64 + 1)])
def test_invalid_or_oversize_base64(value):
    assert_rejected(value)


@pytest.mark.parametrize("fmt", ["GIF", "TIFF", "BMP"])
def test_disallowed_formats(fmt):
    assert_rejected(encoded(picture(fmt)))


@pytest.mark.parametrize("fmt", ["JPEG", "PNG"])
def test_truncated_images(fmt):
    raw = picture(fmt)
    assert_rejected(encoded(raw[: len(raw) // 2]))


def test_bad_png_checksum():
    raw = bytearray(picture())
    # Flip one byte in an IDAT checksum, not any image payload.
    start = raw.index(b"IDAT")
    length = int.from_bytes(raw[start - 4 : start], "big")
    raw[start + 4 + length] ^= 1
    assert_rejected(encoded(raw))


def test_pixel_limit_before_conversion():
    assert_rejected(encoded(picture(size=(4001, 2000))))
