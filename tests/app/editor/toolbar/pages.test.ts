import { describe, expect, test } from 'bun:test'

import type { EditorToolDef } from '@open-pencil/core'

import { phoneToolOrder, toolbarPages } from '@/app/editor/toolbar/pages'

function tools(...keys: EditorToolDef['key'][]): EditorToolDef[] {
  return keys.map((key) => ({ key }) as EditorToolDef)
}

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

describe('phone tool order', () => {
  test('puts the Hand tool right after the first tool', () => {
    const ordered = phoneToolOrder(tools('SELECT', 'FRAME', 'RECTANGLE', 'TEXT', 'HAND', 'COMMENT'))
    expect(ordered.map((tool) => tool.key)).toEqual([
      'SELECT',
      'HAND',
      'FRAME',
      'RECTANGLE',
      'TEXT',
      'COMMENT'
    ])
  })

  test('keeps a layout without the Hand tool as it is', () => {
    const ordered = phoneToolOrder(tools('SELECT', 'TEXT'))
    expect(ordered.map((tool) => tool.key)).toEqual(['SELECT', 'TEXT'])
  })
})
