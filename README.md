<p align="center">
  <img src="docs/assets/readme/header.webp" alt="Sonorus: local meeting transcripts that remember every speaker. No bot in the call, open to your AI agent over MCP." width="720">
</p>

<p align="center">
  <a href="https://github.com/theoceankit/sonorus/releases"><b>Download</b></a>
  &nbsp;&nbsp;&nbsp;
  <a href="https://theoceankit.github.io/sonorus/"><b>Documentation</b></a>
</p>

<p align="center">
  <a href="https://github.com/theoceankit/sonorus/releases/latest"><img src="https://img.shields.io/github/v/release/theoceankit/sonorus" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-lightgrey" alt="Platforms: Linux, Windows, macOS">
  <a href="https://github.com/theoceankit/sonorus/actions/workflows/tests.yml"><img src="https://github.com/theoceankit/sonorus/actions/workflows/tests.yml/badge.svg?branch=main" alt="Tests"></a>
  <a href="docs/api/mcp.md"><img src="https://img.shields.io/badge/MCP-server-8A2BE2" alt="MCP server"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-brightgreen" alt="PRs welcome"></a>
</p>

Sonorus is a free, open-source app that records and transcribes meetings on your computer. Record a call in any app, whether it's Zoom, Google Meet, Microsoft Teams or something else, and no bot joins the meeting. Name the people you meet with once, and they are recognized by voice in every meeting after.

Connect Claude Code, Codex or any other MCP client to search and summarize your meetings.

<p align="center">
  <img src="docs/assets/readme/hero.webp" alt="The Sonorus editor with a meeting transcript and the minutes Claude Code wrote into its note over MCP" width="100%">
</p>

## What it does

<img src="docs/assets/readme/voices.webp" alt="Two turns of a transcript, and the card that says an unknown voice sounds like Zeus" width="420" align="right">

### Knows who is speaking

Sonorus keeps a voice profile for every person you name. In the next recording it names them on its own, and for a voice it is not sure about it suggests who it sounds like.

<br clear="right">
<br>

<img src="docs/assets/readme/calls.webp" alt="The recording control with microphone and system sound levels, and the text of the call as it is spoken" width="420" align="right">

### Records any call, no bot in the meeting

Record your microphone and the sound of the call from any app: Zoom, Meet, Teams, a phone call on the speaker. The text appears while you talk.

<br clear="right">
<br>

<img src="docs/assets/readme/agents.webp" alt="Claude Code searches the meetings over MCP for a decision, in front of the minutes it wrote into a note" width="420" align="right">

### Works with your AI agent

Turn on the MCP server and your agent can search your calls, read transcripts and write summaries and action items into the note of a recording.

<br clear="right">
<br>

<img src="docs/assets/readme/calendar.webp" alt="A notification that a call started, and the calendar event the recording is named after, with its participants" width="420" align="right">

### Starts with your calls, names them from your calendar

When a call starts, Sonorus offers to record it, and it can stop on its own when the call ends. Add your calendar and each recording gets the name of the meeting going on, linked to the event and its invitees.

<br clear="right">
<br>

**Private by design.** Audio, transcripts and voice profiles stay on your computer. Nothing you record leaves the machine; the app goes online only to download the models you choose.

---

## Install

