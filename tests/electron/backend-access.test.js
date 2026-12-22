'use strict'

// The token that lets this app, and no one else on the computer, use the backend it
// started (electron/backend-access.js, app/api/access.py).

const test   = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const fs     = require('fs')
const path   = require('path')

const ROOT = path.resolve(__dirname, '..', '..')
const { BACKEND_URL, TOKEN_HEADER, createBackendAccess } = require(path.join(ROOT, 'electron', 'backend-access.js'))
const read = (...file) => fs.readFileSync(path.join(ROOT, ...file), 'utf8')

const proof = (token, challenge) => crypto.createHmac('sha256', token).update(`sonorus-health:${challenge}`).digest('hex')

// A session that keeps the one listener, as Electron's does.
function fakeSession() {
  const s = { filter: null, listener: null }
  s.webRequest = { onBeforeSendHeaders: (filter, listener) => { s.filter = filter; s.listener = listener } }
  s.send = details => { let answer; s.listener(details, a => { answer = a }); return answer }
  return s
}

test('every backend gets a new token of 32 random bytes', () => {
  const access = createBackendAccess()
  const first = access.renew().SONORUS_API_TOKEN
  const second = access.renew().SONORUS_API_TOKEN
  assert.equal(Buffer.from(first, 'base64url').length, 32)
  assert.notEqual(first, second)
  assert.deepEqual(access.headers(), { [TOKEN_HEADER]: second })
})

test('a backend started by hand gets no token', () => {
  const access = createBackendAccess()
  assert.deepEqual(access.headers(), {})
  access.renew()
  access.clear()
  assert.deepEqual(access.headers(), {})
})

test('only a backend that knows the token proves it', () => {
  const access = createBackendAccess()
  const token = access.renew().SONORUS_API_TOKEN
  const challenge = access.challenge()
  assert.equal(access.proves({ status: 'ok', proof: proof(token, challenge) }, challenge), true)
  assert.equal(access.proves({ status: 'ok', proof: proof('another', challenge) }, challenge), false)
  assert.equal(access.proves({ status: 'ok', proof: proof(token, 'an older one') }, challenge), false)
  for (const health of [null, {}, { status: 'ok' }, { proof: 7 }, { proof: '' }, { proof: 'zz' }]) {
    assert.equal(access.proves(health, challenge), false)
  }
})

test('without a token nothing is proved', () => {
  const access = createBackendAccess()
  assert.equal(access.proves({ proof: proof('', 'c') }, 'c'), false)
})

test('the requests of the window carry the token, WebSockets too', () => {
  const access = createBackendAccess()
  const session = fakeSession()
  access.addToWindowRequests(session, id => id === 1)
  assert.deepEqual(session.filter.urls, ['http://127.0.0.1:8000/*', 'ws://127.0.0.1:8000/*'])

  // The listener is set before the backend starts, and follows its token.
  assert.deepEqual(session.send({ webContentsId: 1, requestHeaders: { Range: 'bytes=0-' } }), {})
  const token = access.renew().SONORUS_API_TOKEN
  assert.deepEqual(session.send({ webContentsId: 1, requestHeaders: { Range: 'bytes=0-' } }),
    { requestHeaders: { Range: 'bytes=0-', [TOKEN_HEADER]: token } })
})

test('a request that is not the window’s gets no token, such as the fetch of a calendar', () => {
  const access = createBackendAccess()
  const session = fakeSession()
  access.addToWindowRequests(session, id => id === 1)
  access.renew()
  assert.deepEqual(session.send({ requestHeaders: {} }), {})
  assert.deepEqual(session.send({ webContentsId: 2, requestHeaders: {} }), {})
})

test('the app and its page name the backend by its address, never localhost', () => {
  assert.equal(BACKEND_URL, 'http://127.0.0.1:8000')
  // Chromium asks ::1 first for localhost, where another user may listen.
  for (const file of [['ui', 'index.html'], ['ui', 'src', 'api', 'backend-client.ts'],
    ...fs.readdirSync(path.join(ROOT, 'electron')).filter(f => f.endsWith('.js')).map(f => ['electron', f])]) {
    assert.doesNotMatch(read(...file), /localhost:8000/, file.join('/'))
  }
})

test('main sets the listener before the window exists', () => {
  const main = read('electron', 'main.js')
  const ready = main.slice(main.indexOf('app.whenReady().then('))
  assert.ok(ready.indexOf('addToWindowRequests(') > 0)
  assert.ok(ready.indexOf('addToWindowRequests(') < ready.indexOf('startup.run('))
})
