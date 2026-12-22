#!/usr/bin/env node
'use strict'

// Writes licenses-dist/, which electron-builder puts into every installer as
// resources/licenses/: LICENSE (Sonorus, MIT) and THIRD_PARTY_NOTICES.txt, the
// licences of everything the installer passes on from others. Run after
// scripts/bundle-backend.js and npm run build:ui, before electron-builder:
//   node scripts/collect-licenses.js
// It reads what was actually built: the Python packages installed in
// backend-dist/python-dist, the UI libraries the UI build lists in
// ui/dist/third-party.json, the ffmpeg licence in backend-dist/bin. A package
// without a licence it can name and quote stops the build; PYTHON_EXCEPTIONS
// and UI_EXCEPTIONS fill in the few that ship without one, each with a reason.

const fs   = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')

const ROOT     = path.resolve(__dirname, '..')
const BACKEND  = path.join(ROOT, 'backend-dist')
const UI_DIST  = path.join(ROOT, 'ui', 'dist')
const OUT      = path.join(ROOT, 'licenses-dist')
const DIARIZATION_MODEL = path.join('models', 'speaker-diarization-community-1')

// name → { license, reason, text }: packages whose metadata lacks a licence
// name or whose wheel carries no licence file. The texts are taken from the
// package's source repository at the shipped version and kept in build/licenses/.
const fromRepo = name => fs.readFileSync(path.join(ROOT, 'build', 'licenses', `${name}.LICENSE`), 'utf8')
const NO_FILE = 'The wheel names its licence but ships no licence file; text from its source repository'
const PYTHON_EXCEPTIONS = {
  ctranslate2: { license: 'MIT', reason: NO_FILE, text: fromRepo('ctranslate2') },
  flatbuffers: { license: 'Apache-2.0', reason: NO_FILE, text: fromRepo('flatbuffers') },
  primePy:     { license: 'MIT', reason: NO_FILE, text: fromRepo('primePy') },
  tokenizers:  { license: 'Apache-2.0', reason: NO_FILE, text: fromRepo('tokenizers') },
}
const UI_EXCEPTIONS = {
  'react-remove-scroll-bar': {
    license: 'MIT',
    reason: 'The package names MIT in package.json but ships no licence file; text from its source repository',
    text: fromRepo('react-remove-scroll-bar'),
  },
}

// Lists every distribution installed in the bundled interpreter with its
// licence metadata and its licence files: those of its .dist-info (PEP 639
// licenses/, LICENSE*, COPYING*, NOTICE*, AUTHORS*) and those at the top of its
// package folders (onnxruntime/LICENSE, onnxruntime/ThirdPartyNotices.txt).
// Runs the bundled Python itself, so it sees exactly what ships.
const LIST_DISTRIBUTIONS = String.raw`
import importlib.metadata as m, json, re, sys
NAME = re.compile(r'(^|/)(licen[cs]e|copying|notice|authors|copyright|thirdpartynotices)[^/]*$', re.I)
out = []
for d in m.distributions():
    md = d.metadata
    texts, seen = [], set()
    for f in d.files or []:
        p = str(f).replace('\\', '/')
        parts = p.split('/')
        meta = parts[0].endswith(('.dist-info', '.egg-info'))
        if p in seen or not (meta or len(parts) == 2):
            continue
        if not (NAME.search(p) or (meta and len(parts) > 2 and parts[1] == 'licenses')):
            continue
        try:
            text = f.read_text(encoding='utf-8')
        except Exception:
            continue
        if text and text.strip():
            seen.add(p)
            texts.append({'file': '/'.join(parts[1:]) if meta else p, 'text': text})
    out.append({
        'name': md['Name'], 'version': md['Version'],
        'expression': md.get('License-Expression'), 'license': md.get('License'),
        'classifiers': [c for c in (md.get_all('Classifier') or []) if c.startswith('License ::')],
        'texts': texts,
    })
json.dump(sorted(out, key=lambda e: e['name'].lower()), sys.stdout)
`

