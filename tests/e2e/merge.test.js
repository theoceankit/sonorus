'use strict'

// Two recordings made one from the menu of both selected in the sidebar: the question
// names them earlier first, Merge leaves one recording that plays both parts, with the
// speakers of both, and the later one is gone from the list and the backend.

const test   = require('node:test')
const assert = require('node:assert')
const { startApp, assertEventually, api } = require('./harness')

test('two recordings selected and merged from the menu become one, earlier first', async t => {
  const app = await startApp({ seed: 'full' })
  t.after(app.stop)
  const { page } = app
  const sidebar = page.getByRole('complementary', { name: 'Recordings' })
  const row = name => sidebar.getByRole('button', { name: new RegExp(`(^|New )${name} `) })
  const main = page.getByRole('main', { name: 'Transcript' })
  await main.getByRole('heading', { level: 1 }).waitFor()

  await row('Design review').click()
  await main.getByRole('heading', { name: 'Design review' }).waitFor()
  await row('Weekly sync').click({ modifiers: ['ControlOrMeta'] })
  await row('Weekly sync').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Merge recordings' }).click()

  const dialog = page.getByRole('alertdialog')
  assert.strictEqual(await dialog.getByRole('heading').textContent(), 'Merge 2 recordings?')
  assert.match(await dialog.textContent(), /"Design review" and "Weekly sync" become one recording, in the order they were made\./)
  await dialog.getByRole('button', { name: 'Merge' }).click()

  await assertEventually(async () => (await row('Weekly sync').count()) === 0, 'the later one leaves the list')
  await main.getByRole('heading', { name: 'Design review' }).waitFor()
  const list = await api('GET', '/transcripts')
  assert.deepStrictEqual(list.map(item => item.title), ['Design review'])
  const merged = await api('GET', `/transcripts/${list[0].id}`)
  assert.strictEqual(merged.segments.length, 9)
  assert.strictEqual(merged.segments[3].start, 12)
  assert.strictEqual(merged.segments[3].text, 'Good morning, everyone.')
  // The player has both parts: 12 s and 24 s.
  const position = page.getByRole('slider', { name: 'Position' })
  await assertEventually(async () => { return Math.abs(Number(await position.getAttribute('aria-valuemax')) - 36) < 0.5 }, 'the audio of both parts')
  await assertEventually(async () => (await main.getByText('Good morning, everyone.').count()) === 1, 'the later part in the transcript')
})
