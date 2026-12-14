import { expect, test } from 'bun:test'

import { dualLabelSwatch } from '#pixso/scene/dual-label-swatch.ts'

import { SceneGraph } from '@open-pencil/scene-graph'

function swatchPlacement() {
  const graph = new SceneGraph()
  const page = graph.addPage('Swatches')
  const master = graph.createNode('COMPONENT', page.id)
  const placed = graph.createNode('FRAME', page.id)
  const pairs = (['TEXT', 'RECTANGLE', 'TEXT'] as const).map((type) => ({
    raw: { type },
    source: graph.createNode(type, master.id),
    copy: graph.createNode(type, placed.id)
  }))
  const base = { type: 'SYMBOL', guid: { sessionID: 1, localID: 1 } }
  const raw = { type: 'INSTANCE', stackMode: 'VERTICAL', symbolData: { symbolID: base.guid } }
  return { raw, base, master, placed, pairs }
}

test('reports preview losses before layout rejection, excluding only the local text proof', () => {
  const { raw, base, master, placed, pairs } = swatchPlacement()
  const resolve = () => undefined
  const preview = new Set(['text-glyphs-local-proof', 'stroke-paint', 'fill-paint'])
  expect(dualLabelSwatch(raw, base, master, placed, pairs, [], preview, resolve, resolve)).toBe(
    'preview:fill-paint,stroke-paint'
  )
  const localGlyphs = new Set(['text-glyphs-local-proof'])
  expect(dualLabelSwatch(raw, base, master, placed, pairs, [], localGlyphs, resolve, resolve)).toBe(
    'root-layout'
  )
})
