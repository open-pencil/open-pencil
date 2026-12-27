import { describe, expect, test } from 'bun:test'

import { createTabIds } from '@/app/tabs/id'

describe('tab ids', () => {
  test('two page loads hand out different ids', () => {
    const before = createTabIds('a1b2c3')
    const after = createTabIds('d4e5f6')

    expect(before.next()).not.toBe(after.next())
  })

  test('an id handed out by another page load is from another page load', () => {
    const before = createTabIds('a1b2c3')
    const after = createTabIds('d4e5f6')

    expect(after.isFromAnotherPageLoad(before.next())).toBe(true)
  })

  test('ids of this page load and ids of no page load are not', () => {
    const ids = createTabIds('a1b2c3')

    expect(ids.isFromAnotherPageLoad(ids.next())).toBe(false)
    expect(ids.isFromAnotherPageLoad('tab-a1b2c3-99')).toBe(false)
    expect(ids.isFromAnotherPageLoad('home')).toBe(false)
  })

  test('ids within one page load are unique', () => {
    const ids = createTabIds('a1b2c3')

    expect(ids.next()).not.toBe(ids.next())
  })
})
