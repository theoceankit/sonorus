'use strict'

// Every installer carries the licence of Sonorus and THIRD_PARTY_NOTICES.txt in
// resources/licenses/: the licences of what the installer passes on from others
// (Python and its packages, the UI libraries in ui/dist, ffmpeg, the diarization
// model, the Inter font, NLTK's Punkt data, Electron, the Windows C++ runtime).
// scripts/collect-licenses.js writes them from the built backend and UI, and the
// build stops when a package it would ship has no licence it can name and quote.

const test   = require('node:test')
const assert = require('node:assert/strict')
const fs     = require('fs')
const os     = require('os')
const path   = require('path')

const ROOT    = path.resolve(__dirname, '..', '..')
const collect = require(path.join(ROOT, 'scripts', 'collect-licenses.js'))
const read    = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8')
const pkg     = JSON.parse(read('package.json'))

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sonorus-licenses-'))

test('a licence is named by its SPDX expression, a short License field or the classifiers', () => {
  assert.equal(collect.licenseName({ expression: 'MIT AND BSD-3-Clause', license: 'whatever', classifiers: [] }), 'MIT AND BSD-3-Clause')
  assert.equal(collect.licenseName({ license: 'BSD-3-Clause', classifiers: [] }), 'BSD-3-Clause')
  assert.equal(collect.licenseName({
    license: 'UNKNOWN',
    classifiers: ['License :: OSI Approved', 'License :: OSI Approved :: MIT License', 'License :: OSI Approved :: Apache Software License'],
  }), 'MIT License, Apache Software License')
  // A whole licence text in the License field: the classifiers name it, else its first line.
  assert.equal(collect.licenseName({ license: 'Copyright (c) 2020 X\n\nPermission is hereby granted…', classifiers: ['License :: OSI Approved :: MIT License'] }), 'MIT License')
  assert.equal(collect.licenseName({ license: 'BSD 3-Clause License\n\nCopyright (c) 2020 X\nRedistribution…', classifiers: [] }), 'BSD 3-Clause License')
  assert.equal(collect.licenseName({ license: '', classifiers: [] }), null)
  assert.equal(collect.licenseName({ license: 'UNKNOWN', classifiers: ['License :: OSI Approved'] }), null)
})

test('metadata that names no licence falls back to the first line of the licence text', () => {
  assert.equal(collect.licenseFromText([{ file: 'LICENSE', text: '\nMIT License\n\nCopyright (c) 2020 CNRS\n' }]), 'MIT License')
  assert.equal(collect.licenseFromText([{ file: 'LICENSE', text: 'BSD 3-Clause License\n\nCopyright 2024 Meta\n' }]), 'BSD 3-Clause License')
  assert.equal(collect.licenseFromText([{ file: 'AUTHORS', text: 'Jane Doe\n' }]), null)
})

test('every listed exception has its licence text in build/licenses', () => {
  for (const [name, x] of Object.entries({ ...collect.PYTHON_EXCEPTIONS, ...collect.UI_EXCEPTIONS })) {
    assert.ok(x.license && x.reason, `${name} needs a licence and a reason`)
    assert.ok(x.text.length > 500, `${name} needs the licence text`)
  }
})

test('a package without a licence name or text stops the build unless it is a listed exception', () => {
  const entries = [
    { name: 'good', version: '1', license: 'MIT', texts: [{ file: 'LICENSE', text: 'MIT text' }] },
    { name: 'nameless', version: '1', license: null, texts: [{ file: 'LICENSE', text: 'text' }] },
    { name: 'textless', version: '2', license: 'MIT', texts: [] },
    { name: 'excused', version: '3', license: null, texts: [] },
  ]
  const problems = collect.licenseProblems('Python packages', entries, { excused: { license: 'MIT', reason: 'r', text: 'MIT text' } })
  assert.deepEqual(problems, [
    'Python packages: nameless 1 has no licence name',
    'Python packages: textless 2 has no licence text',
  ])
})

test('an exception fills in the licence and its text', () => {
  const [entry] = collect.applyExceptions(
    [{ name: 'excused', version: '3', license: null, texts: [] }],
    { excused: { license: 'MIT', reason: 'the wheel ships no licence file', text: 'MIT text' } },
  )
  assert.equal(entry.license, 'MIT')
  assert.deepEqual(entry.texts, [{ file: 'the wheel ships no licence file', text: 'MIT text' }])
})

function fakeBackend({ ffmpegLicense = true } = {}) {
  const dir = tempDir()
  fs.mkdirSync(path.join(dir, 'bin'))
  fs.writeFileSync(path.join(dir, 'bin', 'ffmpeg'), 'binary')
  if (ffmpegLicense) fs.writeFileSync(path.join(dir, 'bin', 'ffmpeg.LICENSE'), 'GNU GENERAL PUBLIC LICENSE\n')
  fs.writeFileSync(path.join(dir, 'bin', 'ffmpeg.README'), '  build: ffmpeg-7.0.2-amd64-static.tar.xz\n  version: 7.0.2\n')
  return dir
}

test('ffmpeg comes with its GPL licence, its build and where its source is', () => {
  const section = collect.ffmpegSection(fakeBackend(), 'b6.1.1')
  assert.match(section.body, /GNU GENERAL PUBLIC LICENSE/)
  assert.match(section.body, /version: 7\.0\.2/)
  assert.match(section.body, /https:\/\/github\.com\/eugeneware\/ffmpeg-static\/releases\/tag\/b6\.1\.1/)
  assert.match(section.body, /https:\/\/ffmpeg\.org\/releases\/ffmpeg-7\.0\.2\.tar\.xz/)
})

