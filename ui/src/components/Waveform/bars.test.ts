import { expect, test } from 'vitest'
import { BAR_COUNT, barCount, resampleHeights } from './bars'
import waveformCss from './Waveform.module.css?raw'
import tokensCss from '../../styles/tokens.css?raw'

test('a waveform has as many bars as fit its width, each as wide as the token', () => {
  // 3 px bars with 2 px between them: n bars take 5n - 2 px.
  expect(barCount(136, 3, 2, BAR_COUNT.small)).toBe(27)
  expect(barCount(380, 3, 2, BAR_COUNT.small)).toBe(76)
  expect(barCount(133, 3, 2, BAR_COUNT.small)).toBe(27)
  expect(barCount(132, 3, 2, BAR_COUNT.small)).toBe(26)
  expect(barCount(3, 3, 2, BAR_COUNT.small)).toBe(1)
  // The player's waveform, 4 px bars 3 px apart, on a window 1920 wide and on one 900 wide.
  expect(barCount(1498, 4, 3, BAR_COUNT.large)).toBe(214)
  expect(barCount(478, 4, 3, BAR_COUNT.large)).toBe(68)
})

test('before the width is known, the count is the one given', () => {
  expect(barCount(0, 3, 2, BAR_COUNT.small)).toBe(BAR_COUNT.small)
  expect(barCount(200, 0, 2, BAR_COUNT.small)).toBe(BAR_COUNT.small)
  expect(barCount(0, 3, 2, BAR_COUNT.large)).toBe(BAR_COUNT.large)
})

test('levels for another number of bars are laid over the new number, each bar taking the level at its middle', () => {
  expect(resampleHeights([0, 0.5, 1], 6)).toEqual([0, 0, 0.5, 0.5, 1, 1])
  expect(resampleHeights([0, 0.25, 0.5, 0.75, 1, 1], 3)).toEqual([0.25, 0.75, 1])
  expect(resampleHeights([0.2, 0.4], 1)).toEqual([0.4])
})

test('levels for the same number of bars stay as they are, and none give none', () => {
  const levels = [0.1, 0.2, 0.3]
  expect(resampleHeights(levels, 3)).toBe(levels)
  expect(resampleHeights([], 4)).toEqual([])
})

test('large bars keep their width and gap and do not stretch, at any width', () => {
  expect(tokensCss).toMatch(/--size-waveform-bar-large: \d+px;/)
  expect(tokensCss).toMatch(/--size-waveform-gap-large: \d+px;/)
  expect(waveformCss).toMatch(/\.large \{[^}]*gap: var\(--size-waveform-gap-large\);/)
  expect(waveformCss).toMatch(/\.large \.bar \{[^}]*width: var\(--size-waveform-bar-large\);/)
  expect(waveformCss).not.toMatch(/calc\(100% \/ /)
})

test('small bars keep their width and do not stretch', () => {
  expect(tokensCss).toMatch(/--size-waveform-bar-small: \d+px;/)
  expect(waveformCss).toMatch(/\.small \.bar \{[^}]*flex: none;[^}]*width: var\(--size-waveform-bar-small\);/)
})
