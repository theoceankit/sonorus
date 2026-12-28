import { afterEach, expect, test } from 'vitest'
import { findMatches } from './settings-search'

afterEach(() => { document.body.innerHTML = '' })

function section(html: string) {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.append(root)
  return root
}
const found = (html: string, query: string) => findMatches(section(html), query).map(String)

test('finds a part of a word in any case, everywhere it stands', () => {
  expect(found('<h3 data-search-text>Transcription</h3><span data-search-text>Start transcription</span>', 'TRANSCRIPT')).toEqual(['Transcript', 'transcript'])
})

test('only marked text is searched', () => {
  expect(found('<span data-search-text>Theme</span><button>Theme</button>', 'theme')).toEqual(['Theme'])
})

test('a match goes over the text of neighbouring nodes, and not over two texts', () => {
  expect(found('<p data-search-text>kept in the <b>.mod</b>els folder</p>', 'the .models')).toEqual(['the .models'])
  expect(found('<p data-search-text>Light</p><p data-search-text>Dark</p>', 'lightdark')).toEqual([])
})

test('matches do not overlap', () => {
  expect(found('<p data-search-text>aaaa</p>', 'aa')).toHaveLength(2)
  expect(found('<p data-search-text>aaa</p>', 'aa')).toHaveLength(1)
})

test('spaces around the query do not count, and an empty one finds nothing', () => {
  expect(found('<p data-search-text>First day of week</p>', '  day of ')).toEqual(['day of'])
  expect(found('<p data-search-text>First day of week</p>', '   ')).toEqual([])
})

test('a query is text, not a pattern', () => {
  expect(found('<p data-search-text>Works (also in the tray).</p>', '(also')).toEqual(['(also'])
  expect(found('<p data-search-text>Works</p>', '.')).toEqual([])
})

test('a letter whose small form is longer does not shift the match', () => {
  expect(found('<p data-search-text>İİ Theme</p>', 'theme')).toEqual(['Theme'])
})

test('what is on its way out is not counted', () => {
  expect(found('<div inert><p data-search-text>Address</p></div>', 'address')).toEqual([])
})
