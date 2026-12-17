import { describe, expect, test } from 'bun:test'

import { titleActionsShown } from '@open-pencil/core/canvas'

import { planTitleMarks } from '#core/canvas/labels/marks'

describe('title marks', () => {
  const all = ['name', 'status', 'size'] as const

  test('a narrowing title loses the size, then shortens the name, and keeps the status', () => {
    const shown = { status: true, size: 50 }
    const wide = planTitleMarks(all, 200, shown)
    const narrow = planTitleMarks(all, 90, shown)
    const tight = planTitleMarks(all, 30, shown)
    expect(wide.marks).toEqual(['name', 'status', 'size'])
    expect(narrow.marks).toEqual(['name', 'status'])
    expect(tight.marks).toEqual(['name', 'status'])
    expect(tight.nameWidth).toBeLessThan(narrow.nameWidth)
    expect(planTitleMarks(all, 5, shown).marks).toEqual([])
  })

  test('marks keep the order chosen, and a layer without a status gives the name its room', () => {
    const order = ['size', 'status', 'name'] as const
    expect(planTitleMarks(order, 200, { status: true, size: 50 }).marks).toEqual([...order])
    const without = planTitleMarks(order, 200, { status: false, size: 50 })
    expect(without.marks).toEqual(['size', 'name'])
  })

  test('buttons fit only where the marks keep some room', () => {
    expect(titleActionsShown(400, 3)).toBe(3)
    expect(titleActionsShown(85, 3)).toBe(2)
    expect(titleActionsShown(20, 3)).toBe(0)
  })
})
