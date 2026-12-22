"""The audio of two recordings joined into one file, for merging them.

Each part, whatever its format, rate or channels, is decoded by ffmpeg into a
temporary WAV outside RECORDINGS_DIR, 48 kHz mono: the length of the first is
then its number of samples, so the later part's segments move by exactly the
time its sound starts at. Both are joined, one right after the other, into a
FLAC in RECORDINGS_DIR (about half the size of a WAV; the player and the
pipeline read it). The temporary files always go; on failure the joined file
too, so nothing is left behind.
"""
import subprocess
import tempfile
import uuid
import wave
from pathlib import Path

from app.logger import get_logger

log = get_logger("AudioMerge")

MERGED_PREFIX = "sonorus-merged-"
SAMPLE_RATE = 48000


class AudioMergeError(Exception):
    """ffmpeg could not read a part or write the joined file."""


def _ffmpeg() -> str:
    return "ffmpeg"


def _run(cmd: list[str]) -> None:
    try:
        proc = subprocess.run(cmd, capture_output=True)
    except OSError as e:
        raise AudioMergeError(f"Could not run ffmpeg: {e}") from e
    if proc.returncode != 0:
        lines = proc.stderr.decode(errors="replace").strip().splitlines()
        raise AudioMergeError(lines[-1] if lines else f"ffmpeg exited with code {proc.returncode}")


def _decode(src: str, out: Path) -> float:
    """src as 16-bit 48 kHz mono WAV at out; its length in seconds."""
    _run([_ffmpeg(), "-v", "error", "-nostdin", "-y", "-i", src, "-map", "0:a:0", "-vn",
          "-ac", "1", "-ar", str(SAMPLE_RATE), "-c:a", "pcm_s16le", str(out)])
    with wave.open(str(out), "rb") as w:
        return w.getnframes() / w.getframerate()


def join_audio(first: str, second: str, recordings_dir: str | Path) -> tuple[str, float]:
    """first and second one after the other in a new FLAC in recordings_dir.
    Returns its path and the time second starts at in it, in seconds.
    Raises AudioMergeError, leaving no file behind."""
    recordings = Path(recordings_dir)
    recordings.mkdir(parents=True, exist_ok=True)
    out = recordings / f"{MERGED_PREFIX}{uuid.uuid4()}.flac"
    with tempfile.TemporaryDirectory(prefix="sonorus-merge-") as tmp:
        a, b = Path(tmp) / "a.wav", Path(tmp) / "b.wav"
        try:
            offset = _decode(first, a)
            _decode(second, b)
            _run([_ffmpeg(), "-v", "error", "-nostdin", "-y", "-i", str(a), "-i", str(b),
                  "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[out]", "-map", "[out]",
                  "-c:a", "flac", str(out)])
        except (AudioMergeError, OSError, wave.Error) as e:
            out.unlink(missing_ok=True)
            raise e if isinstance(e, AudioMergeError) else AudioMergeError(str(e)) from e
    log.info(f"Joined {first} and {second} into {out}, the second from {offset:.3f} s")
    return str(out), offset
