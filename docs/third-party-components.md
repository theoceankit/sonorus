---
sidebar_position: 99
---

# Third-party components

Sonorus is released under the [MIT License](https://github.com/theoceankit/sonorus/blob/main/LICENSE),
copyright the Sonorus authors. This page lists the parts made by others that Sonorus ships inside the
app, with their authors and licences. Settings links here, under the version (Third-party components).

## Where the licences are

Every installer carries the licence of Sonorus and `THIRD_PARTY_NOTICES.txt`, the full licence texts of
everything below, in the `licenses` folder of the app's resources:

| System | Folder |
|---|---|
| Windows | `resources\licenses\` in the install folder |
| macOS | `Sonorus.app/Contents/Resources/licenses/` |
| Linux | `resources/licenses/` inside the AppImage (`./Sonorus-*.AppImage --appimage-extract` unpacks it) |

The build writes the file from what it actually packs and stops when a package it would ship has no
licence it can name and quote ([Packaging](distribution/packaging.md#3-licences-scriptscollect-licensesjs)).

## Speaker diarization model

Sonorus ships the pyannote speaker diarization pipeline **speaker-diarization-community-1**: it tells
the speakers of a recording apart, and its speaker embedding model recognizes their voices across
recordings. It comes with the app, so no Hugging Face account, token or download is needed.

| | |
|---|---|
| Source | [huggingface.co/pyannote/speaker-diarization-community-1](https://huggingface.co/pyannote/speaker-diarization-community-1) |
| Revision | `3533c8cf8e369892e6b79ff1bf80f7b0286a54ee` (2025-09-29) |
| Licence | [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/) |
| Changes | None. Only the files the pipeline loads are included: `config.yaml`, `segmentation/`, `embedding/` and `plda/` with their READMEs. |

Authors:

- **Pipeline and segmentation model**: pyannote, by Hervé Bredin and Alexis Plaquet
  ([pyannote-audio](https://github.com/pyannote/pyannote-audio)).
- **Speaker embedding model** (`embedding/`): WeSpeaker ResNet34-LM trained on VoxCeleb, by Hongji Wang,
  Chengdong Liang, Shuai Wang, Zhengyang Chen, Binbin Zhang, Xu Xiang, Yanlei Deng and Yanmin Qian:
  "Wespeaker: A research and production oriented speaker embedding learning toolkit", ICASSP 2023
  ([wespeaker](https://github.com/wenet-e2e/wespeaker)). Copied by pyannote from
  [pyannote/wespeaker-voxceleb-resnet34-LM](https://huggingface.co/pyannote/wespeaker-voxceleb-resnet34-LM).
- **PLDA model for VBx clustering** (`plda/`): [BUT Speech@FIT](https://speech.fit.vut.cz/), integrated
  into pyannote.audio by Jiangyu Han and Petr Pálka.

The licensor offers the model as-is and as-available, without warranties of any kind; see section 5
of the licence. The full licence text and a notice with the same attribution lie next to the model's
files: `models/speaker-diarization-community-1/LICENSE` and `NOTICE` in the repository, and in the
`backend/models/speaker-diarization-community-1/` folder of the app's resources once installed.

How the model is packaged and checked: [Packaging](distribution/packaging.md); every model the app
uses: [Dependencies](environment/dependencies.md).

## ffmpeg

Sonorus runs [FFmpeg](https://ffmpeg.org) as a separate program to read audio. The binary comes unchanged
from [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static); these builds are licensed under the
GNU General Public License, version 3 or later. Its licence and the README of the build lie next to it
(`backend/bin/ffmpeg.LICENSE` and `ffmpeg.README`) and in `THIRD_PARTY_NOTICES.txt`, with the version of
FFmpeg and where its source is.

## Python and its packages

The backend runs on a [python-build-standalone](https://github.com/astral-sh/python-build-standalone)
interpreter (Python Software Foundation License) with the libraries of `requirements.packaged.txt` and
what they depend on: PyTorch, WhisperX, faster-whisper, CTranslate2, pyannote.audio, onnxruntime, NumPy,
FastAPI and others, under permissive licences (MIT, BSD, Apache-2.0) and a few weak copyleft ones
(MPL-2.0: certifi, tqdm; LGPL-3.0-or-later: recurring-ical-events, x-wr-timezone, shipped unmodified as
separate packages, replaceable in the bundled interpreter). `THIRD_PARTY_NOTICES.txt` lists every
package with its version, licence and text.

## UI libraries

The window is built with React, Radix UI, TanStack Query, Tiptap and ProseMirror, among others, under the
MIT License (tslib: 0BSD). `THIRD_PARTY_NOTICES.txt` lists every package whose code is in the UI build.

## Inter font

The UI is set in [Inter](https://github.com/rsms/inter) by the Inter Project Authors, under the SIL Open
Font License 1.1 (`ui/public/licenses/Inter-LICENSE.txt`, in the app also in `THIRD_PARTY_NOTICES.txt`).

## NLTK Punkt sentence data

Alignment splits text into sentences with the Punkt models of [NLTK Data](https://github.com/nltk/nltk_data)
(`punkt_tab`, by Jan Strunk and Tibor Kiss and contributors), shipped unchanged.

## Electron and Chromium

The app runs on [Electron](https://www.electronjs.org) (MIT License), which includes Chromium. The
licences of Chromium and its components are in `LICENSES.chromium.html`: next to the Sonorus program on
Linux and Windows, in `licenses/electron/` on macOS.

## Microsoft Visual C++ runtime

The Windows installer carries the C++ runtime DLLs of the Microsoft Visual C++ Redistributable, which the
Microsoft Software License Terms for Visual Studio allow to be distributed with an application.

## Downloaded later, not part of the installer

Whisper and alignment models (Settings → Models) and the GPU acceleration pack (CUDA builds of PyTorch)
are downloaded on the user's request from their publishers and come under their own licences; Sonorus
does not pass them on. Every model and its source: [Dependencies](environment/dependencies.md).
