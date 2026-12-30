import { describe, expect, test } from 'bun:test'

import { layoutAuthoredNodes } from '@open-pencil/core/layout'
import { parsePenFile, type PenDocument, type PenNode } from '@open-pencil/pen'
import { hasInstanceOverride } from '@open-pencil/scene-graph/instances'

function parseLayoutDocument(children: PenNode[]) {
  const document: PenDocument = { version: '2.17', children }
  return parsePenFile(JSON.stringify(document), {
    layout: (graph) =>
      layoutAuthoredNodes(
        graph,
        graph.getPages().map((page) => page.id)
      )
  })
}

describe('parsePenFile — space between (#1402)', () => {
  const row = (fields: Partial<PenNode>): PenNode => ({
    id: 'row',
    type: 'frame',
    layout: 'horizontal',
    justifyContent: 'space_between',
    gap: 20,
    ...fields,
    children: ['a', 'b'].map((id) => ({ id, type: 'rectangle', width: 10, height: 10 }))
  })

  test('keeps the gap between the children of a hugging frame', () => {
    const graph = parseLayoutDocument([row({})])
    expect(graph.getNode('row')?.width).toBe(40)
    expect(graph.getNode('b')?.x).toBe(30)
  })

  test('spreads the children of a fixed frame', () => {
    const graph = parseLayoutDocument([row({ width: 200 })])
    expect(graph.getNode('b')?.x).toBe(190)
  })

  test('spreads the children of an instance given a width of its own', () => {
    const graph = parseLayoutDocument([
      row({ reusable: true }),
      { id: 'wide', type: 'ref', ref: 'row', width: 200 }
    ])
    const wide = graph.getChildren('wide')
    expect(wide.map((child) => child.x)).toEqual([0, 190])
  })

  // The positions below are pen.dev 2.21's.
  const box = (id: string, fields: Partial<PenNode> = {}): PenNode => ({
    id,
    type: 'rectangle',
    width: 50,
    height: 20,
    ...fields
  })
  const padded = (children: PenNode[], fields: Partial<PenNode> = {}): PenNode => ({
    ...row({ width: 305, height: 60, gap: 8, padding: [0, 8], ...fields }),
    children
  })

  test('keeps the gap beside a child that fills the row', () => {
    const graph = parseLayoutDocument([
      padded([box('a', { width: 'fill_container' }), box('b'), box('c')])
    ])
    expect(graph.getNode('a')).toMatchObject({ x: 8, width: 173 })
    expect(graph.getNode('b')?.x).toBe(189)
    expect(graph.getNode('c')?.x).toBe(247)
  })

  test('keeps the gap between children that fill a column', () => {
    const fill = { height: 'fill_container' }
    const graph = parseLayoutDocument([
      padded([box('a', fill), box('b', fill)], { layout: 'vertical', height: 200, padding: [8, 0] })
    ])
    expect(graph.getNode('a')).toMatchObject({ y: 8, height: 88 })
    expect(graph.getNode('b')).toMatchObject({ y: 104, height: 88 })
  })

  test('spreads children that fill only the height of a row', () => {
    const fill = { height: 'fill_container' }
    const graph = parseLayoutDocument([padded([box('a', fill), box('b', fill)])])
    expect(graph.getNode('b')).toMatchObject({ x: 247, height: 60 })
  })

  test.each([
    ['is hidden', { width: 'fill_container', enabled: false }],
    ['is placed absolutely', { width: 'fill_container', layoutPosition: 'absolute' }]
  ])('spreads the children when one %s', (_, fields) => {
    const graph = parseLayoutDocument([padded([box('a'), box('x', fields), box('b')])])
    expect(graph.getNode('a')?.x).toBe(8)
    expect(graph.getNode('b')?.x).toBe(247)
  })

  test('spreads the children of an instance that fixes the one filling its component', () => {
    const graph = parseLayoutDocument([
      padded([box('a', { width: 'fill_container' }), box('b')], { reusable: true }),
      { id: 'fixed', type: 'ref', ref: 'row', descendants: { a: { width: 50 } } },
      { id: 'same', type: 'ref', ref: 'row' }
    ])
    expect(graph.getChildren('same').map((child) => child.x)).toEqual([8, 247])
    expect(graph.getChildren('same')[0]?.width).toBe(231)
    expect(hasInstanceOverride(graph, 'same', 'primaryAxisAlign')).toBe(false)
    expect(graph.getChildren('fixed').map((child) => child.x)).toEqual([8, 247])
    // An override, so the instance keeps it through a sync with its component.
    expect(hasInstanceOverride(graph, 'fixed', 'primaryAxisAlign')).toBe(true)
  })

  test('compares a swapped instance with the component swapped in', () => {
    const swap = (id: string, descendants?: PenNode['descendants']): PenNode => ({
      id,
      type: 'ref',
      ref: 'card',
      descendants: { slot: { type: 'ref', ref: 'filling', ...(descendants && { descendants }) } }
    })
    const graph = parseLayoutDocument([
      padded([box('a'), box('b')], { id: 'fixed', reusable: true }),
      padded([box('c', { width: 'fill_container' }), box('d')], { id: 'filling', reusable: true }),
      {
        id: 'card',
        type: 'frame',
        reusable: true,
        children: [{ id: 'slot', type: 'ref', ref: 'fixed' }]
      },
      swap('swapped'),
      swap('spread', { c: { width: 50 } })
    ])
    const alignmentOf = (id: string) => {
      const [slot] = graph.getChildren(id)
      return [
        slot?.primaryAxisAlign,
        hasInstanceOverride(graph, slot?.id ?? '', 'primaryAxisAlign')
      ]
    }
    expect(alignmentOf('swapped')).toEqual(['MIN', false])
    expect(alignmentOf('spread')).toEqual(['SPACE_BETWEEN', true])
  })

  test('records no alignment for an instance packed as its hugging component is', () => {
    const graph = parseLayoutDocument([
      {
        ...row({ reusable: true }),
        children: [box('a', { width: 'fill_container(50)' }), box('b')]
      },
      { id: 'wide', type: 'ref', ref: 'row', width: 305 },
      { id: 'authored', type: 'ref', ref: 'row', justifyContent: 'space_between' }
    ])
    expect(graph.getChildren('wide').map((child) => child.x)).toEqual([0, 255])
    expect(hasInstanceOverride(graph, 'wide', 'primaryAxisAlign')).toBe(false)
    expect(hasInstanceOverride(graph, 'authored', 'primaryAxisAlign')).toBe(true)
  })
})
