import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Tabs } from '../Tabs/Tabs'
import { NavTab } from './NavTab'

test('a tab named by its text, the icon left out', () => {
  render(<Tabs orientation="vertical" aria-label="Settings" defaultValue="models" tabs={<NavTab value="models" icon="models">Models</NavTab>} />)
  const tab = screen.getByRole('tab', { name: 'Models' })
  expect(tab.getAttribute('aria-selected')).toBe('true')
  expect(tab.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
})

const tab = (matches?: number) => {
  render(<Tabs orientation="vertical" aria-label="Settings" defaultValue="models" tabs={<NavTab value="models" icon="models" matches={matches}>Models</NavTab>} />)
  return screen.getByRole('tab')
}

test('the matches of a search in its section are shown and in its name', () => {
  const found = tab(12)
  expect(found.getAttribute('aria-label')).toBe('Models, 12 matches')
  expect(found.textContent).toBe('Models12')
})

test('one match is one match', () => {
  expect(tab(1).getAttribute('aria-label')).toBe('Models, 1 match')
})

test('a section without matches is dimmed and can still be opened', () => {
  const none = tab(0)
  expect(none.textContent).toBe('Models')
  expect(none.hasAttribute('data-dimmed')).toBe(true)
  expect(none.hasAttribute('disabled')).toBe(false)
})
