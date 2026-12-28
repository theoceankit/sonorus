'use strict'

// Every IPC handler of main answers only the window's own page: the main frame of
// the main window, showing the built UI or the dev server (electron/ipc-sender.js).

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const ROOT = path.resolve(__dirname, '..', '..')
const ELECTRON_DIR = path.join(ROOT, 'electron')
const { fromPage, guardIpc, isUiAddress } = require(path.join(ELECTRON_DIR, 'ipc-sender.js'))
const { DEV, loadMain } = require('./load-main')

const BUILT = { file: path.join(ROOT, 'ui', 'dist', 'index.html') }
const BUILT_URL = pathToFileURL(BUILT.file).href

function page(url = BUILT_URL) {
  const mainFrame = { url, parent: null }
  const webContents = { mainFrame }
  const win = { webContents, isDestroyed: () => false }
  return { win, own: { sender: webContents, senderFrame: mainFrame } }
}

test('the built UI is the page, with a hash or a query too', () => {
  assert.equal(isUiAddress(BUILT_URL, BUILT), true)
  assert.equal(isUiAddress(`${BUILT_URL}#/editor`, BUILT), true)
  assert.equal(isUiAddress(`${BUILT_URL}?x=1`, BUILT), true)
})

test('another file, another scheme or no address is not the built UI', () => {
  assert.equal(isUiAddress(pathToFileURL(path.join(ROOT, 'ui', 'dist', 'other.html')).href, BUILT), false)
  assert.equal(isUiAddress(pathToFileURL(path.join(os.tmpdir(), 'index.html')).href, BUILT), false)
  assert.equal(isUiAddress('http://localhost:5173/', BUILT), false)
  assert.equal(isUiAddress('about:blank', BUILT), false)
  assert.equal(isUiAddress('data:text/html,<p>x</p>', BUILT), false)
  assert.equal(isUiAddress('', BUILT), false)
  assert.equal(isUiAddress(undefined, BUILT), false)
})

test('on Windows the built UI is the page whatever the case of its drive letter', () => {
  // Chromium shows the drive letter in capitals; __dirname may have it small.
  const toFileUrl = file => pathToFileURL(file, { windows: true })
  const entry = { file: 'c:\\Program Files\\Sonorus\\resources\\app.asar\\ui\\dist\\index.html' }
  const shown = 'file:///C:/Program%20Files/Sonorus/resources/app.asar/ui/dist/index.html'
  assert.equal(isUiAddress(shown, entry, toFileUrl), true)
  assert.equal(isUiAddress(`${shown}#/editor`, { file: entry.file.replace('c:', 'C:') }, toFileUrl), true)
  assert.equal(isUiAddress(shown.replace('file:///C:', 'file:///D:'), entry, toFileUrl), false, 'another drive')
  assert.equal(isUiAddress(shown.replace('Sonorus', 'Other'), entry, toFileUrl), false, 'another folder')
})

test('in development the page is anything of the dev server origin, and nothing else', () => {
  assert.equal(isUiAddress('http://localhost:5173/', DEV), true)
  assert.equal(isUiAddress('http://localhost:5173/src/main.tsx?t=1', DEV), true)
  assert.equal(isUiAddress('http://localhost:5174/', DEV), false)
  assert.equal(isUiAddress('http://127.0.0.1:5173/', DEV), false)
  assert.equal(isUiAddress('https://localhost:5173/', DEV), false)
  assert.equal(isUiAddress(BUILT_URL, DEV), false)
})

test('the main frame of the window showing the UI is the page', () => {
  const { win, own } = page()
  assert.equal(fromPage(own, win, BUILT), true)
  const dev = page('http://localhost:5173/')
  assert.equal(fromPage(dev.own, dev.win, DEV), true)
})

test('another window, a frame inside the page or another address is not', () => {
  const { win, own } = page()
  const other = page()
  assert.equal(fromPage(other.own, win, BUILT), false, 'another webContents')
  const child = { url: BUILT_URL, parent: win.webContents.mainFrame }
  assert.equal(fromPage({ sender: win.webContents, senderFrame: child }, win, BUILT), false, 'a subframe')
  assert.equal(fromPage({ sender: win.webContents, senderFrame: null }, win, BUILT), false, 'a frame gone')
  const away = page('https://example.com/')
  assert.equal(fromPage(away.own, away.win, BUILT), false, 'the window went elsewhere')
  assert.equal(fromPage(own, null, BUILT), false, 'no window')
  assert.equal(fromPage(own, { ...win, isDestroyed: () => true }, BUILT), false, 'a window destroyed')
})

function fakeIpc() {
  const handlers = new Map()
  const listeners = new Map()
  return {
    handlers,
    listeners,
    handle: (channel, fn) => handlers.set(channel, fn),
    on: (channel, fn) => listeners.set(channel, fn),
  }
}

test('a guarded handler answers the page and refuses anyone else with an error and a log line', async () => {
  const ipc = fakeIpc()
  const lines = []
  const calls = []
  const guarded = guardIpc(ipc, { fromPage: event => event.own === true, log: line => lines.push(line) })
  guarded.handle('save-export', (_event, a, b) => { calls.push([a, b]); return 'saved' })

  assert.equal(await ipc.handlers.get('save-export')({ own: true }, 1, 2), 'saved')
  assert.deepEqual(calls, [[1, 2]])

  const stranger = { own: false, senderFrame: { url: 'https://example.com/x' } }
  await assert.rejects(async () => ipc.handlers.get('save-export')(stranger, 3, 4), /save-export.*refused/)
  assert.deepEqual(calls, [[1, 2]], 'the handler is not called')
  assert.equal(lines.length, 1)
  assert.match(lines[0], /save-export/)
  assert.match(lines[0], /https:\/\/example\.com\/x/)
})