test('ffmpeg without its licence in the bundle stops the build', () => {
  assert.throws(() => collect.ffmpegSection(fakeBackend({ ffmpegLicense: false }), 'b6.1.1'), /ffmpeg\.LICENSE/)
})

test('the UI libraries come from the list the UI build writes, and a UI without it stops the build', () => {
  const uiDist = tempDir()
  assert.throws(() => collect.uiPackages(uiDist), /third-party\.json/)
  fs.writeFileSync(path.join(uiDist, 'third-party.json'), JSON.stringify([{ name: 'react', version: '19.0.0', license: 'MIT', text: 'MIT text' }]))
  assert.deepEqual(collect.uiPackages(uiDist), [{ name: 'react', version: '19.0.0', license: 'MIT', texts: [{ file: 'LICENSE', text: 'MIT text' }] }])
})

test('the notices start with the licence of Sonorus and list every section', () => {
  const text = collect.renderNotices('0.3.4', [
    { title: 'ffmpeg', body: 'GPL' },
    { title: 'Python packages', entries: [{ name: 'numpy', version: '2', license: 'BSD-3-Clause', texts: [{ file: 'LICENSE.txt', text: 'BSD text' }] }] },
  ])
  assert.match(text, /^Third-party software in Sonorus 0\.3\.4\n/)
  assert.match(text, /MIT License/)
  assert.match(text, /1\. ffmpeg\n2\. Python packages \(1\)/)
  assert.match(text, /numpy 2\nLicence: BSD-3-Clause\n[\s\S]*BSD text/)
})

test('the Inter font is bundled with its licence', () => {
  const text = read('ui', 'public', 'licenses', 'Inter-LICENSE.txt')
  assert.match(text, /^Copyright \(c\) 2016 The Inter Project Authors/)
  assert.match(text, /SIL OPEN FONT LICENSE Version 1\.1/)
})

test('the installers take licenses-dist as resources/licenses', () => {
  assert.ok(pkg.build.extraResources.some(r => r.from === 'licenses-dist/' && r.to === 'licenses/'))
  assert.match(read('.gitignore'), /^licenses-dist\/$/m)
})

test('every installer build collects the licences after the backend and the UI, before electron-builder', () => {
  for (const name of ['build:mac', 'build:win', 'build:linux', 'build:all']) {
    const steps = pkg.scripts[name].split(' && ')
    const at = step => steps.findIndex(s => s.includes(step))
    assert.ok(at('collect-licenses') > at('bundle-backend') && at('collect-licenses') > at('build:ui'), `${name} collects after bundling`)
    assert.ok(at('collect-licenses') < at('electron-builder'), `${name} collects before electron-builder`)
  }
  const workflow = read('.github', 'workflows', 'build.yml')
  for (const job of workflow.split(/\n  (?=build-)/).slice(1)) {
    const at = step => job.indexOf(step)
    assert.ok(at('node scripts/collect-licenses.js') > at('npm run build:ui'), 'the CI job collects after the UI build')
    assert.ok(at('node scripts/collect-licenses.js') < at('npx electron-builder'), 'the CI job collects before electron-builder')
  }
})

const BACKEND = path.join(ROOT, 'backend-dist')
const UI_DIST = path.join(ROOT, 'ui', 'dist')
const built   = fs.existsSync(path.join(BACKEND, 'python-dist')) && fs.existsSync(path.join(UI_DIST, 'third-party.json'))

test('the bundle of this checkout has a licence for every package it ships', { skip: !built }, () => {
  const python = collect.applyExceptions(collect.pythonPackages(path.join(BACKEND, 'python-dist')), collect.PYTHON_EXCEPTIONS)
  const ui     = collect.applyExceptions(collect.uiPackages(UI_DIST), collect.UI_EXCEPTIONS)
  assert.ok(python.some(p => p.name === 'torch'), 'torch is among the Python packages')
  assert.ok(ui.some(p => p.name === 'react'), 'react is among the UI libraries')
  assert.deepEqual([...collect.licenseProblems('Python packages', python, {}), ...collect.licenseProblems('UI libraries', ui, {})], [])
})

// npm ci leaves node_modules/electron/dist empty: the electron package fetches its
// binary when it is first asked for its path. The licences of Electron and
// Chromium come with that binary, so the script asks for it before reading them.
// The test job of CI installs no npm packages of the root: there is no electron there.
const hasElectron = (() => { try { require.resolve('electron'); return true } catch { return false } })()

test('Electron licences are read from the binary the electron package fetches', { skip: !hasElectron && 'electron is not installed' }, () => {
  const exe = require('electron')
  const dist = collect.electronDist()
  assert.ok(exe.startsWith(dist + path.sep), `${exe} is inside ${dist}`)
  assert.ok(fs.existsSync(path.join(dist, 'LICENSE')))
  assert.ok(fs.existsSync(path.join(dist, 'LICENSES.chromium.html')))
})

test('the Electron section quotes the LICENSE of the folder it is given', () => {
  const fake = tempDir()
  fs.writeFileSync(path.join(fake, 'LICENSE'), 'Copyright (c) Electron contributors\n')
  const section = collect.electronSection('linux', fake)
  assert.equal(section.title, 'Electron and Chromium')
  assert.match(section.body, /Copyright \(c\) Electron contributors$/)
})
