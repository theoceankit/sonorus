'use strict'

// Recordings go into folders from their menu, with the mouse and over the title; the
// folders and what is unfolded stay after a restart; deleting a folder keeps its
// recordings.
//
// Moves show before the backend has them: what follows them is awaited, never read at once.
// A row moved slides to its place: the next drag waits until it is there.

const test   = require('node:test')
const assert = require('node:assert')
const { startApp, assertEventually, settled, api } = require('./harness')

test('recordings go into folders and out, change places there, stay after a restart, and outlive their folder', async t => {
  const app = await startApp({ seed: 'long' })
  t.after(app.stop)
  let { page } = app
  const sidebar = () => page.getByRole('complementary', { name: 'Recordings' })
  const section = () => sidebar().getByRole('region', { name: 'Folders' })
  const row = name => sidebar().getByRole('button', { name: new RegExp(`(^|New )${name} `) })
  // A folder is named by its name and, folded, the number of its recordings.
  const folder = name => section().getByRole('button', { name: new RegExp(`^${name}( New)? ?\\d*$`) })
  const main = () => page.getByRole('main', { name: 'Transcript' })
  // What the backend has: the titles in each folder.
  const kept = async () => {
    const [folders, list] = [await api('GET', '/folders'), await api('GET', '/transcripts')]
    return Object.fromEntries(folders.map(({ id, name }) => [name, list.filter(item => item.folder_id === id).map(item => item.title).sort()]))
  }
  const keeps = (expected, what) => assertEventually(async () => JSON.stringify(await kept()) === JSON.stringify(expected), what)
  await main().getByRole('heading', { level: 1 }).waitFor()
  assert.strictEqual(await section().count(), 0)

  // The first folder, from the menu of a row.
  await row('Weekly sync').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move to folder' }).hover()
  await page.getByRole('menuitem', { name: 'New folder' }).click()
  const dialog = page.getByRole('dialog', { name: 'New folder' })
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Acme')
  await dialog.getByRole('button', { name: 'Create and move' }).click()
  await page.getByRole('region', { name: /Notifications/ }).getByText('Moved "Weekly sync" to "Acme".').waitFor()
  await keeps({ Acme: ['Weekly sync'] }, 'a new folder with the recording')
  // Unfolded, so the recording is still in sight.
  await section().getByRole('button', { name: /Weekly sync / }).waitFor()

  // Dragged onto the folder, which stays folded.
  await folder('Acme').click()
  await settled(page)
  await row('Design review').dragTo(folder('Acme'))
  await keeps({ Acme: ['Design review', 'Weekly sync'] }, 'the dragged recording in the folder')
  assert.strictEqual(await folder('Acme').getAttribute('aria-expanded'), 'false')

  // Unfolded, its recording opens, and leaves the folder from over the title.
  await folder('Acme').click()
  await row('Design review').click()
  await main().getByRole('heading', { name: 'Design review' }).waitFor()

  // By the lower edge of a row it goes after it, by the upper one before it.
  const inFolder = async () => (await section().getByRole('list', { name: 'Acme' }).getByRole('button').allTextContents()).map(text => /Weekly sync|Design review/.exec(text)[0])
  const [first, second] = await inFolder()
  await settled(page)
  await row(first).dragTo(row(second), { targetPosition: { x: 80, y: (await row(second).boundingBox()).height - 3 } })
  await assertEventually(async () => (await inFolder()).join() === [second, first].join(), 'the order given with the mouse')
  await assertEventually(async () => (await api('GET', '/transcripts')).find(item => item.title === second).folder_position === 0, 'the order kept')

  // Dragged onto the list by date it leaves the folder, and goes back in the same way.
  const byDate = title => sidebar().getByRole('region', { name: /This week|Earlier/ }).getByRole('button', { name: new RegExp(`${title} `) })
  await settled(page)
  await row('Design review').dragTo(sidebar().getByRole('region', { name: 'This week' }), { targetPosition: { x: 60, y: 8 } })
  await keeps({ Acme: ['Weekly sync'] }, 'dragged out of the folder')
  await byDate('Design review').waitFor()
  // Dropped by the upper edge of the one there, it stands over it.
  await settled(page)
  await row('Design review').dragTo(row('Weekly sync'), { targetPosition: { x: 80, y: 3 } })
  await keeps({ Acme: ['Design review', 'Weekly sync'] }, 'back in the folder')
  await assertEventually(async () => (await inFolder()).join() === 'Design review,Weekly sync', 'at the place it was dropped')

  await main().getByRole('button', { name: 'Folder: Acme' }).click()
  await page.getByRole('menuitem', { name: 'Remove from folder' }).click()
  await keeps({ Acme: ['Weekly sync'] }, 'out of the folder')

  page = await app.relaunch()
  await main().getByRole('heading', { level: 1 }).waitFor()
  assert.strictEqual(await folder('Acme').getAttribute('aria-expanded'), 'true')
  await section().getByRole('button', { name: /Weekly sync / }).waitFor()

  // Deleted, it leaves its recording in the list by date.
  await folder('Acme').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete folder' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete folder' }).click()
  await keeps({}, 'no folders')
  await assertEventually(async () => await section().count() === 0, 'no section without folders')
  await row('Weekly sync').waitFor()
  assert.ok((await api('GET', '/transcripts')).some(item => item.title === 'Weekly sync'))
})