test('a guarded listener hears the page and ignores anyone else, with a log line', () => {
  const ipc = fakeIpc()
  const lines = []
  const heard = []
  const guarded = guardIpc(ipc, { fromPage: event => event.own === true, log: line => lines.push(line) })
  guarded.on('window-dimmed', (_event, dimmed) => heard.push(dimmed))

  ipc.listeners.get('window-dimmed')({ own: true }, true)
  ipc.listeners.get('window-dimmed')({ own: false, senderFrame: null }, false)
  assert.deepEqual(heard, [true])
  assert.equal(lines.length, 1)
  assert.match(lines[0], /window-dimmed/)
})

test('the log line keeps only the start of a long address', () => {
  const ipc = fakeIpc()
  const lines = []
  guardIpc(ipc, { fromPage: () => false, log: line => lines.push(line) }).on('window-dimmed', () => {})
  ipc.listeners.get('window-dimmed')({ senderFrame: { url: `data:text/html,${'x'.repeat(100000)}` } })
  assert.ok(lines[0].length < 300, `${lines[0].length} characters`)
  assert.match(lines[0], /data:text\/html,x+…\)$/)
})

const preload = fs.readFileSync(path.join(ELECTRON_DIR, 'preload.js'), 'utf8')
const invoked = [...preload.matchAll(/ipcRenderer\.invoke\('([^']+)'/g)].map(m => m[1])
const sent = [...preload.matchAll(/ipcRenderer\.send\('([^']+)'/g)].map(m => m[1])

test('main answers every channel the preload invokes, and only those', () => {
  const { handlers } = loadMain()
  assert.ok(invoked.length > 10)
  assert.deepEqual([...handlers.keys()].sort(), [...new Set(invoked)].sort())
})

test('every handler of main refuses a sender that is not the page', async () => {
  const { handlers } = loadMain()
  const stranger = { sender: {}, senderFrame: { url: 'https://example.com/', parent: null } }
  for (const [channel, handler] of handlers) {
    await assert.rejects(async () => handler(stranger, 'x'), /refused/, `${channel} answered a stranger`)
  }
})

// Timers main may start on a message, such as the dim of the window buttons.
const settle = () => new Promise(resolve => setTimeout(resolve, 100))

test('every message main listens to has no effect from a sender that is not the page', async () => {
  const { listeners, calls, logLines } = loadMain({ openWindow: true })
  const stranger = { sender: {}, senderFrame: { url: 'https://example.com/', parent: null } }
  // window-closing-done is listened to only while main waits for it (window-closing.js).
  const channels = sent.filter(c => c !== 'window-closing-done')
  assert.ok(channels.length >= 1)
  for (const channel of channels) {
    assert.ok(listeners.has(channel), `${channel} is not listened to`)
    const before = calls.length
    const logged = logLines().length
    listeners.get(channel)(stranger, true, Date.now())
    await settle()
    assert.deepEqual(calls.slice(before), [], `${channel} acted on a stranger`)
    const lines = logLines().slice(logged)
    assert.equal(lines.length, 1, `${channel}: ${lines.join(' | ')}`)
    assert.match(lines[0], new RegExp(`IPC ${channel} refused: not the app's page \\(https://example\\.com/\\)`))
  }
})

test('the test of listeners sees an effect: the page dims the window buttons', async () => {
  // Without this, "no effect" above could only mean that nothing was watched.
  const { listeners, calls, logLines, own } = loadMain({ openWindow: true })
  const before = calls.length
  const logged = logLines().length
  listeners.get('window-dimmed')(own, true, Date.now())
  await settle()
  assert.ok(calls.slice(before).includes('win.setTitleBarOverlay'), calls.slice(before).join(', '))
  assert.deepEqual(logLines().slice(logged), [])
})

test('main registers nothing on ipcMain except through the guard', () => {
  const main = fs.readFileSync(path.join(ELECTRON_DIR, 'main.js'), 'utf8')
  assert.doesNotMatch(main, /ipcMain\.(handle|handleOnce|on|once|addListener)\(/)
  for (const file of fs.readdirSync(ELECTRON_DIR).filter(f => f.endsWith('.js') && f !== 'ipc-sender.js')) {
    const source = fs.readFileSync(path.join(ELECTRON_DIR, file), 'utf8')
    assert.doesNotMatch(source, /ipcMain\.(handle|handleOnce|on|once|addListener)\(/, file)
  }
})

test('the answer to window-closing counts only from the page', () => {
  const main = fs.readFileSync(path.join(ELECTRON_DIR, 'main.js'), 'utf8')
  const asks = main.match(/askWindowToFinish\([^\n]*/g).filter(line => !line.includes("require('./window-closing')"))
  assert.ok(asks.length >= 1)
  for (const ask of asks) {
    assert.match(ask, /fromPage/, ask)
    // A refused answer is logged like every other refused IPC.
    assert.match(ask, /\blog\b/, ask)
  }
  // The close of the window and the quit both ask through it.
  assert.ok((main.match(/finishWindow\(/g) ?? []).length >= 2)
})
