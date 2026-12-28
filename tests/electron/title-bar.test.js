'use strict'

// The Title bar of Settings: Compact is the app's own over a window without a frame, System
// leaves the system's. Read once, as an open window cannot change its frame.

const test = require('node:test')
const assert = require('node:assert/strict')
const { loadMain } = require('./load-main')

const settle = () => new Promise(resolve => setTimeout(resolve, 100))
const framed = options => !('titleBarStyle' in options) && !('titleBarOverlay' in options)

test('the window opens in the saved title bar, Compact at first', () => {
  assert.equal(framed(loadMain({ openWindow: true }).windowOptions[0]), false)
  assert.equal(framed(loadMain({ openWindow: true, settings: { titleBar: 'compact' } }).windowOptions[0]), false)
  assert.equal(framed(loadMain({ openWindow: true, settings: { titleBar: 'system' } }).windowOptions[0]), true)
})

test('a window opened again from the tray keeps the title bar the app started with', async () => {
  const { windowOptions, saveSettings, openAnother, handlers, own } = loadMain({ openWindow: true, settings: { titleBar: 'system' } })
  saveSettings({ titleBar: 'compact' })
  assert.equal(await handlers.get('get-title-bar')(own), 'system')
  openAnother()
  assert.equal(windowOptions.length, 2)
  assert.equal(framed(windowOptions[1]), true)
})

test('with the system title bar nothing colours the strip, which is not there', async () => {
  const { calls, listeners, heard, own } = loadMain({ openWindow: true, settings: { titleBar: 'system' } })
  listeners.get('window-dimmed')(own, true, Date.now())
  heard.nativeTheme.get('updated')()
  await settle()
  assert.ok(!calls.includes('win.setTitleBarOverlay'), calls.join(', '))
  // The window behind the page still takes the theme.
  assert.ok(calls.includes('win.setBackgroundColor'))
})

test('macOS has no such setting: the page is told so, and a saved System changes nothing', async () => {
  const { windowOptions, handlers, own } = loadMain({ openWindow: true, settings: { titleBar: 'system' }, platform: 'darwin' })
  assert.equal(framed(windowOptions[0]), false)
  assert.equal(await handlers.get('get-title-bar')(own), null)
})