function pythonExe(pyDist, platform = process.platform) {
  return platform === 'win32' ? path.join(pyDist, 'python.exe') : path.join(pyDist, 'bin', 'python3')
}

// Python packages of a bundled interpreter: [{ name, version, license, texts }].
function pythonPackages(pyDist) {
  const res = spawnSync(pythonExe(pyDist), ['-I', '-c', LIST_DISTRIBUTIONS], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (res.error) throw res.error
  if (res.status !== 0) throw new Error(`Listing the bundled Python packages failed:\n${res.stderr}`)
  return JSON.parse(res.stdout).map(d => {
    const texts = [...d.texts]
    // A whole licence text in the License field is a text too.
    if (d.license && d.license.trim().includes('\n')) texts.push({ file: 'METADATA (License field)', text: d.license })
    return { name: d.name, version: d.version, license: licenseName(d) || licenseFromText(texts), texts }
  })
}

// The licence of a package by its metadata: the SPDX License-Expression, a
// one-line License field, the License classifiers, the first line of a licence
// text in the License field that names one. null when nothing names it.
function licenseName({ expression, license, classifiers = [] }) {
  if (expression && expression.trim()) return expression.trim()
  const field = (license || '').trim()
  if (field && !field.includes('\n') && field.length <= 100 && field.toUpperCase() !== 'UNKNOWN') return field
  const named = classifiers.map(c => c.split('::').map(s => s.trim())).filter(p => p.length > 2).map(p => p[p.length - 1])
  if (named.length) return named.join(', ')
  const first = field.split('\n')[0].trim()
  if (first && /licen[cs]e/i.test(first)) return first
  return null
}

// The licence a licence text names in its first line ("MIT License", "BSD
// 3-Clause License", "Apache License"), for packages whose metadata names none.
function licenseFromText(texts) {
  for (const { text } of texts) {
    const first = text.split('\n').map(l => l.trim()).find(Boolean) || ''
    if (/licen[cs]e/i.test(first) && first.length <= 60) return first
  }
  return null
}

function applyExceptions(entries, exceptions) {
  return entries.map(e => {
    const x = exceptions[e.name]
    if (!x) return e
    return { ...e, license: e.license || x.license, texts: e.texts.length ? e.texts : [{ file: x.reason, text: x.text }] }
  })
}

function licenseProblems(section, entries, exceptions) {
  const problems = []
  for (const e of applyExceptions(entries, exceptions)) {
    if (!e.license) problems.push(`${section}: ${e.name} ${e.version} has no licence name`)
    else if (!e.texts.length) problems.push(`${section}: ${e.name} ${e.version} has no licence text`)
  }
  return problems
}

// UI libraries the UI build put into ui/dist (ui/vite.config.ts writes the list).
function uiPackages(uiDist) {
  const list = path.join(uiDist, 'third-party.json')
  if (!fs.existsSync(list)) throw new Error(`${list} is missing: build the UI first (npm run build:ui)`)
  return JSON.parse(fs.readFileSync(list, 'utf8')).map(p => ({
    name: p.name, version: p.version, license: p.license || null,
    texts: p.text ? [{ file: 'LICENSE', text: p.text }] : [],
  }))
}

const readFile = (file, what) => {
  if (!fs.existsSync(file)) throw new Error(`${what}: ${file} is missing`)
  return fs.readFileSync(file, 'utf8')
}

// ffmpeg of ffmpeg-static, a GPL build: its licence and README, which
// bundle-backend.js copies next to the binary, and where its source is.
function ffmpegSection(backend, releaseTag) {
  const license = readFile(path.join(backend, 'bin', 'ffmpeg.LICENSE'), 'ffmpeg')
  const readme  = readFile(path.join(backend, 'bin', 'ffmpeg.README'), 'ffmpeg')
  const version = (readme.match(/version:\s*(\S+)/i) || [])[1]
  const lines = [
    'Sonorus runs the ffmpeg program (backend/bin) as a separate process to read audio.',
    'This ffmpeg build is licensed under the GNU General Public License, version 3 or later; its',
    'full text follows. The binary comes unchanged from the ffmpeg-static project:',
    `  https://github.com/eugeneware/ffmpeg-static/releases/tag/${releaseTag}`,
    'which names the builders of each platform and where their build sources are. FFmpeg source:',
    version ? `  https://ffmpeg.org/releases/ffmpeg-${version}.tar.xz` : '  https://ffmpeg.org/download.html',
    '',
    'About this build (ffmpeg.README):',
    '',
    readme.trimEnd(),
    '',
    'Licence (ffmpeg.LICENSE):',
    '',
    license.trimEnd(),
  ]
  return { title: 'ffmpeg', body: lines.join('\n') }
}

function diarizationSection(backend) {
  const dir = path.join(backend, DIARIZATION_MODEL)
  const notice = readFile(path.join(dir, 'NOTICE'), 'Diarization model')
  readFile(path.join(dir, 'LICENSE'), 'Diarization model')
  return {
    title: 'Speaker diarization model',
    body: [
      'Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0). The full licence text',
      'lies next to the model: backend/models/speaker-diarization-community-1/LICENSE.',
      '',
      notice.trimEnd(),
    ].join('\n'),
  }
}

function pythonSection(pyDist, platform = process.platform) {
  const candidates = platform === 'win32'
    ? [path.join(pyDist, 'LICENSE.txt')]
    : fs.readdirSync(path.join(pyDist, 'lib')).filter(n => /^python3\.\d+$/.test(n)).map(n => path.join(pyDist, 'lib', n, 'LICENSE.txt'))
  const file = candidates.find(f => fs.existsSync(f))
  if (!file) throw new Error(`Python: no LICENSE.txt in ${pyDist}`)
  return {
    title: 'Python',
    body: [
      'The Python interpreter of the backend (python-build-standalone, https://github.com/astral-sh/python-build-standalone).',
      'Its licence, with those of the libraries it is built with, follows.',
      '',
      fs.readFileSync(file, 'utf8').trimEnd(),
    ].join('\n'),
  }
}

function punktSection(pyDist) {
  const readme = path.join(pyDist, 'nltk_data', 'tokenizers', 'punkt_tab', 'README')
  const head = fs.existsSync(readme) ? fs.readFileSync(readme, 'utf8').split('\n').slice(0, 4).join('\n').trimEnd() : ''
  return {
    title: 'NLTK Punkt sentence data',
    body: [
      'Sentence tokenizer data (punkt_tab) from NLTK Data, https://github.com/nltk/nltk_data, used unchanged',
      'for alignment (backend/python-dist/nltk_data).',
      ...(head ? ['', head] : []),
    ].join('\n'),
  }
}

function interSection() {
  return {
    title: 'Inter font',
    body: [
      'The Inter typeface of the UI, https://github.com/rsms/inter.',
      '',
      readFile(path.join(ROOT, 'ui', 'public', 'licenses', 'Inter-LICENSE.txt'), 'Inter font').trimEnd(),
    ].join('\n'),
  }
}

// npm ci does not download Electron: the electron package fetches its binary,
// with the licences of Electron and Chromium, when first asked for its path.
function electronDist() {
  const exe = require('electron')
  const dist = path.join(path.dirname(require.resolve('electron')), 'dist')
  if (!exe.startsWith(dist + path.sep)) throw new Error(`Electron: ${exe} is not in ${dist}`)
  return dist
}

function electronSection(platform = process.platform, dist = electronDist()) {
  const license = readFile(path.join(dist, 'LICENSE'), 'Electron')
  const chromium = platform === 'darwin'
    ? 'the licences of Chromium and its components are in electron/LICENSES.chromium.html next to this file.'
    : 'the licences of Chromium and its components are in LICENSES.chromium.html next to the Sonorus program.'
  return { title: 'Electron and Chromium', body: [`Sonorus runs on Electron, https://www.electronjs.org; ${chromium}`, '', license.trimEnd()].join('\n') }
}

function vcRuntimeSection(dlls) {
  return {
    title: 'Microsoft Visual C++ runtime',
    body: [
      'The Windows installer carries these files of the Microsoft Visual C++ Redistributable, which the',
      'Microsoft Software License Terms for Visual Studio allow to be distributed with an application:',
      ...dlls.map(d => `  ${d}`),
    ].join('\n'),
  }
}

const RULE = '='.repeat(78)

function renderEntries(entries) {
  return entries.map(e => [
    '-'.repeat(78),
    `${e.name} ${e.version}`,
    `Licence: ${e.license}`,
    ...e.texts.flatMap(t => ['', `[${t.file}]`, '', t.text.trimEnd()]),
  ].join('\n')).join('\n\n')
}

function renderNotices(version, sections) {
  const title = s => s.entries ? `${s.title} (${s.entries.length})` : s.title
  return [
    `Third-party software in Sonorus ${version}`,
    RULE,
    '',
    'Sonorus itself is released under the MIT License, in LICENSE next to this file. It passes on the',
    'following software made by others, each under its own licence:',
    '',
    ...sections.map((s, i) => `${i + 1}. ${title(s)}`),
    ...sections.flatMap((s, i) => ['', '', RULE, `${i + 1}. ${title(s)}`, RULE, '', s.entries ? renderEntries(s.entries) : s.body]),
    '',
  ].join('\n')
}

function main() {
  const pkg    = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const ffmpeg = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'ffmpeg-static', 'package.json'), 'utf8'))
  const pyDist = path.join(BACKEND, 'python-dist')
  const python = pythonPackages(pyDist)
  const ui     = uiPackages(UI_DIST)
  const problems = [...licenseProblems('Python packages', python, PYTHON_EXCEPTIONS), ...licenseProblems('UI libraries', ui, UI_EXCEPTIONS)]
  if (problems.length) {
    console.error(`${problems.join('\n')}\nAdd the licence to PYTHON_EXCEPTIONS or UI_EXCEPTIONS in scripts/collect-licenses.js, with the reason.`)
    process.exit(1)
  }
  const electron = electronDist()
  const sections = [
    ffmpegSection(BACKEND, ffmpeg['ffmpeg-static']['binary-release-tag']),
    diarizationSection(BACKEND),
    pythonSection(pyDist),
    { title: 'Python packages', entries: applyExceptions(python, PYTHON_EXCEPTIONS) },
    { title: 'UI libraries', entries: applyExceptions(ui, UI_EXCEPTIONS) },
    interSection(),
    punktSection(pyDist),
    electronSection(process.platform, electron),
  ]
  if (process.platform === 'win32') sections.push(vcRuntimeSection(require('./bundle-backend.js').VC_RUNTIME_DLLS))

  fs.rmSync(OUT, { recursive: true, force: true })
  fs.mkdirSync(OUT, { recursive: true })
  fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(OUT, 'LICENSE'))
  fs.writeFileSync(path.join(OUT, 'THIRD_PARTY_NOTICES.txt'), renderNotices(pkg.version, sections))
  // electron-builder keeps Chromium's licences next to the program on Linux and
  // Windows; the macOS app bundle has no such place, so they go here.
  if (process.platform === 'darwin') {
    fs.mkdirSync(path.join(OUT, 'electron'))
    fs.copyFileSync(path.join(electron, 'LICENSES.chromium.html'), path.join(OUT, 'electron', 'LICENSES.chromium.html'))
  }
  console.log(`licenses-dist ready: ${python.length} Python packages, ${ui.length} UI libraries.`)
}

module.exports = {
  PYTHON_EXCEPTIONS, UI_EXCEPTIONS,
  applyExceptions, diarizationSection, electronDist, electronSection, ffmpegSection, licenseFromText, licenseName, licenseProblems, pythonPackages, renderNotices, uiPackages,
}

if (require.main === module) main()
