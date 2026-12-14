import { expect, test } from 'bun:test'

import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'

import { canvas, graphOf, guid, layer, size } from './fixture'

const face = { family: 'Placed', style: 'Regular' }
const meta = (family: string, fontWeight = 400) => [
  { key: { family, style: 'Regular' }, fontWeight, fontStyle: 'NORMAL' }
]
const ink = (tip: number, width = 0.5) => ({
  bytes: encodePathCommandsBlob([
    { type: 'M', x: 0, y: 0 },
    { type: 'L', x: tip, y: 0.75 },
    { type: 'L', x: width, y: 0 },
    { type: 'Z' }
  ])
})
const glyph = (firstCharacter: number, blobIndex: number, x: number) => ({
  firstCharacter,
  blobIndex,
  position: { x, y: 15 },
  advance: 0.5,
  fontSize: 16
})
const first = glyph(0, 0, 0)
const unknown = glyph(0, 2, 0)
const next = glyph(1, 1, 8)
const placed = glyph(1, 1, 9)

function copy(base: RuntimeMessage = {}, cache: RuntimeMessage = {}, extra: RuntimeMessage[] = []) {
  const { graph, nodeIds, diagnostics } = graphOf(
    [
      canvas,
      layer(2, 'SYMBOL', 1, { size }),
      layer(3, 'TEXT', 2, {
        size,
        fontSize: 16,
        fontName: face,
        textData: {
          characters: 'AB',
          fontMetaData: meta('Authored'),
          glyphs: [first, next],
          ...base
        }
      }),
      layer(4, 'INSTANCE', 1, {
        size,
        symbolData: { symbolID: guid(2) },
        derivedSymbolData: [
          {
            guidPath: { guids: [guid(3)] },
            textData: {
              characters: '',
              fontMetaData: meta('Placed'),
              glyphs: [unknown, placed],
              ...cache
            }
          }
        ]
      }),
      ...extra
    ],
    [ink(0.1), ink(0.2), ink(0.3), ink(0.3, 0.6)]
  )
  const [label] = graph.getChildren(nodeIds.get('0:4') ?? '')
  const master = graph.getNode(nodeIds.get('0:3') ?? '')
  return { graph, label, master, diagnostics }
}

test('one unknown placed outline can fall back to its own authored ink without losing the rest of the run', () => {
  const { graph, label, master, diagnostics } = copy()
  expect(label.text).toBe('AB')
  const run = label.derivedTextGlyphs
  expect(run?.map((g) => g.x)).toEqual([0, 9])
  expect(run?.[0].commandsBlob).toBe(master?.derivedTextGlyphs?.[0].commandsBlob)
  expect(master?.derivedTextGlyphs?.[1].x).toBe(8)
  expect(diagnostics).toContainEqual(
    expect.objectContaining({ kind: 'text-glyph-authored-fallback', count: 1 })
  )
  graph.updateNode(label.id, { text: 'XY' })
  expect(label.derivedTextGlyphs).toBeNull()
})

test('does not trust an anonymous outline, another letter, or incompatible authored metrics', () => {
  const known = layer(5, 'TEXT', 1, { textData: { characters: 'X', glyphs: [unknown] } })
  expect(copy({}, {}, [known]).label.derivedTextGlyphs).toBeNull()
  for (const base of [
    { isDirty: true },
    { characterStyleIDs: [1, 0] },
    { fontMetaData: meta('Authored', 700) },
    { glyphs: [{ ...first, advance: 0.6 }, next] },
    { glyphs: [glyph(0, 0, 1), next] },
    { glyphs: [{ ...first, fontSize: 18 }, next] },
    { glyphs: [first] },
    { glyphs: [first, glyph(0, 1, 8)] }
  ] as RuntimeMessage[])
    expect(copy(base).label.derivedTextGlyphs).toBeNull()
  for (const cache of [
    { fontMetaData: meta('Unrelated') },
    { glyphs: [glyph(0, 3, 0), placed] },
    { glyphs: [unknown, glyph(1, 2, 8)] },
    { glyphs: [unknown, glyph(1, 0, 8)] },
    { isDirty: true }
  ] as RuntimeMessage[])
    expect(copy({}, cache).label.derivedTextGlyphs).toBeNull()
})
