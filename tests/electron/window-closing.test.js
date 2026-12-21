// Main asks the page to save what waits before the window goes, and waits for it.
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('events')
const path = require('path')

const ROOT = path.resolve(__dirname, '..', '..')
const { askWindowToFinish } = require(path.join(ROOT, 'electron', 'window-closing.js'))

function fakeWindow({ answer = true, destroyed = false } = {}) {
  const ipc = new EventEmitter()
  const sent = []
  const ids = []
  const webContents = {
    send: (channel, id) => {
      sent.push(channel)
      ids.push(id)
      if (answer) setTimeout(() => ipc.emit('window-closing-done', { sender: webContents }, id), 5)
    },
  }
  return { ipc, sent, ids, win: { webContents, isDestroyed: () => destroyed } }
}

// The page, as electron/ipc-sender.js tells it; here, its own webContents.
const fromPage = win => event => event.sender === win.webContents
const noLog = () => {}

test('waits for the page to answer', async () => {
  const { ipc, sent, win } = fakeWindow()
  const started = Date.now()
  await askWindowToFinish(win, { ipc, fromPage: fromPage(win), log: noLog, timeoutMs: 5000 })
  assert.deepEqual(sent, ['window-closing'])
  assert.ok(Date.now() - started < 1000)
  assert.equal(ipc.listenerCount('window-closing-done'), 0)
})

test('a page that never answers is waited for only a while', async () => {
  const { ipc, win } = fakeWindow({ answer: false })
  const started = Date.now()
  await askWindowToFinish(win, { ipc, fromPage: fromPage(win), log: noLog, timeoutMs: 50 })
  assert.ok(Date.now() - started >= 45)
  assert.equal(ipc.listenerCount('window-closing-done'), 0)
})

test('an answer from another page or to another ask does not count', async () => {
  const { ipc, ids, win } = fakeWindow({ answer: false })
  const lines = []
  const page = event => event.sender === win.webContents && event.page !== false
  const asked = askWindowToFinish(win, { ipc, fromPage: page, log: line => lines.push(line), timeoutMs: 80 })
  const started = Date.now()
  const [id] = ids
  ipc.emit('window-closing-done', { sender: {}, senderFrame: { url: 'https://example.com/x' } }, id)
  ipc.emit('window-closing-done', { sender: win.webContents }, id + 1)
  ipc.emit('window-closing-done', { sender: win.webContents, page: false, senderFrame: null }, id)
  await asked
  assert.ok(Date.now() - started >= 70)
  // The two strangers leave a line each, as every refused IPC does (ipc-sender.js);
  // the page's answer to an earlier ask is no refusal.
  assert.deepEqual(lines, [
    "IPC window-closing-done refused: not the app's page (https://example.com/x)",
    "IPC window-closing-done refused: not the app's page (no frame)",
  ])
})

test('the log line of a refused answer keeps only the start of a long address', async () => {
  const { ipc, ids, win } = fakeWindow({ answer: false })
  const lines = []
  const asked = askWindowToFinish(win, { ipc, fromPage: fromPage(win), log: line => lines.push(line), timeoutMs: 20 })
  ipc.emit('window-closing-done', { sender: {}, senderFrame: { url: `data:text/html,${'x'.repeat(100000)}` } }, ids[0])
  await asked
  assert.equal(lines.length, 1)
  assert.ok(lines[0].length < 300, `${lines[0].length} characters`)
  assert.match(lines[0], /^IPC window-closing-done refused: .*data:text\/html,x+…\)$/)
})

test('an answer once main no longer waits is not heard, and not logged', async () => {
  const { ipc, ids, win } = fakeWindow()
  const lines = []
  await askWindowToFinish(win, { ipc, fromPage: fromPage(win), log: line => lines.push(line), timeoutMs: 5000 })
  ipc.emit('window-closing-done', { sender: {}, senderFrame: { url: 'https://example.com/' } }, ids[0])
  assert.equal(ipc.listenerCount('window-closing-done'), 0)
  assert.deepEqual(lines, [])
})

test('a window already gone is not asked', async () => {
  const { ipc, sent, win } = fakeWindow({ destroyed: true })
  await askWindowToFinish(win, { ipc, fromPage: fromPage(win), log: noLog })
  await askWindowToFinish(null, { ipc, fromPage: () => true, log: noLog })
  assert.deepEqual(sent, [])
})
