'use strict'

// The app with a backend it starts itself, as installed: only its window is answered.
// The other tests run on a backend without a token (tests/e2e/harness.js).

const test   = require('node:test')
const assert = require('node:assert')
const fs     = require('fs')
const http   = require('http')
const path   = require('path')
const { startApp, assertEventually } = require('./harness')

const BACKEND = 'http://127.0.0.1:8000'

// node:http, as fetch sets Host and Origin itself.
function request(method, route, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(`${BACKEND}${route}`, { method, headers }, res => {
      let body = ''
      res.on('data', d => { body += d })
      res.on('end', () => resolve({ status: res.statusCode, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

const heading = page => page.getByRole('main', { name: 'Transcript' }).getByRole('heading', { name: 'Weekly sync' })

// What the page itself can do with the backend: its requests carry the token.
const pageStatus = (page, method, route) => page.evaluate(async ([m, url]) => (await fetch(url, { method: m })).status, [method, `${BACKEND}${route}`])

test('The window works and nobody else is answered', async t => {
  const app = await startApp({ ownBackend: true })
  t.after(app.stop)
  const { page } = app
  await heading(page).waitFor()

  // A stranger: another user of the computer.
  const health = await request('GET', '/health')
  assert.deepEqual(JSON.parse(health.body), { status: 'ok', packaged: false, protected: true })
  for (const [method, route] of [['GET', '/transcripts'], ['GET', '/transcripts/1/audio'], ['GET', '/openapi.json'], ['POST', '/data/reset']]) {
    assert.equal((await request(method, route)).status, 401, `${method} ${route}`)
  }
  // A page of another site, whatever it sends.
  assert.equal((await request('POST', '/data/reset', { Origin: 'https://evil.example' })).status, 403)
  assert.equal((await request('GET', '/transcripts', { Host: 'evil.example:8000' })).status, 421)

  // Audio: an element plays it, and a part of it is answered as a part (seeking).
  const { id } = await page.evaluate(async url => (await (await fetch(url)).json())[0], `${BACKEND}/transcripts`)
  const audio = await page.evaluate(url => new Promise((resolve, reject) => {
    const element = new Audio(url)
    element.muted = true
    element.onerror = () => reject(new Error('the audio did not load'))
    element.onloadedmetadata = () => { element.currentTime = 15 }
    element.onseeked = () => resolve({ time: element.currentTime, duration: element.duration })
  }), `${BACKEND}/transcripts/${id}/audio`)
  assert.equal(audio.time, 15)
  assert.equal(Math.round(audio.duration), 24)

  // A photo, in an img element.
  const width = await page.evaluate(async backend => {
    const canvas = new OffscreenCanvas(8, 8)
    canvas.getContext('2d').fillRect(0, 0, 8, 8)
    const [speaker] = await (await fetch(`${backend}/speakers`)).json()
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    const put = await fetch(`${backend}/speakers/${speaker.id}/photo`, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: blob })
    if (!put.ok) throw new Error(`photo: ${put.status}`)
    const img = new Image()
    img.src = `${backend}/speakers/${speaker.id}/photo`
    await img.decode()
    return img.naturalWidth
  }, BACKEND)
  assert.ok(width > 0)

  // Events: a WebSocket of the page.
  const first = await page.evaluate(() => new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:8000/ws/queue')
    ws.onmessage = event => { ws.close(); resolve(JSON.parse(event.data).type) }
    ws.onerror = () => reject(new Error('the socket was refused'))
  }))
  assert.equal(first, 'snapshot')

  // The main process has the token too: it writes the mp3.
  const target = path.join(app.dataDir, 'out.mp3')
  await app.app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }) }, target)
  const saved = await page.evaluate(transcriptId => window.electronAPI.saveAudioExport({ title: 'Weekly sync', transcriptId }), id)
  assert.equal(saved.status, 'saved')
  assert.ok(fs.statSync(target).size > 1000)

  // The log names no token.
  const log = fs.readFileSync(path.join(app.dataDir, 'sonorus.log'), 'utf8')
  assert.doesNotMatch(log, /X-Sonorus-Token|SONORUS_API_TOKEN/)
})

test('A restarted backend and one after a crash of the app answer the window again', async t => {
  const app = await startApp({ ownBackend: true })
  t.after(app.stop)
  await heading(app.page).waitFor()

  // As after a GPU download: another backend, another token.
  await app.page.evaluate(() => window.electronAPI.restartBackend())
  assert.equal(await pageStatus(app.page, 'GET', '/transcripts'), 200)
  assert.equal((await request('GET', '/transcripts')).status, 401)

  // The backend of the killed app may still hold the port for a moment.
  const page = await app.relaunch({ crash: true })
  await heading(page).waitFor({ timeout: 40_000 })
  assert.equal(await pageStatus(page, 'GET', '/transcripts'), 200)
})

test('The MCP server answers with its key only', async t => {
  const app = await startApp({ ownBackend: true })
  t.after(app.stop)
  const { page } = app
  await heading(page).waitFor()
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('tab', { name: 'Integrations' }).click()
  await settings.getByRole('switch', { name: 'Let AI agents use Sonorus' }).click()
  await settings.getByRole('heading', { name: 'Connect Claude Code' }).waitFor()

  const mcp = () => page.evaluate(async url => (await fetch(url)).json(), `${BACKEND}/integrations/mcp`)
  let key
  await assertEventually(async () => (key = (await mcp()).key), 'the server has a key')
  assert.ok(!(await settings.textContent()).includes(key), 'the key is not on the screen')
  // GET without a session: 405 or 406 of the server itself, not a refusal of the key.
  const status = async headers => (await request('GET', '/mcp', headers)).status
  assert.equal(await status(), 401)
  assert.notEqual(await status({ Authorization: `Bearer ${key}` }), 401)

  await settings.getByRole('button', { name: 'Replace' }).click()
  await page.getByRole('alertdialog', { name: 'Replace the key?' }).getByRole('button', { name: 'Replace' }).click()
  // Under Settings the toasts are hidden from role queries, and their text shows twice for a second.
  await page.getByText('Key replaced').first().waitFor()
  assert.equal(await status({ Authorization: `Bearer ${key}` }), 401)
  assert.notEqual(await status({ Authorization: `Bearer ${(await mcp()).key}` }), 401)
})
