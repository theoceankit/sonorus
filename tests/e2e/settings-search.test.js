'use strict'

// The search in Settings: what is counted at a section is what the browser marks in it,
// which only a real page can tell (jsdom has no CSS Custom Highlight API).

const test   = require('node:test')
const assert = require('node:assert/strict')
const { startApp, assertEventually } = require('./harness')

test('every section marks as many matches as its row counts, and Enter shows the first', async t => {
  const app = await startApp()
  t.after(app.stop)
  const { page } = app
  await page.getByRole('heading', { name: 'Weekly sync' }).waitFor()
  await page.getByRole('banner').getByRole('button', { name: 'Settings' }).click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  const field = dialog.getByRole('searchbox', { name: 'Search settings' })
  const marked = () => page.evaluate(() => CSS.highlights.get('settings-search')?.size ?? 0)

  await field.fill('transcri')
  const tabs = dialog.getByRole('tab')
  await dialog.getByRole('tab', { name: /^Languages, \d/ }).waitFor()
  for (const tab of await tabs.all()) {
    await tab.click()
    await assertEventually(async () => {
      const count = /, (\d+) match/.exec(await tab.getAttribute('aria-label') ?? '')?.[1] ?? 0
      return await marked() === Number(count)
    }, `${await tab.innerText()} marks what it counts`)
  }

  await field.fill('ukrainian')
  await dialog.getByRole('tab', { name: 'Languages, 1 match' }).waitFor()
  await field.press('Enter')
  const row = dialog.getByRole('group', { name: 'Ukrainian' })
  await assertEventually(() => row.evaluate(element => {
    const { top, bottom } = element.getBoundingClientRect()
    const panel = element.closest('[data-section]').getBoundingClientRect()
    return top >= panel.top && bottom <= panel.bottom
  }), 'the match is in view')

  await field.press('Escape')
  assert.equal(await field.inputValue(), '')
  assert.equal(await marked(), 0)
  assert.equal(await dialog.count(), 1, 'the first Escape only clears')
  await field.press('Escape')
  await dialog.waitFor({ state: 'detached' })
})
