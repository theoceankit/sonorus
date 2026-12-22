import os
import sys
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.routing import Route

_verbose = os.getenv("VERBOSE", "false").lower() == "true"
if not _verbose:
    from app.warnings import suppress_ml_noise
    suppress_ml_noise("startup")

from app.logger import get_logger, setup_logging
from app.api.routers import transcripts, speakers, transcription, models, audio_capture, data, folders, gpu, integrations, search, events, calendars
from app.api.access import LocalOnly, TokenRequired, dev_origin, has_token, health_proof
from app.api.refusals import Refusal, refusal_handler
from app.api.dependencies import (
    get_app_settings, get_live_recording_service, get_memory_service, get_mic_activity_service, get_storage_service,
    get_transcription_queue,
)
from app.db.migrations import SchemaRefused, ensure_schema
from app.lifeline import take_stdin, watch_lifeline
from app.mcp.endpoint import McpEndpoint
from app.services.app_settings import MCP_ENABLED
from app.services.audio_export import remove_orphan_exports
from app.services.audio_store import remove_orphan_imports, remove_orphan_levels
from app.services.commit_service import CommitService
from app.services.speaker_photos import remove_orphan_photos
from app.version import get_version
import app.config as config

setup_logging(default_level="info")
log = get_logger("api")


# Electron shows why the backend did not start when stderr has this line
# (electron/database-refusal.js).
DB_REFUSED_MARKER = "SONORUS_DB_REFUSED"


def open_database() -> None:
    """The schema first of all (app/db/migrations.py): no service touches a
    database that is not at it. A refused database stops the start-up."""
    try:
        ensure_schema(config.DB_PATH)
    except SchemaRefused as refused:
        log.error(f"Database refused: {refused}")
        sys.stderr.write(f"{DB_REFUSED_MARKER} {refused.kind}\n")
        sys.stderr.flush()
        raise


def check_access() -> None:
    """The installed app always gives its backend a token (electron/backend.js):
    without one it would answer every user of the computer, so it does not start."""
    if config.API_TOKEN is not None:
        return
    if os.getenv("SONORUS_PACKAGED") == "1":
        raise RuntimeError("SONORUS_API_TOKEN is not set: the installed app's backend needs it")
    log.warning("No SONORUS_API_TOKEN: every user of this computer can reach this backend and its data")


# How long after start-up the backend works out config.DEVICE (importing torch,
# under a second) in the background: by then the window has its first data, and
# Settings → GPU, which reads it, does not wait for torch.
DEVICE_WARMUP_DELAY_S = 2.0


def warm_up_device(delay_s: float = DEVICE_WARMUP_DELAY_S) -> threading.Timer:
    def read():
        try:
            config.DEVICE
        except Exception as exc:  # the first real reader reports it again
            log.warning(f"Finding the device failed: {exc}")
    timer = threading.Timer(delay_s, read)
    timer.daemon = True
    timer.name = "device-warmup"
    timer.start()
    return timer


@asynccontextmanager
async def lifespan(app: FastAPI):
    check_access()
    open_database()
    storage = get_storage_service()
    memory = get_memory_service()
    queue = get_transcription_queue()
    # Import copies no transcript and no queued job references (e.g. the
    # backend stopped between copying a file and queuing it).
    remove_orphan_imports(config.RECORDINGS_DIR, storage.audio_files() | queue.audio_paths())
    # Waveform levels go with their audio.
    remove_orphan_levels(config.RECORDINGS_DIR)
    remove_orphan_photos(config.SPEAKER_PHOTOS_DIR, memory.photo_names())
    # The temporary mp3 of an export the backend was stopped in the middle of.
    remove_orphan_exports()
    # The notes of live recordings the backend went down in the middle of.
    storage.keep_orphaned_job_notes(config.RECORDINGS_DIR)
    # Before the queue commits anything: profiles of an older way of averaging
    # voices are recomputed. On failure the memory stays unmarked and the next
    # start tries again; recognition works meanwhile on the old profiles.
    try:
        CommitService(memory, storage).recompute_outdated_profiles()
    except Exception as exc:
        log.error(f"Recomputing voice profiles failed: {exc}")
    if config.LIFELINE == "stdin":
        watch_lifeline(take_stdin())  # before anything starts a child process
    queue.start_worker()
    mic_activity = get_mic_activity_service()
    if config.MIC_WATCH:
        mic_activity.start()
    device_warmup = warm_up_device()
    async with mcp_endpoint.running():
        yield
    device_warmup.cancel()
    mic_activity.stop()
    # A recording still running when the backend goes down is not saved: its
    # capture processes and temp files are let go.
    get_live_recording_service().shutdown()
    queue.stop_worker()
    models.shutdown_executor()


def cors_origins(env=os.environ) -> list[str]:
    """Only the dev server's page needs CORS: the built UI is a file, which
    reads the answers without it."""
    origin = dev_origin(env)
    return [origin] if origin else []


app = FastAPI(title="Sonorus API", version=get_version(), lifespan=lifespan)

# The last one added runs first: other sites are refused before anything else, and
# the dev server's page can read a refusal for want of a token.
app.add_middleware(TokenRequired)
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins(),
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(LocalOnly)

app.add_exception_handler(Refusal, refusal_handler)


def _resolve(dependency):
    # The MCP tools take their services as the routes do, overrides included.
    return app.dependency_overrides.get(dependency, dependency)()


def _build_mcp_server():
    # Only once MCP is switched on: the SDK takes a few hundred ms to import.
    from app.mcp.server import build_server
    return build_server(storage=lambda: _resolve(get_storage_service), memory=lambda: _resolve(get_memory_service))


# /mcp: not a REST route (not in the OpenAPI schema); see app/mcp/endpoint.py.
mcp_endpoint = McpEndpoint(
    _build_mcp_server,
    enabled=lambda: _resolve(get_app_settings).get_bool(MCP_ENABLED),
    key=lambda: _resolve(get_app_settings).mcp_key(),
)
app.router.routes.append(Route("/mcp", endpoint=mcp_endpoint))

app.include_router(transcription.router)
app.include_router(transcripts.router)
app.include_router(folders.router)
app.include_router(speakers.router)
app.include_router(models.router)
app.include_router(audio_capture.router)
app.include_router(data.router)
app.include_router(gpu.router)
app.include_router(integrations.router)
app.include_router(calendars.router)
app.include_router(search.router)
app.include_router(events.router)


@app.get("/health")
def health(request: Request, challenge: str | None = Query(None, max_length=128)):
    # Anyone may ask: a stranger learns only that this is a Sonorus backend and
    # how it runs. The app knows its own by the proof (electron/backend-access.js).
    body = {
        "status": "ok",
        "packaged": os.getenv("SONORUS_PACKAGED") == "1",
        "protected": config.API_TOKEN is not None,
    }
    if challenge is not None and (proof := health_proof(challenge)) is not None:
        body["proof"] = proof
    if has_token(request.scope):
        body["data_dir"] = str(config.DATA_DIR)
        # Lets the app stop a development backend it uses but did not start.
        body["pid"] = os.getpid()
    return body
