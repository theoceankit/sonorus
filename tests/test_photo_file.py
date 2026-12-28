"""A picture an agent names by its path (app/services/photo_file.py): what is
read, what is refused, and the square made of it. The pictures are drawn here
with Pillow."""
import io
import os
import struct
import zlib

import pytest
from PIL import Image, ImageFile

from app.services import photo_file
from app.services.photo_file import PHOTO_SIZE, PhotoFileError, read_photo_file, square_photo


def _bytes(image, fmt="JPEG", **options):
    out = io.BytesIO()
    image.save(out, fmt, **options)
    return out.getvalue()


def _halves(width, height, left, right):
    image = Image.new("RGB", (width, height), left)
    image.paste(right, (width // 2, 0, width, height))
    return image


def _near(pixel, colour):
    return all(abs(a - b) < 40 for a, b in zip(pixel, colour))


def _square(data):
    image = Image.open(io.BytesIO(square_photo(data)))
    image.load()
    return image


# ── Reading the file ──────────────────────────────────────────────────────────

def test_reads_a_file_by_its_absolute_path(tmp_path):
    path = tmp_path / "anna.jpg"
    path.write_bytes(b"picture")
    assert read_photo_file(str(path)) == b"picture"


@pytest.mark.parametrize("path", ["anna.jpg", "~/anna.jpg", "", "https://example.com/anna.jpg", "file:///tmp/anna.jpg"])
def test_a_path_that_is_not_absolute_is_refused(path):
    with pytest.raises(PhotoFileError, match="absolute path"):
        read_photo_file(path)


@pytest.mark.parametrize("path", [r"\\server\share\anna.jpg", "//server/share/anna.jpg", r"\\.\pipe\x"])
def test_a_network_path_is_refused_before_anything_asks_for_it(path, monkeypatch):
    monkeypatch.setattr(photo_file.os, "stat", lambda *_: pytest.fail("the path was looked up"))
    with pytest.raises(PhotoFileError, match="on this computer"):
        read_photo_file(path)


def test_a_missing_file_a_folder_and_a_broken_path_are_refused(tmp_path):
    with pytest.raises(PhotoFileError, match="No file"):
        read_photo_file(str(tmp_path / "none.jpg"))
    with pytest.raises(PhotoFileError, match="not a file"):
        read_photo_file(str(tmp_path))
    with pytest.raises(PhotoFileError):
        read_photo_file(str(tmp_path) + "/a\0b")


@pytest.mark.skipif(not hasattr(os, "mkfifo"), reason="no named pipes here")
def test_a_pipe_is_refused_without_waiting_for_it(tmp_path):
    pipe = tmp_path / "pipe.jpg"
    os.mkfifo(pipe)
    with pytest.raises(PhotoFileError, match="not a file"):
        read_photo_file(str(pipe))


def test_a_file_over_the_limit_is_refused(tmp_path, monkeypatch):
    monkeypatch.setattr(photo_file, "MAX_FILE_BYTES", 10)
    path = tmp_path / "big.jpg"
    path.write_bytes(b"x" * 11)
    with pytest.raises(PhotoFileError, match="larger than 20 MB"):
        read_photo_file(str(path))


# ── The square ────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("fmt", ["JPEG", "PNG", "WEBP"])
def test_a_picture_becomes_a_small_jpeg_square(fmt):
    image = _square(_bytes(Image.new("RGB", (900, 600), "red"), fmt))
    assert image.format == "JPEG"
    assert image.size == (PHOTO_SIZE, PHOTO_SIZE) == (256, 256)


def test_a_small_picture_is_made_as_large():
    assert _square(_bytes(Image.new("RGB", (40, 90), "red"))).size == (256, 256)


def test_the_square_is_the_middle_of_the_picture():
    image = Image.new("RGB", (900, 300), "red")
    image.paste("blue", (300, 0, 600, 300))
    square = _square(_bytes(image, "PNG"))
    assert all(_near(square.getpixel(at), (0, 0, 255)) for at in [(8, 128), (128, 128), (247, 128)])


def test_the_picture_is_turned_as_its_exif_says():
    image = _halves(400, 400, "red", "blue")
    exif = Image.Exif()
    exif[0x0112] = 6  # shown turned a quarter clockwise: the left side is the top
    square = _square(_bytes(image, exif=exif, quality=95))
    assert _near(square.getpixel((128, 30)), (255, 0, 0))
    assert _near(square.getpixel((128, 225)), (0, 0, 255))


def test_nothing_but_the_colour_profile_is_kept_of_the_metadata():
    exif = Image.Exif()
    exif[0x010F] = "Camera"
    square = _square(_bytes(Image.new("RGB", (300, 300), "red"), exif=exif, icc_profile=b"profile"))
    assert not square.getexif()
    assert square.info["icc_profile"] == b"profile"


def test_what_is_see_through_becomes_white():
    square = _square(_bytes(Image.new("RGBA", (300, 300), (0, 0, 0, 0)), "PNG"))
    assert _near(square.getpixel((128, 128)), (255, 255, 255))


@pytest.mark.parametrize("mode", ["L", "P", "CMYK", "LA"])
def test_other_colour_modes_are_taken(mode):
    fmt = "JPEG" if mode == "CMYK" else "PNG"
    assert _square(_bytes(Image.new(mode, (300, 300)), fmt)).mode == "RGB"


@pytest.mark.parametrize("data", [b"", b"secret text", _bytes(Image.new("RGB", (9, 9)), "GIF"), _bytes(Image.new("RGB", (9, 9)), "BMP")])
def test_anything_but_jpeg_png_and_webp_is_refused_without_a_word_of_it(data):
    with pytest.raises(PhotoFileError) as refusal:
        square_photo(data)
    assert "not a JPEG, PNG or WebP image" in str(refusal.value)
    assert "secret" not in str(refusal.value)


def test_a_cut_off_picture_is_refused():
    data = _bytes(Image.effect_noise((400, 400), 90).convert("RGB"))
    with pytest.raises(PhotoFileError, match="damaged"):
        square_photo(data[:len(data) // 2])


def _png_header(width, height):
    """A PNG that claims this size and has almost no pixels in it."""
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(b"\0")))


# Over the limit of the app, and so far over it that Pillow itself refuses.
@pytest.mark.parametrize("side", [7_100, 60_000])
def test_too_many_pixels_are_refused_before_they_are_read(side, monkeypatch):
    monkeypatch.setattr(ImageFile.ImageFile, "load", lambda *_: pytest.fail("the pixels were read"))
    with pytest.raises(PhotoFileError, match="50 megapixels"):
        square_photo(_png_header(side, side))
