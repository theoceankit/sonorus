"""app/lifeline.py: a backend started by the app ends when the app is gone.

The app holds the write end of the backend's stdin and never writes; the
pipe reaches EOF only when the app's process is gone, however it ended.
"""
import os
import signal
import subprocess
import sys
import threading
from pathlib import Path

from app.lifeline import request_shutdown, watch_lifeline

ROOT = Path(__file__).resolve().parent.parent


def test_eof_of_the_lifeline_asks_for_shutdown():
    read_fd, write_fd = os.pipe()
    gone = threading.Event()
    with os.fdopen(read_fd, "rb") as stream:
        thread = watch_lifeline(stream, on_gone=gone.set)
        os.close(write_fd)
        assert gone.wait(2)
        thread.join(2)


def test_an_open_lifeline_asks_for_nothing():
    read_fd, write_fd = os.pipe()
    gone = threading.Event()
    with os.fdopen(read_fd, "rb") as stream:
        thread = watch_lifeline(stream, on_gone=gone.set)
        assert thread.daemon
        assert not gone.wait(0.3)
        # The reader holds the stream until EOF: end it before the stream closes.
        os.close(write_fd)
        thread.join(2)


def test_shutdown_is_the_usual_one_then_a_hard_exit_if_it_hangs():
    calls = []

    request_shutdown(
        grace=7,
        raise_signal=lambda sig: calls.append(("signal", sig)),
        sleep=lambda seconds: calls.append(("sleep", seconds)),
        hard_exit=lambda code: calls.append(("exit", code)),
    )

    assert calls == [("signal", signal.SIGTERM), ("sleep", 7), ("exit", 1)]


# A parent as the app starts it: stdin a pipe that stays open, read by the
# lifeline. It starts a child that reads its own stdin and reports how that
# went, then waits for its lifeline to end.
PARENT = """
import subprocess, sys, threading
from app.lifeline import take_stdin, watch_lifeline

gone = threading.Event()
watch_lifeline(take_stdin(), on_gone=gone.set)
try:
    child = subprocess.run([sys.executable, "-c", "import sys; sys.stdin.buffer.read(); print('child read EOF')"],
                           stdout=subprocess.PIPE, text=True, timeout=10)
    print(child.stdout.strip(), flush=True)
except subprocess.TimeoutExpired:
    print("child hangs on the stdin of its parent", flush=True)
print("gone" if gone.wait(10) else "the lifeline did not end", flush=True)
"""


def test_a_child_process_does_not_get_the_lifeline_as_its_stdin():
    """On Windows a child that got the pipe hung at start-up while the backend
    was reading it: no model download and no transcription ever began."""
    parent = subprocess.Popen([sys.executable, "-c", PARENT], cwd=ROOT, text=True,
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    try:
        assert parent.stdout.readline().strip() == "child read EOF"
        parent.stdin.close()  # the app is gone
        assert parent.stdout.readline().strip() == "gone"
        assert parent.wait(10) == 0
    finally:
        parent.kill()
        parent.wait()
        parent.stdout.close()
