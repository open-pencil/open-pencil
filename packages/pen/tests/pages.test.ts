import { describe, expect, test } from 'bun:test'

import { parsePenFile, type PenNode } from '@open-pencil/pen'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

import { parseDocument } from './helpers/document'

function page(id: string, name: string, children: PenNode[]): PenNode {
  return { id, type: 'page', name, children }
}

describe('parsePenFile — pages', () => {
  test('reads each page of a 2.26 document as a page, its layers on it', () => {
    const graph = parsePenFile(
      JSON.stringify({
        version: '2.26',
        children: [
          page('page', 'Page 1', [{ id: 'card', type: 'frame', reusable: true }]),
          page('other', 'Checkout', [{ id: 'use', type: 'ref', ref: 'card' }])
        ]
      })
    )
    const pages = graph.getPages()
    expect(pages.map((node) => node.name)).toEqual(['Page 1', 'Checkout'])
    expect(graph.getChildren(pages[0].id).map((node) => node.id)).toEqual(['card'])
    expect(graph.getChildren(pages[1].id).map((node) => node.id)).toEqual(['use'])
    // Components work on every page.
    expect(getNodeOrThrow(graph, 'use')).toMatchObject({ type: 'INSTANCE', componentId: 'card' })
  })

  test('reads an older document’s layers onto one page named after the first', () => {
    const graph = parseDocument([
      { id: 'a', type: 'frame', name: 'Home' },
      { id: 'b', type: 'frame' }
    ])
    const pages = graph.getPages()
    expect(pages.map((node) => node.name)).toEqual(['Home'])
    expect(graph.getChildren(pages[0].id).map((node) => node.id)).toEqual(['a', 'b'])
  })
})
