"""A speaker's photo from a picture on this computer, named by its path as an
agent gives it (app/mcp/speaker_tools.py): read_photo_file() reads it,
square_photo() makes the square the UI makes when the user picks one
(ui/src/components/PhotoCrop/crop.ts), from the middle of the picture.

Every refusal is a PhotoFileError of one line: what happened, then what to do.
None repeats anything of the file."""
import io
import os
import stat
from pathlib import Path

from PIL import Image, ImageOps

# A picture straight from a camera, not the small square that is kept.
MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_PIXELS = 50_000_000
PHOTO_SIZE = 256
SQUARE_TYPE = "image/jpeg"

_FORMATS = ("JPEG", "PNG", "WEBP")


class PhotoFileError(ValueError):
    """A picture that cannot be used."""


def _too_many_pixels() -> PhotoFileError:
    return PhotoFileError("The image has more than 50 megapixels: give a smaller one.")


def read_photo_file(path: str) -> bytes:
    """The bytes of the file at an absolute path."""
    # Windows reaches a server through such a path, and the app makes no request
    # of its own; \\.\ names devices.
    if path.replace("/", "\\").startswith("\\\\"):
        raise PhotoFileError("The path is not of a file on this computer: give the absolute path of a local file.")
    if not Path(path).is_absolute():
        raise PhotoFileError("The path is not absolute: give the absolute path of an image on this computer.")
    try:
        # Asked before opening: opening a pipe would wait for its other end.
        info = os.stat(path)
        if not stat.S_ISREG(info.st_mode):
            raise PhotoFileError("The path is not a file: give the absolute path of an image.")
        data = b""
        if info.st_size <= MAX_FILE_BYTES:
            with open(path, "rb") as file:
                data = file.read(MAX_FILE_BYTES + 1)
    except (FileNotFoundError, NotADirectoryError):
        raise PhotoFileError("No file at this path: check it and give the absolute path of an image.")
    except PhotoFileError:
        raise
    except (OSError, ValueError):  # ValueError: a null character in the path
        raise PhotoFileError("The file cannot be read: check the path and who may read it.")
    if info.st_size > MAX_FILE_BYTES or len(data) > MAX_FILE_BYTES:
        raise PhotoFileError("The file is larger than 20 MB: give a smaller image.")
    return data


def square_photo(data: bytes) -> bytes:
    """The middle of a JPEG, PNG or WebP picture as a JPEG of PHOTO_SIZE pixels,
    turned as its EXIF says. Of its metadata only the colour profile is kept."""
    try:
        image = Image.open(io.BytesIO(data), formats=_FORMATS)
    except Image.DecompressionBombError:
        raise _too_many_pixels()
    except Exception:
        raise PhotoFileError("The file is not a JPEG, PNG or WebP image: give one, or save the picture as JPEG first.")
    if image.width * image.height > MAX_PIXELS:
        raise _too_many_pixels()
    profile = image.info.get("icc_profile") if image.mode in ("RGB", "RGBA") else None
    try:
        # A large JPEG is unpacked at a fraction of its size, still above the square's.
        image.draft(None, (PHOTO_SIZE * 2, PHOTO_SIZE * 2))
        image = ImageOps.exif_transpose(image).convert("RGBA")
        image = ImageOps.fit(image, (PHOTO_SIZE, PHOTO_SIZE), Image.Resampling.LANCZOS)
        square = Image.new("RGB", image.size, "white")
        square.paste(image, mask=image.getchannel("A"))
        out = io.BytesIO()
        square.save(out, "JPEG", quality=90, icc_profile=profile)
    except Exception:
        raise PhotoFileError("The image is damaged: give another one.")
    return out.getvalue()
