'use strict'

const test   = require('node:test')
const assert = require('node:assert/strict')
const fs     = require('fs')
const path   = require('path')
const { needsDisplay, missingPrograms, displayEnv, busConfig, testArgs } = require('../../scripts/run-e2e')

test('the end-to-end tests take a virtual display on Linux, unless asked for windows', () => {
  assert.equal(needsDisplay('linux', {}), true)
  assert.equal(needsDisplay('linux', { SONORUS_E2E_WINDOW: '1' }), false)
  assert.equal(needsDisplay('darwin', {}), false)
  assert.equal(needsDisplay('win32', {}), false)
})

test('without the programs of the virtual display the run says what to install and how to go without', () => {
  assert.equal(missingPrograms(() => true), null)
  const none = missingPrograms(() => false)
  assert.match(none, /needs mutter and dbus-daemon/)
  assert.match(none, /apt install mutter/)
  assert.match(none, /SONORUS_E2E_WINDOW=1 npm run test:e2e/)
  assert.match(missingPrograms(name => name === 'mutter'), /needs dbus-daemon\./)
})

test('the app under test cannot reach the desktop: neither its displays nor its bus', () => {
  const desktop = { PATH: '/bin', DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0', XDG_RUNTIME_DIR: '/run/user/1000', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus' }
  const env = displayEnv(desktop, '/tmp/own', 'unix:path=/tmp/own/bus')
  assert.equal(env.PATH, '/bin')
  assert.equal('DISPLAY' in env, false)
  assert.equal(Object.values(env).some(value => value.includes('/run/user') || value === 'wayland-0'), false)
  assert.equal(env.XDG_RUNTIME_DIR, '/tmp/own')
  assert.equal(env.DBUS_SESSION_BUS_ADDRESS, 'unix:path=/tmp/own/bus')
})

test('its bus starts no services of the desktop, which could mount files in the directory deleted after', () => {
  const config = busConfig('/tmp/own')
  assert.match(config, /unix:path=\/tmp\/own\/bus/)
  assert.doesNotMatch(config, /servicedir|<include/)
})

test('npm run test:e2e goes through it, one file at a time, all of them or the ones named', () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'))
  assert.equal(scripts['test:e2e'], 'node scripts/run-e2e.js')
  assert.deepEqual(testArgs([]), ['--test', '--test-concurrency=1', 'tests/e2e/*.test.js'])
  assert.deepEqual(testArgs(['tests/e2e/folders.test.js']), ['--test', '--test-concurrency=1', 'tests/e2e/folders.test.js'])
})
