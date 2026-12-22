// Dev mode and the packaged app never see each other's data: dev keeps its
// own data dir, and a backend already answering on :8000 is used only in dev mode,
// one started by hand (electron/backend-identity.js).
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('path')

const ROOT = path.resolve(__dirname, '..', '..')
const { devUserDataPath, reuseDecision, servesDataDir, settlePort } = require(path.join(ROOT, 'electron', 'backend-identity.js'))

const APP_DATA = path.join(path.sep, 'home', 'u', '.config')
const MINE = path.join(APP_DATA, 'sonorus')
const OTHER = path.join(APP_DATA, 'sonorus-dev')

// ── data dir ──────────────────────────────────────────────────────────────────

test('dev mode keeps its data in sonorus-dev', () => {
  assert.equal(devUserDataPath({ isPackaged: false, hasUserDataSwitch: false, appData: APP_DATA }),
    path.join(APP_DATA, 'sonorus-dev'))
})

test('the packaged app keeps the default data dir', () => {
  assert.equal(devUserDataPath({ isPackaged: true, hasUserDataSwitch: false, appData: APP_DATA }), null)
})

test('--user-data-dir wins in dev mode', () => {
  assert.equal(devUserDataPath({ isPackaged: false, hasUserDataSwitch: true, appData: APP_DATA }), null)
})

// ── same data dir ─────────────────────────────────────────────────────────────

test('a data dir matches itself, also with a trailing separator', () => {
  assert.equal(servesDataDir({ status: 'ok', data_dir: MINE + path.sep }, MINE, 'linux'), true)
  assert.equal(servesDataDir({ status: 'ok', data_dir: OTHER }, MINE, 'linux'), false)
})

test('case is ignored on macOS and Windows only', () => {
  const upper = { status: 'ok', data_dir: MINE.toUpperCase() }
  assert.equal(servesDataDir(upper, MINE, 'darwin'), true)
  assert.equal(servesDataDir(upper, MINE, 'win32'), true)
  assert.equal(servesDataDir(upper, MINE, 'linux'), false)
})

test('a backend that does not report its data dir is not ours', () => {
  assert.equal(servesDataDir({ status: 'ok' }, MINE, 'linux'), false)
  assert.equal(servesDataDir(null, MINE, 'linux'), false)
})

// ── reuse a running backend? ──────────────────────────────────────────────────

const packaged = { packaged: true, dataDir: MINE, platform: 'linux' }
const dev = { packaged: false, dataDir: OTHER, platform: 'linux' }

test('nothing on the port → start our own backend', () => {
  assert.equal(reuseDecision(null, packaged).action, 'spawn')
  assert.equal(reuseDecision(null, dev).action, 'spawn')
})

test('packaged app never uses a backend it did not start', () => {
  for (const health of [
    { status: 'ok', packaged: true, protected: true },
    { status: 'ok', packaged: false, protected: true },
    { status: 'ok', packaged: false, protected: false, data_dir: MINE },
    { status: 'ok', packaged: true, data_dir: MINE }, // 0.3.5 and earlier
  ]) {
    const d = reuseDecision(health, packaged)
    assert.equal(d.action, 'wait')
    assert.match(d.message, /port 8000/i)
    assert.match(d.message, /another user/i)
  }
})

test('no message shows where the other one keeps its data', () => {
  for (const who of [packaged, dev]) {
    for (const isPackaged of [true, false]) {
      const d = reuseDecision({ status: 'ok', data_dir: '/home/other/.config/sonorus', packaged: isPackaged }, who)
      assert.doesNotMatch(d.message ?? '', /home/)
    }
  }
})

test('another program on the port is refused at once', () => {
  for (const who of [packaged, dev]) {
    const d = reuseDecision({}, who)
    assert.equal(d.action, 'refuse')
    assert.match(d.message, /port 8000/i)
  }
})

test('dev mode uses a backend started by hand (uvicorn)', () => {
  assert.equal(reuseDecision({ status: 'ok', data_dir: '/home/u/sonurus', packaged: false, protected: false }, dev).action, 'reuse')
  assert.equal(reuseDecision({ status: 'ok' }, dev).action, 'reuse')
})

test('dev mode does not use a backend with a token: it is another window’s', () => {
  assert.equal(reuseDecision({ status: 'ok', packaged: false, protected: true }, dev).action, 'wait')
  assert.equal(reuseDecision({ status: 'ok', packaged: true, protected: true }, dev).action, 'wait')
})

// ── after a crash ─────────────────────────────────────────────────────────────

function port(answers) {
  let time = 0
  const checkHealth = async () => (answers.length > 1 ? answers.shift() : answers[0])
  return { checkHealth, options: { now: () => time, sleep: async ms => { time += ms } }, waited: () => time }
}
const mine = { status: 'ok', packaged: true, protected: true }

test('the backend of the last run is waited for, then our own starts', async () => {
  const p = port([mine, mine, null])
  assert.equal((await settlePort(p.checkHealth, packaged, p.options)).action, 'spawn')
})

test('a free port is not waited for', async () => {
  const p = port([null])
  assert.equal((await settlePort(p.checkHealth, packaged, p.options)).action, 'spawn')
  assert.equal(p.waited(), 0)
})

test('a backend that stays is refused after 15 s', async () => {
  const p = port([mine])
  const d = await settlePort(p.checkHealth, packaged, p.options)
  assert.equal(d.action, 'refuse')
  assert.match(d.message, /another user/i)
  assert.ok(p.waited() >= 15000 && p.waited() < 16000)
})
