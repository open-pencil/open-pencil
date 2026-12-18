import { describe, expect, test } from 'bun:test'

import type { PenNode } from '@open-pencil/pen'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

import { parseDocument } from './helpers/document'

const tab: PenNode = {
  id: 'tab',
  type: 'frame',
  reusable: true,
  width: 60,
  height: 30,
  children: [{ id: 'label', type: 'text', content: 'Tab' }]
}

// A reusable group: its uses are plain copies, not instances.
const group: PenNode = {
  id: 'group',
  type: 'group',
  reusable: true,
  children: [
    { id: 'title', type: 'text', content: 'Base' },
    { id: 'box', type: 'rectangle', x: 50, width: 20, height: 20, fill: '#FF0000' },
    { id: 'inner', type: 'ref', ref: 'tab', x: 80 },
    {
      id: 'sub',
      type: 'group',
      children: [{ id: 'dot', type: 'rectangle', width: 5, height: 5 }]
    }
  ]
}

function use(fields: Partial<PenNode> = {}, id = 'use'): PenNode {
  return { id, type: 'ref', ref: 'group', ...fields }
}

describe('parsePenFile — uses of components that are not frames', () => {
  test('names each copied layer under the use at every depth', () => {
    const graph = parseDocument([tab, group, use({}, 'one'), use({ x: 200 }, 'two')])
    expect(graph.getChildren('one/sub').map((node) => node.id)).toEqual(['one/dot'])
    expect(graph.getChildren('two/sub').map((node) => node.id)).toEqual(['two/dot'])
  })

  test('applies a property override to the layer its key names', () => {
    const graph = parseDocument([
      tab,
      group,
      use({ descendants: { title: { content: 'Over' }, dot: { opacity: 0.5 } } })
    ])
    expect(getNodeOrThrow(graph, 'use/title').text).toBe('Over')
    expect(getNodeOrThrow(graph, 'use/dot').opacity).toBe(0.5)
  })

  test('puts a replacement in the place of the layer it replaces', () => {
    const graph = parseDocument([
      tab,
      group,
      use({ descendants: { box: { id: 'round', type: 'ellipse', width: 20, height: 20 } } })
    ])
    expect(graph.getChildren('use').map((node) => node.id)).toEqual([
      'use/title',
      'use/round',
      'use/inner',
      'use/sub'
    ])
    expect(getNodeOrThrow(graph, 'use/round').type).toBe('ELLIPSE')
  })

  test('passes the rest of a longer key to the instance its first part names', () => {
    const graph = parseDocument([
      tab,
      group,
      use({ descendants: { 'inner/label': { content: 'Deep' } } })
    ])
    expect(graph.getChildren('use/inner')[0]?.text).toBe('Deep')
  })

  test('draws a use’s own children in place of the component’s', () => {
    const own: PenNode = { id: 'own', type: 'rectangle', width: 30, height: 10 }
    const graph = parseDocument([tab, group, use({ children: [own] })])
    expect(graph.getChildren('use').map((node) => node.id)).toEqual(['own'])
  })

  test('lays a use’s overrides over a middle component’s, path by path', () => {
    const graph = parseDocument([
      tab,
      group,
      {
        id: 'middle',
        type: 'ref',
        ref: 'group',
        reusable: true,
        descendants: { title: { content: 'Middle', opacity: 0.5 } }
      },
      { id: 'use', type: 'ref', ref: 'middle', descendants: { title: { content: 'Use' } } }
    ])
    expect(getNodeOrThrow(graph, 'use/title')).toMatchObject({ text: 'Use', opacity: 0.5 })
  })

  test('names layers an inherited override puts in a nested instance under each use', () => {
    const graph = parseDocument([
      tab,
      group,
      {
        id: 'middle',
        type: 'ref',
        ref: 'group',
        reusable: true,
        descendants: { 'inner/label': { id: 'round', type: 'ellipse', width: 5, height: 5 } }
      },
      { id: 'one', type: 'ref', ref: 'middle' },
      { id: 'two', type: 'ref', ref: 'middle', x: 200 }
    ])
    for (const id of ['one', 'two']) {
      const [round] = graph.getChildren(`${id}/inner`)
      expect(round).toMatchObject({ type: 'ELLIPSE', parentId: `${id}/inner` })
    }
  })

  test('names layers a replacement’s own overrides put in under each use', () => {
    const graph = parseDocument([
      tab,
      group,
      {
        id: 'middle',
        type: 'ref',
        ref: 'group',
        reusable: true,
        descendants: {
          inner: {
            id: 'swapped',
            type: 'ref',
            ref: 'tab',
            descendants: { label: { id: 'round', type: 'ellipse', width: 5, height: 5 } }
          }
        }
      },
      { id: 'one', type: 'ref', ref: 'middle' },
      { id: 'two', type: 'ref', ref: 'middle', x: 200 }
    ])
    for (const id of ['one', 'two']) {
      const [round] = graph.getChildren(`${id}/swapped`)
      expect(round).toMatchObject({ type: 'ELLIPSE', parentId: `${id}/swapped` })
    }
  })

  test('names layers put in by overrides nested in an inherited swap under each use', () => {
    const frame: PenNode = {
      id: 'frame',
      type: 'frame',
      reusable: true,
      children: [{ id: 'slot', type: 'ref', ref: 'tab' }]
    }
    const graph = parseDocument([
      tab,
      frame,
      group,
      {
        id: 'middle',
        type: 'ref',
        ref: 'group',
        reusable: true,
        descendants: {
          inner: {
            id: 'swapped',
            type: 'ref',
            ref: 'frame',
            descendants: {
              slot: {
                type: 'ref',
                ref: 'tab',
                descendants: { label: { id: 'round', type: 'ellipse', width: 5, height: 5 } }
              }
            }
          }
        }
      },
      { id: 'one', type: 'ref', ref: 'middle' },
      { id: 'two', type: 'ref', ref: 'middle', x: 200 }
    ])
    for (const id of ['one', 'two']) {
      const [slot] = graph.getChildren(`${id}/swapped`)
      const [round] = slot ? graph.getChildren(slot.id) : []
      expect(round).toMatchObject({ type: 'ELLIPSE', parentId: slot?.id })
    }
  })
})
