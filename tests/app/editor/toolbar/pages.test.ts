import { describe, expect, test } from 'bun:test'

import { toolbarPages } from '@/app/editor/toolbar/pages'

describe('phone toolbar pages', () => {
  test('keeps every tool on one page when they fit', () => {
    expect(toolbarPages([40, 40, 40], 124, 2)).toEqual([[0, 1, 2]])
  })

  test('starts a new page before a tool that would overflow', () => {
    expect(toolbarPages([40, 56, 40, 40, 56], 140, 2)).toEqual([
      [0, 1, 2],
      [3, 4]
    ])
  })

  test('gives a tool wider than a page a page of its own', () => {
    expect(toolbarPages([40, 200, 40], 100, 2)).toEqual([[0], [1], [2]])
  })

  test('has no pages without tools', () => {
    expect(toolbarPages([], 100, 2)).toEqual([])
  })
})
