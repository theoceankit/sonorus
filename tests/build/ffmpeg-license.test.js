'use strict'

// Every installer carries an ffmpeg binary from ffmpeg-static, a GPL build. The
// GPL lets us pass it on only with its licence, so the build copies the licence
// and the README of the build next to the binary and refuses a binary without them.
// ffmpeg-static names them after the binary (ffmpeg.exe.LICENSE on Windows), and
// only warns when it cannot download them; in bin/ they are ffmpeg.LICENSE and
// ffmpeg.README on every platform.

const test   = require('node:test')
const assert = require('node:assert/strict')
const fs     = require('fs')
const os     = require('os')
const path   = require('path')

const ROOT   = path.resolve(__dirname, '..', '..')
const bundle = require(path.join(ROOT, 'scripts', 'bundle-backend.js'))

function fakeFfmpegStatic({ license = true, readme = true, name = 'ffmpeg' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonorus-ffmpeg-'))
  const bin = path.join(dir, name)
  fs.writeFileSync(bin, 'binary')
  if (license) fs.writeFileSync(`${bin}.LICENSE`, 'GNU GENERAL PUBLIC LICENSE\n')
  if (readme) fs.writeFileSync(`${bin}.README`, 'version: 7.0.2\n')
  return bin
}

test('the binary goes into bin/ with its licence and README', () => {
  const bin  = fakeFfmpegStatic()
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'sonorus-bin-'))
  const out  = bundle.copyFfmpeg(bin, dest, 'linux')
  assert.equal(out, path.join(dest, 'ffmpeg'))
  assert.equal(fs.readFileSync(out, 'utf8'), 'binary')
  assert.match(fs.readFileSync(path.join(dest, 'ffmpeg.LICENSE'), 'utf8'), /GNU GENERAL PUBLIC LICENSE/)
  assert.match(fs.readFileSync(path.join(dest, 'ffmpeg.README'), 'utf8'), /version: 7\.0\.2/)
})

test('on Windows the binary is ffmpeg.exe, its licence still ffmpeg.LICENSE', () => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'sonorus-bin-'))
  assert.equal(bundle.copyFfmpeg(fakeFfmpegStatic({ name: 'ffmpeg.exe' }), dest, 'win32'), path.join(dest, 'ffmpeg.exe'))
  assert.deepEqual(fs.readdirSync(dest).sort(), ['ffmpeg.LICENSE', 'ffmpeg.README', 'ffmpeg.exe'])
})

test('a binary without its licence or README is refused', () => {
  for (const missing of [{ license: false }, { readme: false }]) {
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'sonorus-bin-'))
    assert.throws(() => bundle.copyFfmpeg(fakeFfmpegStatic(missing), dest, 'linux'), /ffmpeg\.(LICENSE|README) is missing/)
    assert.deepEqual(fs.readdirSync(dest), [])
  }
})

const installed = (() => { try { return require('ffmpeg-static') } catch { return null } })()

test('the ffmpeg-static of this checkout has both files', { skip: !installed || !fs.existsSync(installed) }, () => {
  assert.ok(fs.existsSync(`${installed}.LICENSE`))
  assert.ok(fs.existsSync(`${installed}.README`))
})
