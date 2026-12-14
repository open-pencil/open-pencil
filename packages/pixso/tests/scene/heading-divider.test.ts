import { expect, test } from 'bun:test'

import { linkHeadingDivider, type HeadingDividerContext } from '#pixso/scene/heading-divider.ts'
import { PixsoVariables } from '#pixso/scene/variables.ts'
import type { PixsoLayer } from '#pixso/scene/wire.ts'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import { SceneGraph } from '@open-pencil/scene-graph'

function headingLayer(localID: number, kind: string, raw: RuntimeMessage = {}): PixsoLayer {
  return {
    id: `1:${localID}`,
    parent: undefined,
    position: '',
    kind,
    raw: { guid: { sessionID: 1, localID }, type: kind, ...raw }
  }
}

function headingPlacement() {
  const graph = new SceneGraph()
  const page = graph.addPage('Headings')
  const node = graph.createNode('FRAME', page.id)
  const base = {
    size: { x: 100, y: 25 },
    transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
    frameMaskDisabled: true,
    autoLayoutItemReverseDraw: false,
    stackMode: 'VERTICAL',
    stackWrap: 'NO_WRAP',
    stackPrimarySizing: 'RESIZE_TO_FIT',
    stackCounterSizing: 'FIXED',
    stackChildCounterSizing: 'RESIZE_TO_FIT',
    stackCounterSpacing: 0,
    stackSpacing: 4,
    stackPaddingLeft: 0,
    stackPaddingRight: 0,
    stackPaddingTop: 0,
    stackPaddingBottom: 0
  }
  const master = headingLayer(1, 'SYMBOL', base)
  const placed = headingLayer(2, 'INSTANCE', { ...base, symbolData: { symbolID: master.raw.guid } })
  const children = new Map<string, PixsoLayer[]>()
  const ctx: HeadingDividerContext = {
    graph,
    children,
    layers: new Map([[master.id, master]]),
    nodeIds: new Map(),
    blobs: [],
    replacedPaints: new Set(),
    variables: new PixsoVariables([]),
    badgeSourceBindings: new Map()
  }
  return { node, placed, master, ctx, children }
}

test('reports root, topology and source failures in order without promoting the preview', () => {
  const { node, placed, master, ctx, children } = headingPlacement()
  const rootMismatch = { ...placed, raw: { ...placed.raw, size: { x: 100, y: 26 } } }
  expect(linkHeadingDivider(ctx, rootMismatch, node)).toBe('root')
  expect(linkHeadingDivider(ctx, placed, node)).toBe('structure')
  const row = headingLayer(3, 'FRAME')
  const badge = headingLayer(6, 'FRAME')
  children.set(master.id, [row, headingLayer(4, 'RECTANGLE')])
  children.set(row.id, [headingLayer(5, 'TEXT'), badge])
  children.set(badge.id, [headingLayer(7, 'TEXT')])
  expect(linkHeadingDivider(ctx, placed, node)).toBe('sources')
  expect(ctx.graph.getNode(node.id)?.type).toBe('FRAME')
  expect(ctx.badgeSourceBindings.size).toBe(0)
})
