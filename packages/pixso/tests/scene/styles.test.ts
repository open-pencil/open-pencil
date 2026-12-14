import { expect, test } from 'bun:test'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import { getSharedStyles } from '@open-pencil/scene-graph/shared-styles'

import { canvas, graphOf, guid, layer, size, solid } from './fixture'

const hidden = layer(10, 'CANVAS', 0, { internalOnly: true }, 'z')
const blue = { ...solid, color: { r: 0, g: 0, b: 255, a: 255 } }
const brand = layer(11, 'RECTANGLE', 10, { styleType: 'FILL', name: 'Ink', fillPaints: [solid] })
const accent = layer(12, 'RECTANGLE', 10, { styleType: 'FILL', name: 'Ink', fillPaints: [blue] })
const label = layer(13, 'TEXT', 10, { styleType: 'TEXT', name: 'Label', fontSize: 18 })

test('unknown shadow enum values are invalid, not a supported partial blend loss', () => {
  const shadow = { type: 'DROP_SHADOW', color: solid.color, offset: { x: 1, y: 2 }, radius: 4 }
  const { diagnostics } = graphOf([
    canvas,
    layer(2, 'FRAME', 1, { effects: [{ ...shadow, blendMode: 999 }] }),
    layer(3, 'FRAME', 1, { effects: [{ ...shadow, blendMode: 'MULTIPLY' }] }),
    layer(4, 'FRAME', 1, { effects: [{ ...shadow, blendMode: 'UNKNOWN' }] })
  ])
  expect(diagnostics).toContainEqual({ kind: 'invalid-shadow', count: 2, examples: ['0:2', '0:4'] })
  expect(diagnostics).toContainEqual({ kind: 'effect-blend-mode', count: 1, examples: ['0:3'] })
})

test('styles link by verified identity and kind, not name or the saved color alone', () => {
  const effects = [{ type: 'DROP_SHADOW', color: solid.color, offset: { x: 1, y: 2 }, radius: 4 }]
  const layoutGrids = [{ type: 'MIN', pattern: 'COLUMNS', axis: 'X', sectionSize: 8 }]
  const paint = { fillPaints: [solid], inheritFillStyleID: guid(11) }
  const inputs = [
    canvas,
    layer(2, 'FRAME', 1, {
      ...paint,
      strokePaints: [solid],
      strokeWeight: 3,
      inheritStrokeStyleID: guid(11),
      effects,
      inheritEffectStyleID: guid(14),
      layoutGrids,
      inheritGridStyleID: guid(15)
    }),
    layer(3, 'TEXT', 1, { inheritTextStyleID: guid(13), textData: { characters: 'Text' } }),
    layer(4, 'TEXT', 1, {
      inheritTextStyleID: guid(13),
      isOverrideOverTextStyle: true,
      fontSize: 13
    }),
    layer(5, 'RECTANGLE', 1, { ...paint, fillPaints: [] }),
    layer(6, 'RECTANGLE', 1, { ...paint, inheritFillStyleID: guid(13) }),
    layer(7, 'RECTANGLE', 1, { ...paint, inheritFillStyleID: guid(12) }),
    layer(8, 'RECTANGLE', 1, { ...paint, inheritFillStyleID: guid(99) }),
    layer(9, 'RECTANGLE', 1, { ...paint, inheritFillStyleID: guid(16) }),
    hidden,
    brand,
    accent,
    label,
    layer(14, 'RECTANGLE', 10, { styleType: 'EFFECT', effects }),
    layer(15, 'FRAME', 10, { styleType: 'GRID', layoutGrids }),
    layer(16, 'RECTANGLE', 10, { styleType: 'FILL', phase: 'DELETED', fillPaints: [solid] })
  ]
  const before = structuredClone(inputs)
  const { graph, nodeIds } = graphOf(inputs)
  const node = (n: number) => graph.getNode(nodeIds.get(`0:${n}`) ?? '')
  expect(getSharedStyles(graph, 'fill')).toHaveLength(2)
  expect(node(11)).toMatchObject({ internalOnly: true, sharedStyleType: 'FILL' })
  expect(node(11)?.source.id).toBeTruthy()
  expect(node(11)?.source.id).not.toBe(node(12)?.source.id)
  expect(node(2)).toMatchObject({
    fillStyleId: node(11)?.source.id,
    strokeStyleId: node(11)?.source.id,
    effectStyleId: node(14)?.source.id,
    gridStyleId: node(15)?.source.id
  })
  expect(node(3)).toMatchObject({ textStyleId: node(13)?.source.id, fontSize: 18 })
  expect(node(4)).toMatchObject({ textStyleId: null, fontSize: 13 })
  for (const n of [5, 6, 7, 8, 9]) expect(node(n)?.fillStyleId).toBeNull()
  expect(node(5)?.fills).toEqual([])
  expect(inputs).toEqual(before)
})