Installers for Linux, macOS (Apple Silicon) and Windows are on the
[Releases](https://github.com/theoceankit/sonorus/releases) page. They include Python and every
library the app needs; transcription models are downloaded in **Settings → Models**. Per-platform
instructions: [Build and install](https://theoceankit.github.io/sonorus/category/build-and-install/).

---

## Requirements (from source)

- Python 3.12
- Node.js 22.22.2+
- ffmpeg (for audio decoding)
- CUDA optional (CPU works, slower)

On macOS, install Node.js and ffmpeg via Homebrew:

```bash
brew install node ffmpeg
```

---

## Setup

### 1. Python environment

```bash
python3.12 -m venv .venv
```

The commands below call `.venv/bin/...` directly, so the environment does not need to be activated.
On Windows, use `.venv\Scripts\...` instead.

### 2. Install PyTorch

PyTorch must be installed before the other packages because the right build depends on your hardware.

```bash
# NVIDIA GPU (Linux/Windows)
.venv/bin/pip install torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cu128

# CPU only (Linux/Windows)
.venv/bin/pip install torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cpu

# macOS: standard PyPI, CPU only
.venv/bin/pip install torch==2.8.0 torchaudio==2.8.0
```

For other configurations see [pytorch.org/get-started/locally](https://pytorch.org/get-started/locally/).

### 3. Install remaining dependencies

```bash
.venv/bin/pip install -r requirements.txt
.venv/bin/python scripts/fetch_nltk_data.py   # sentence data for alignment (NLTK punkt_tab), into the venv
npm ci
npm --prefix ui ci && npm run build:ui   # the interface, which npm start loads
```

Live recording is done by the backend, the microphone too. On Linux it needs `parec` and `pactl` (`pulseaudio-utils`; `libpulse` on Arch Linux). On macOS it needs the capture helper (requires Xcode Command Line Tools), on Windows its own helper:

```bash
npm run build:capture       # macOS
npm run build:capture:win   # Windows, or mingw-w64 elsewhere
```

---

## Running

```bash
npm start
```

This starts the backend as well. A development build keeps its data (database, recordings, models)
apart from an installed Sonorus: in `~/.config/sonorus-dev` on Linux, in Electron's `userData` folder
on other platforms. Download a transcription model in **Settings → Models** before the first
transcription.

### Working on the interface

The interface is a React and TypeScript app in `ui/`, built into `ui/dist`. Run `npm run build:ui` after
changing it, or work with hot reload:

```bash
npm run dev:ui                  # the app with hot reload
VITE_SONORUS_FIXTURES=1 npm run dev:ui  # the same on fixtures, without real data
npm --prefix ui run storybook   # component catalog at http://localhost:6006
```

Details: [Electron UI](docs/ui/electron/overview.md).

To run the backend alone (API work), start it as below. It reads no `.env` and needs no token.

```bash
.venv/bin/uvicorn app.api.main:app --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 5
```

It keeps its data in `$SONORUS_DATA_DIR`, or the current directory if that is unset.

---

## Stack

| Component | Role |
|---|---|
| [WhisperX](https://github.com/m-bain/whisperX) | ASR + word-level timestamp alignment |
| [PyAnnote](https://github.com/pyannote/pyannote-audio) | Speaker diarization + embedding extraction |
| FastAPI + uvicorn | REST + WebSocket backend |
| Electron + React | Desktop UI |
| SQLite | Speaker memory and transcript storage |

---

## How it works

**Pipeline:**
```
copy audio → transcribe → extract embeddings → resolve speakers → build transcript
          → [user review] → commit → save
```

**Transcription queue:** imports and recordings are queued and transcribed one at a time in the background. The queue can be paused and resumed (a paused job starts over), reordered by drag and drop, and failed jobs retried; a live recording pauses it. It survives app restarts. Settings → *Start transcription* chooses whether new files start on their own or wait for Start.

**Speaker memory:** each speaker is stored as a UUID with a voice embedding in `speaker_memory.db`. On each new session, known speakers are matched by cosine similarity (threshold 0.75). Corrections made by the user feed back into the embeddings on commit, improving future recognition.

---

## Tests

```bash
.venv/bin/python -m pytest tests/ -v
node --test 'tests/electron/*.test.js'
node --test 'tests/build/*.test.js'
npm --prefix ui test
npm run test:e2e        # the built app end to end on seeded data
```

Tests do not require ML models or audio files. See [CONTRIBUTING.md](CONTRIBUTING.md#tests).

---

## Documentation

The documentation is published at [theoceankit.github.io/sonorus](https://theoceankit.github.io/sonorus/). Its texts are in `docs/`; the Docusaurus site that renders them is in `website/`. To run locally (it opens at `http://localhost:3000/sonorus/`):

```bash
cd website && npm ci && npm start
```

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). If you work with an AI coding tool, it reads [AGENTS.md](AGENTS.md).
Everyone who takes part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

Found a security vulnerability? Report it privately, see [SECURITY.md](SECURITY.md).

---

## License

Sonorus is released under the [MIT License](LICENSE). The installers also carry components made by
others under their own licences, listed in [Third-party components](docs/third-party-components.md).
