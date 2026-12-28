'use strict'

// npm run test:e2e: the end-to-end tests. On Linux the app's windows open on a virtual
// display (mutter --headless) with a session bus of its own, so a run neither shows
// anything on the desktop nor takes the keyboard from it. SONORUS_E2E_WINDOW=1 shows the
// windows; macOS and Windows always do.
//
//   npm run test:e2e                                    every file
//   npm run test:e2e -- tests/e2e/folders.test.js       one

const { spawn } = require('child_process')
const fs   = require('fs')
const os   = require('os')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const DISPLAY = 'sonorus-e2e'
const SIZE = '1600x1000'
const START_TIMEOUT_MS = 15000

function needsDisplay(platform, env) {
  return platform === 'linux' && env.SONORUS_E2E_WINDOW !== '1'
}

// What the virtual display needs and this system lacks: a message, or null.
function missingPrograms(has) {
  const missing = ['mutter', 'dbus-daemon'].filter(name => !has(name))
  if (!missing.length) return null
  return `The end-to-end tests run on a virtual display, which needs ${missing.join(' and ')}.\n`
    + 'Install: sudo pacman -S mutter dbus, sudo apt install mutter dbus-daemon, or sudo dnf install mutter dbus-daemon.\n'
    + 'Or run them in windows on your desktop: SONORUS_E2E_WINDOW=1 npm run test:e2e'
}

// The app sees only the virtual display: no X11, and not the desktop's Wayland or bus.
function displayEnv(env, runtimeDir, busAddress) {
  const own = { ...env, XDG_RUNTIME_DIR: runtimeDir, WAYLAND_DISPLAY: DISPLAY, XDG_SESSION_TYPE: 'wayland', DBUS_SESSION_BUS_ADDRESS: busAddress }
  delete own.DISPLAY
  return own
}

function testArgs(files) {
  return ['--test', '--test-concurrency=1', ...(files.length ? files : ['tests/e2e/*.test.js'])]
}

const isInstalled = name => (process.env.PATH ?? '').split(path.delimiter)
  .some(dir => dir && fs.existsSync(path.join(dir, name)))

function busAddress(bus) {
  return new Promise((resolve, reject) => {
    let out = ''
    bus.stdout.on('data', data => {
      out += data
      if (out.includes('\n')) resolve(out.trim())
    })
    bus.once('error', reject)
    bus.once('exit', code => reject(new Error(`dbus-daemon ended with ${code}`)))
  })
}

// A session bus that starts no services. The usual one would start the desktop's portals
// on demand, and the one for documents mounts a file system in the runtime directory,
// which is deleted after the run.
function busConfig(runtimeDir) {
  return `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig>
  <type>session</type>
  <listen>unix:path=${runtimeDir}/bus</listen>
  <policy context="default">
    <allow send_destination="*" eavesdrop="true"/>
    <allow eavesdrop="true"/>
    <allow own="*"/>
  </policy>
</busconfig>
`
}

async function startDisplay(display) {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonorus-e2e-display-'))
  display.runtimeDir = runtimeDir
  const logPath = path.join(runtimeDir, 'mutter.log')
  const busConfigPath = path.join(runtimeDir, 'bus.conf')
  fs.writeFileSync(busConfigPath, busConfig(runtimeDir))
  const bus = spawn('dbus-daemon', ['--config-file', busConfigPath, '--nofork', '--nopidfile', '--print-address'], {
    env: { ...process.env, XDG_RUNTIME_DIR: runtimeDir }, stdio: ['ignore', 'pipe', 'ignore'],
  })
  display.children.push(bus)
  const env = displayEnv(process.env, runtimeDir, await busAddress(bus))
  const log = fs.openSync(logPath, 'w')
  const mutterEnv = { ...env }
  delete mutterEnv.WAYLAND_DISPLAY
  const mutter = spawn('mutter', ['--headless', '--wayland', '--no-x11', '--virtual-monitor', SIZE, '--wayland-display', DISPLAY], {
    env: mutterEnv, stdio: ['ignore', log, log],
  })
  display.children.push(mutter)
  let failure = null
  mutter.once('error', error => { failure = error.message })
  mutter.once('exit', code => { failure ??= `mutter ended with ${code}` })
  const deadline = Date.now() + START_TIMEOUT_MS
  while (!fs.existsSync(path.join(runtimeDir, DISPLAY))) {
    if (failure || Date.now() > deadline) {
      throw new Error(`The virtual display did not start: ${failure ?? 'no answer'}\n${fs.readFileSync(logPath, 'utf8')}`)
    }
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  return env
}

function ended(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  return new Promise(resolve => child.once('exit', resolve))
}

async function main() {
  const display = { runtimeDir: null, children: [] }
  let tests = null
  let code = 1
  // Ctrl+C reaches the tests by itself, as they share the terminal; a plain kill does not.
  // Either way they close the app first, and the display goes after them.
  process.on('SIGINT', () => {})
  process.on('SIGTERM', () => tests?.kill('SIGTERM'))
  try {
    let env = process.env
    if (needsDisplay(process.platform, process.env)) {
      const missing = missingPrograms(isInstalled)
      if (missing) throw new Error(missing)
      env = await startDisplay(display)
    }
    tests = spawn(process.execPath, testArgs(process.argv.slice(2)), { cwd: ROOT, env, stdio: 'inherit' })
    await ended(tests)
    code = tests.exitCode ?? 1
  } catch (error) {
    console.error(error.message)
  } finally {
    for (const child of display.children.reverse()) {
      child.kill('SIGTERM')
      await ended(child)
    }
    if (display.runtimeDir) fs.rmSync(display.runtimeDir, { recursive: true, force: true })
  }
  process.exit(code)
}

module.exports = { needsDisplay, missingPrograms, displayEnv, busConfig, testArgs }

if (require.main === module) main()
