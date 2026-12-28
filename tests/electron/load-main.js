'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')

const ELECTRON_DIR = path.resolve(__dirname, '..', '..', 'electron')
const DEV = { url: 'http://localhost:5173' }

// main.js loaded against a stand-in electron: what it registers on ipcMain, and how
// each handler answers a sender that is not the page. The stand-in writes down every
// call main makes on it, so a test can tell whether a message had any effect. With
// openWindow, main also opens its window (createWindow, as startup.js would), on
// the dev server's address and on Linux, where the strip of the window buttons is
// dimmed; nothing else of the start runs (no tray, no backend).
// settings: what settings.json holds. on: the app's listeners of nativeTheme and app, by event.
function loadMain({ openWindow = false, settings = null, platform: system = 'linux' } = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'sonorus-ipc-'))
  const saveSettings = saved => fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify(saved))
  if (settings) saveSettings(settings)
  const handlers = new Map()
  const listeners = new Map()
  const calls = []
  const ipcMain = {
    handle: (channel, fn) => handlers.set(channel, fn),
    on: (channel, fn) => listeners.set(channel, fn),
    once: (channel, fn) => listeners.set(channel, fn),
    removeListener: () => {},
  }
  // Anything main touches that this test does not stand in for: each call is noted.
  const stub = name => new Proxy(function () {}, {
    get: (_t, key) => (key === 'then' ? undefined : stub(`${name}.${String(key)}`)),
    apply: () => { calls.push(name); return stub(`${name}()`) },
    construct: () => { calls.push(`new ${name}`); return stub(`${name}#`) },
  })
  // An object of the stand-in: what it has is read freely, anything else is a stub.
  const standIn = (name, own) => new Proxy(own, {
    get: (t, key) => (key in t ? t[key] : stub(`${name}.${String(key)}`)),
  })
  const windows = []
  const windowOptions = []
  const heard = { app: new Map(), nativeTheme: new Map() }
  class BrowserWindow {
    constructor(options) {
      windowOptions.push(options)
      const mainFrame = { url: DEV.url + '/', parent: null }
      const webContents = standIn('webContents', { mainFrame })
      const win = standIn('win', { webContents, isDestroyed: () => false })
      windows.push(win)
      return win
    }
  }
  const app = standIn('app', {
    isPackaged: false,
    getPath: () => userData,
    getVersion: () => '0.0.0',
    whenReady: () => new Promise(() => {}),
    requestSingleInstanceLock: () => true,
    commandLine: { hasSwitch: () => true },
    on: (event, fn) => heard.app.set(event, fn),
  })
  const nativeTheme = standIn('nativeTheme', { shouldUseDarkColors: false, on: (event, fn) => heard.nativeTheme.set(event, fn) })
  const electron = standIn('electron', { app, ipcMain, nativeTheme, BrowserWindow })

  let openAnother = null
  const load = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return electron
    const loaded = load.call(this, request, parent, isMain)
    if (request === './startup') {
      return { ...loaded, createStartup: options => { openAnother = options.createWindow; return loaded.createStartup(options) } }
    }
    return loaded
  }
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')
  const devUrl = process.env.SONORUS_UI_DEV_URL
  const mainPath = path.join(ELECTRON_DIR, 'main.js')
  try {
    Object.defineProperty(process, 'platform', { ...platform, value: system })
    process.env.SONORUS_UI_DEV_URL = DEV.url
    delete require.cache[mainPath]
    require(mainPath)
    if (openWindow) openAnother()
  } finally {
    Module._load = load
    Object.defineProperty(process, 'platform', platform)
    if (devUrl === undefined) delete process.env.SONORUS_UI_DEV_URL
    else process.env.SONORUS_UI_DEV_URL = devUrl
  }
  const logPath = path.join(userData, 'sonorus.log')
  const logLines = () => (fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8').split('\n').filter(Boolean) : [])
  const win = windows[0]
  const own = win && { sender: win.webContents, senderFrame: win.webContents.mainFrame }
  return { handlers, listeners, calls, logLines, own, windowOptions, heard, saveSettings, openAnother }
}

module.exports = { DEV, loadMain }
