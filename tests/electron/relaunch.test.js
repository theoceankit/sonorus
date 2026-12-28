'use strict'

// Restart of the whole app from Settings, for what only a new window can take.

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { confirmRelaunch, relaunchOptions } = require(path.resolve(__dirname, '..', '..', 'electron', 'relaunch.js'))

const idle = { recording: null, running_job_id: null }
const recording = { recording: { phase: 'live' }, running_job_id: null }
const transcribing = { recording: null, running_job_id: 'j1' }

function deps(snapshots, answer = 0) {
  const asked = []
  let at = 0
  return {
    asked,
    queue: async () => {
      const next = snapshots[Math.min(at++, snapshots.length - 1)]
      if (next instanceof Error) throw next
      return next
    },
    ask: async question => { asked.push(question); return answer },
  }
}

test('nothing running: restarts without a question', async () => {
  const d = deps([idle])
  assert.equal(await confirmRelaunch(d), 'restarting')
  assert.deepEqual(d.asked, [])
})

test('a recording is never stopped for a restart, and nothing is asked', async () => {
  for (const phase of ['starting', 'live', 'stopping']) {
    const d = deps([{ ...recording, recording: { phase } }])
    assert.equal(await confirmRelaunch(d), 'recording')
    assert.deepEqual(d.asked, [])
  }
})

test('a transcription is asked about, and Cancel leaves everything as it is', async () => {
  const yes = deps([transcribing])
  assert.equal(await confirmRelaunch(yes), 'restarting')
  assert.equal(yes.asked[0].message, 'Transcription will be interrupted. Restart?')
  assert.deepEqual(yes.asked[0].buttons, ['Restart', 'Cancel'])
  assert.match(yes.asked[0].detail, /stays in the queue/)
  assert.equal(await confirmRelaunch(deps([transcribing], 1)), 'cancelled')
})

test('a recording started while the question was open is not stopped either', async () => {
  assert.equal(await confirmRelaunch(deps([transcribing, recording])), 'recording')
})

test('a backend that does not answer has nothing to lose', async () => {
  assert.equal(await confirmRelaunch(deps([new Error('ECONNREFUSED')])), 'restarting')
})

test('an AppImage starts from its file, as the folder it runs from goes with it', () => {
  const argv = ['/tmp/.mount_Sonor/sonorus', '--user-data-dir=/tmp/x']
  assert.deepEqual(relaunchOptions({ env: { APPIMAGE: '/home/me/Sonorus.AppImage' }, argv }), {
    execPath: '/home/me/Sonorus.AppImage', args: ['--user-data-dir=/tmp/x'],
  })
})

test('anything else starts as it was started', () => {
  assert.equal(relaunchOptions({ env: {}, argv: ['electron', '.'] }), undefined)
})