test('reports a malformed gradient stop even when a sibling can be read', () => {
  const { graph, nodeIds, diagnostics } = graphOf([
    canvas,
    layer(2, 'RECTANGLE', 1, {
      fillPaints: [
        {
          type: 'GRADIENT_LINEAR',
          stops: [{ color: solid.color }, { color: blue.color, position: 1 }]
        }
      ]
    })
  ])
  const box = graph.getNode(nodeIds.get('0:2') ?? '')
  expect(box?.fills[0]?.gradientStops).toEqual([{ color: { r: 0, g: 0, b: 1, a: 1 }, position: 1 }])
  expect(diagnostics).toContainEqual(
    expect.objectContaining({ kind: 'invalid-gradient-stop', count: 1 })
  )
})

test('reports a missing fill style in a text range without dropping other fields', () => {
  const { graph, nodeIds, diagnostics } = graphOf([
    canvas,
    layer(2, 'TEXT', 1, {
      textData: {
        characters: 'abc',
        characterStyleIDs: [1, 2, 3],
        styleOverrideTable: [
          { styleID: 1, fontSize: 20, inheritFillStyleID: guid(99) },
          { styleID: 2, fontSize: 21, inheritFillStyleID: guid(99), fillPaints: [solid] },
          { styleID: 3, fontSize: 22, inheritFillStyleID: guid(0) }
        ]
      }
    })
  ])
  const text = graph.getNode(nodeIds.get('0:2') ?? '')
  expect(text?.styleRuns.map(({ style }) => style.fontSize)).toEqual([20, 21, 22])
  expect(diagnostics).toContainEqual(
    expect.objectContaining({ kind: 'unresolved-text-fill-style', count: 1 })
  )
})

test('placed styles replace the inherited identity; a literal, clear or sentinel detaches it', () => {
  const copy = (n: number, patch: RuntimeMessage) =>
    layer(n, 'INSTANCE', 1, {
      size,
      symbolData: {
        symbolID: guid(2),
        symbolOverrides: [{ guidPath: { guids: [guid(3)] }, ...patch }]
      }
    })
  const { graph, nodeIds } = graphOf([
    canvas,
    hidden,
    brand,
    accent,
    label,
    layer(2, 'SYMBOL', 1, { size }),
    layer(3, 'TEXT', 2, {
      size,
      fillPaints: [solid],
      inheritFillStyleID: guid(11),
      inheritTextStyleID: guid(13)
    }),
    copy(4, { inheritFillStyleID: guid(12) }),
    copy(5, { fillPaints: [solid] }),
    copy(6, { inheritFillStyleID: guid(12), fillPaints: [] }),
    copy(7, { inheritFillStyleID: guid(0) }),
    copy(8, { fontSize: 12 }),
    copy(9, { inheritTextStyleID: guid(0) })
  ])
  const key = (n: number) => nodeIds.get(`0:${n}`) ?? ''
  const child = (n: number) => graph.getChildren(key(n))[0]
  expect(child(2).fillStyleId).toBeTruthy()
  expect(child(4).fillStyleId).toBe(graph.getNode(key(12))?.source.id ?? '')
  expect(child(4).fills[0].color.b).toBe(1)
  for (const n of [5, 6, 7]) expect(child(n).fillStyleId).toBeNull()
  expect(child(6).fills).toEqual([])
  expect(child(8)).toMatchObject({ fontSize: 12, textStyleId: null })
  expect(child(9).textStyleId).toBeNull()
})
