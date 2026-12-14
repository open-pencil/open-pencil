import { expect, test } from 'bun:test'

import { linkHeadingDivider, type HeadingDividerContext } from '#pixso/scene/heading-divider.ts'
import { PixsoVariables } from '#pixso/scene/variables.ts'
import type { PixsoLayer } from '#pixso/scene/wire.ts'

import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import { SceneGraph } from '@open-pencil/scene-graph'
import { KAPPA } from '@open-pencil/scene-graph/geometry'

import { canvas, graphOf, guid, layer, solid } from './fixture'
import { labelPlacement } from './plain-label.fixture'

function headingLayer(localID: number, kind: string, raw: RuntimeMessage = {}): PixsoLayer {
  return {
    id: `1:${localID}`,
    parent: undefined,
    position: '',
    kind,
    raw: { guid: { sessionID: 1, localID }, type: kind, ...raw }
  }
}

const root = {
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
function headingPlacement() {
  const graph = new SceneGraph()
  const page = graph.addPage('Headings')
  const node = graph.createNode('FRAME', page.id)
  const master = headingLayer(1, 'SYMBOL', root)
  const placed = headingLayer(2, 'INSTANCE', { ...root, symbolData: { symbolID: master.raw.guid } })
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

const transform = (m02 = 0, m12 = 0) => ({ m00: 1, m01: 0, m02, m10: 0, m11: 1, m12 })
const path = (id: number) => ({ guidPath: { guids: [guid(id)] } })
const shape = (blobIndex: number) => [{ blobIndex, windingRule: 'NONZERO' }]
// The font outline encoder flips Y; describe the fixture in canvas coordinates.
const line = (x: number, y: number) => ({ type: 'L' as const, x, y: -y })
const curve = (x1: number, y1: number, x2: number, y2: number, x: number, y: number) => ({
  type: 'C' as const,
  x1,
  y1: -y1,
  x2,
  y2: -y2,
  x,
  y: -y
})
const arc = 2 * KAPPA
const blobs = [
  {
    bytes: encodePathCommandsBlob([
      { type: 'M', x: 0, y: 0 },
      line(0.25, 0.75),
      line(0.5, 0),
      { type: 'Z' }
    ])
  },
  {
    bytes: encodePathCommandsBlob([
      { type: 'M', x: 0, y: 0 },
      line(100, 0),
      line(100, 1),
      line(0, 1),
      line(0, 0),
      { type: 'Z' }
    ])
  },
  {
    bytes: encodePathCommandsBlob([
      { type: 'M', x: 0, y: -2 },
      curve(0, 2 - arc, 2 - arc, 0, 2, 0),
      line(14, 0),
      curve(14 + arc, 0, 16, 2 - arc, 16, 2),
      line(16, 14),
      curve(16, 14 + arc, 14 + arc, 16, 14, 16),
      line(2, 16),
      curve(2 - arc, 16, 0, 14 + arc, 0, 14),
      line(0, 2),
      { type: 'Z' }
    ])
  }
]
const alias = (variableField: string) => ({
  variableField,
  variableData: {
    dataType: 'ALIAS',
    resolvedDataType: 'FLOAT',
    value: { alias: { guid: guid(21) } }
  }
})
const entries = [
  'STACK_PADDING_LEFT',
  'STACK_PADDING_RIGHT',
  'STACK_PADDING_TOP',
  'STACK_PADDING_BOTTOM',
  'RECTANGLE_TOP_LEFT_CORNER_RADIUS',
  'RECTANGLE_TOP_RIGHT_CORNER_RADIUS',
  'RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS',
  'RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS',
  'CORNER_RADIUS'
].map(alias)
function visibleHeading(extra: RuntimeMessage[] = []) {
  const { source, cache, textClaim } = labelPlacement()
  const header = { x: 100, y: 20 },
    badge = { x: 16, y: 16 }
  const text = {
    fontName: source.fontName,
    fontSize: 14,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    textData: { ...source.textData, characters: 'B', glyphs: cache.textData.glyphs }
  }
  return graphOf(
    [
      canvas,
      layer(20, 'VARIABLE_SET', 1, {
        name: 'Sizes',
        variableSetModes: [{ id: guid(22), name: 'Default' }]
      }),
      layer(21, 'VARIABLE', 1, {
        name: 'Space',
        variableSetID: { guid: guid(20) },
        variableDataValues: {
          entries: [
            { modeID: guid(22), variableData: { dataType: 'FLOAT', value: { floatValue: 2 } } }
          ]
        }
      }),
      layer(23, 'TEXT', 1, {
        name: 'Heading',
        styleType: 'TEXT',
        fontName: source.fontName,
        fontSize: 14
      }),
      layer(2, 'SYMBOL', 1, { ...root, name: 'Heading' }),
      layer(3, 'FRAME', 2, {
        ...root,
        size: header,
        stackMode: 'HORIZONTAL',
        stackPrimarySizing: 'FIXED',
        stackCounterSizing: 'RESIZE_TO_FIT',
        stackSpacing: 2,
        stackCounterAlignItems: 'CENTER',
        variableConsumptionMap: { entries: [alias('STACK_SPACING')] }
      }),
      layer(
        4,
        'RECTANGLE',
        2,
        {
          transform: transform(0, 24),
          size: { x: 100, y: 1 },
          stackChildCounterSizing: 'RESIZE_TO_FIT',
          horizontalConstraint: 'SCALE',
          verticalConstraint: 'SCALE'
        },
        'z'
      ),
      layer(5, 'TEXT', 3, {
        ...text,
        transform: transform(),
        size: source.size,
        inheritTextStyleID: guid(23),
        textData: { ...text.textData, characters: 'A' }
      }),
      layer(
        6,
        'FRAME',
        3,
        {
          transform: transform(32, 2),
          size: badge,
          visible: false,
          stackMode: 'HORIZONTAL',
          stackPrimarySizing: 'RESIZE_TO_FIT',
          stackCounterSizing: 'RESIZE_TO_FIT',
          stackSpacing: 0,
          stackCounterSpacing: 0,
          stackWrap: 'NO_WRAP',
          frameMaskDisabled: true,
          autoLayoutItemReverseDraw: false,
          stackPrimaryAlignItems: 'CENTER',
          stackCounterAlignItems: 'CENTER',
          stackPaddingLeft: 2,
          stackPaddingRight: 2,
          stackPaddingTop: 2,
          stackPaddingBottom: 2,
          rectangleCornerRadiiIndependent: true,
          rectangleTopLeftCornerRadius: 2,
          rectangleTopRightCornerRadius: 2,
          rectangleBottomLeftCornerRadius: 2,
          rectangleBottomRightCornerRadius: 2,
          fillPaints: [solid],
          fillGeometry: shape(2),
          variableConsumptionMap: { entries: [...entries, ...extra] }
        },
        'z'
      ),
      layer(7, 'TEXT', 6, { ...text, size: { x: 12, y: 12 }, transform: transform(2, 2) }),
      layer(8, 'INSTANCE', 1, {
        ...root,
        name: 'Heading',
        symbolData: {
          symbolID: guid(2),
          symbolOverrides: [
            { ...path(2), size: root.size },
            { ...path(5), textData: textClaim },
            { ...path(6), visible: true }
          ]
        },
        derivedSymbolData: [
          { ...path(3), size: header },
          { ...path(4), fillGeometry: shape(1) },
          { ...cache, ...path(5) },
          { ...path(6), size: badge, transform: transform(42, 2), fillGeometry: shape(2) },
          path(7)
        ]
      }),
      layer(9, 'FRAME', 1, { variableConsumptionMap: { entries: [alias('WIDTH')] } })
    ],
    blobs,
    { recovery: { headingDivider: true } }
  )
}

test('only the committed badge plan accounts for the complete corner binding map', () => {
  const { graph, nodeIds, diagnostics } = visibleHeading()
  expect(graph.getNode(nodeIds.get('0:8') ?? '')?.type).toBe('INSTANCE')
  const [space] = graph.variables.values()
  const bindings = {
    paddingLeft: space.id,
    paddingRight: space.id,
    paddingTop: space.id,
    paddingBottom: space.id,
    topLeftRadius: space.id,
    topRightRadius: space.id,
    bottomLeftRadius: space.id,
    bottomRightRadius: space.id
  }
  expect(graph.getNode(nodeIds.get('0:6') ?? '')?.boundVariables).toEqual(bindings)
  const [row] = graph.getChildren(nodeIds.get('0:8') ?? '')
  expect(graph.getChildren(row.id)[1].boundVariables).toEqual(bindings)
  expect(diagnostics).toContainEqual({ kind: 'variable-bindings', count: 1, examples: ['0:9'] })
  expect(visibleHeading([alias('WIDTH')]).diagnostics).toContainEqual({
    kind: 'variable-bindings',
    count: 2,
    examples: ['0:6', '0:9']
  })
})
