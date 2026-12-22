import { describe, expect, test } from 'vitest'
import { dropPlace, dropZone, moveId, placeIds, reorderIds, stepTarget } from './reorder'

describe('order', () => {
  test('reorderIds: before / after the target', () => {
    const ids = ['a', 'b', 'c', 'd']
    expect(reorderIds(ids, 'd', 'b', 'before')).toEqual(['a', 'd', 'b', 'c'])
    expect(reorderIds(ids, 'a', 'c', 'after')).toEqual(['b', 'c', 'a', 'd'])
    expect(reorderIds(ids, 'a', 'd', 'after')).toEqual(['b', 'c', 'd', 'a'])
    expect(reorderIds(ids, 'c', 'a', 'before')).toEqual(['c', 'a', 'b', 'd'])
  })

  test('reorderIds: onto itself or an unknown id, the same order', () => {
    const ids = ['a', 'b', 'c']
    expect(reorderIds(ids, 'b', 'b', 'after')).toEqual(ids)
    expect(reorderIds(ids, 'x', 'b', 'after')).toEqual(ids)
    expect(reorderIds(ids, 'a', 'x', 'after')).toEqual(ids)
  })

  test('reorderIds: does not change the input', () => {
    const ids = ['a', 'b']
    reorderIds(ids, 'a', 'b', 'after')
    expect(ids).toEqual(['a', 'b'])
  })

  test('dropPlace: upper half before, lower half after', () => {
    expect(dropPlace({ top: 100, height: 40 }, 110)).toBe('before')
    expect(dropPlace({ top: 100, height: 40 }, 119)).toBe('before')
    expect(dropPlace({ top: 100, height: 40 }, 120)).toBe('after')
    expect(dropPlace({ top: 100, height: 40 }, 139)).toBe('after')
  })

  test('dropZone: with reordering, the outer quarters are before and after, the middle onto', () => {
    const rect = { top: 100, height: 40 }
    expect(dropZone(rect, 100, true)).toBe('before')
    expect(dropZone(rect, 109, true)).toBe('before')
    expect(dropZone(rect, 110, true)).toBe('onto')
    expect(dropZone(rect, 129, true)).toBe('onto')
    expect(dropZone(rect, 130, true)).toBe('after')
    expect(dropZone(rect, 139, true)).toBe('after')
  })

  test('dropZone: without reordering the whole row is onto', () => {
    expect(dropZone({ top: 100, height: 40 }, 101, false)).toBe('onto')
    expect(dropZone({ top: 100, height: 40 }, 139, false)).toBe('onto')
  })

  test('moveId: a step up or down, not past the ends', () => {
    const ids = ['a', 'b', 'c']
    expect(moveId(ids, 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(moveId(ids, 'b', 1)).toEqual(['a', 'c', 'b'])
    expect(moveId(ids, 'a', -1)).toBeNull()
    expect(moveId(ids, 'c', 1)).toBeNull()
    expect(moveId(ids, 'x', 1)).toBeNull()
    expect(ids).toEqual(['a', 'b', 'c'])
  })

  test('moveId among some items passes over the others', () => {
    const ids = ['a', 'x', 'b', 'y', 'c']
    const among = ['a', 'b', 'c']
    expect(moveId(ids, 'b', -1, among)).toEqual(['b', 'a', 'x', 'y', 'c'])
    expect(moveId(ids, 'b', 1, among)).toEqual(['a', 'x', 'y', 'c', 'b'])
    expect(moveId(ids, 'a', -1, among)).toBeNull()
    expect(moveId(ids, 'x', 1, among)).toBeNull()
  })

  test('placeIds: several, new ones too, together by the target, which may be one of them', () => {
    expect(placeIds([1, 2, 3], [8, 9], 2, 'before')).toEqual([1, 8, 9, 2, 3])
    expect(placeIds([1, 2, 3], [9, 1], 2, 'after')).toEqual([2, 9, 1, 3])
    expect(placeIds([1, 2, 3], [2, 9], 2, 'after')).toEqual([1, 2, 9, 3])
  })

  test('stepTarget: the neighbour and the side, null at the ends', () => {
    expect(stepTarget([1, 2, 3], 2, -1)).toEqual({ target: 1, place: 'before' })
    expect(stepTarget([1, 2, 3], 2, 1)).toEqual({ target: 3, place: 'after' })
    expect(stepTarget([1, 2, 3], 1, -1)).toBeNull()
    expect(stepTarget([1, 2, 3], 4, 1)).toBeNull()
  })
})
