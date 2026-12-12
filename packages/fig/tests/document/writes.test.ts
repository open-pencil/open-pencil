import { describe, expect, test } from 'bun:test'

import { recordMapWrites, recordSetWrites } from '#fig/document/writes'

describe('recording writes', () => {
  test('undo puts back what each written key held', () => {
    const map = new Map([
      ['kept', 1],
      ['changed', 2],
      ['removed', 3]
    ])
    const writes = recordMapWrites(map)
    map.set('changed', 20)
    map.set('changed', 200)
    map.delete('removed')
    map.set('added', 4)
    writes.stop()

    expect(writes.added()).toEqual(['added'])
    writes.undo()
    expect([...map]).toEqual([
      ['kept', 1],
      ['changed', 2],
      ['removed', 3]
    ])
  })

  test('a recorder started inside another passes writes on and gives the methods back', () => {
    const map = new Map<string, number>()
    const outer = recordMapWrites(map)
    const inner = recordMapWrites(map)
    map.set('both', 1)
    inner.stop()
    map.set('outer only', 2)
    outer.stop()
    map.set('neither', 3)

    expect(inner.added()).toEqual(['both'])
    expect(outer.added()).toEqual(['both', 'outer only'])
    expect(Object.hasOwn(map, 'set')).toBe(false)
  })

  test('a set comes back as it was', () => {
    const set = new Set(['a', 'b'])
    const writes = recordSetWrites(set)
    set.add('c')
    set.delete('a')
    writes.stop()
    writes.undo()
    expect([...set].toSorted()).toEqual(['a', 'b'])
  })
})
