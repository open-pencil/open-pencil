import { describe, expect, test } from 'bun:test'

import { IORegistry, sketchFormat } from '@open-pencil/core/io'
import { computeAllLayouts } from '@open-pencil/core/layout'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { readSketchArchive, type SketchLayer } from '@open-pencil/sketch'
import { repoPath } from '@open-pencil/test-support/paths'

const bytes = new Uint8Array(
  await Bun.file(repoPath('packages/sketch/tests/fixtures/stacks.sketch')).arrayBuffer()
)
const io = new IORegistry([sketchFormat])

/** The box a layer has, as Sketch saved it or as layout put it. */
const box = (layer: Rect) => [layer.x, layer.y, layer.width, layer.height]

function named(graph: SceneGraph, parentId: string, name: string): SceneNode | undefined {
  return graph.getChildren(parentId).find((node) => node.name === name)
}

/** Every layer under `layers` with the node it became, by name, as each stack's are unique. */
function pairs(graph: SceneGraph, parentId: string, layers: readonly SketchLayer[]) {
  const found: { name: string; layer: SketchLayer; node: SceneNode | undefined }[] = []
  for (const layer of layers) {
    const node = named(graph, parentId, layer.name)
    found.push({ name: layer.name, layer, node })
    if (node && 'layers' in layer)
      for (const inner of pairs(graph, node.id, layer.layers)) found.push(inner)
  }
  return found
}

describe('Sketch stacks', () => {
  test('lay every layer out where Sketch saved it', async () => {
    const { graph } = await io.readDocument({ name: 'stacks.sketch', data: bytes })
    graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph))
    const [page] = readSketchArchive(bytes).pages
    const [canvas] = graph.getPages()
    const laidOut = pairs(graph, canvas.id, page.layers).map(({ name, node }) => [
      name,
      node && box(node)
    ])
    const saved = pairs(graph, canvas.id, page.layers).map(({ name, layer }) => [
      name,
      box(layer.frame)
    ])
    expect(laidOut).toEqual(saved)
  })

  test('become auto layout where auto layout matches them', async () => {
    const { graph } = await io.readDocument({ name: 'stacks.sketch', data: bytes })
    const [canvas] = graph.getPages()
    const modes = Object.fromEntries(
      graph.getChildren(canvas.id).map((node) => [node.name, node.layoutMode])
    )
    expect(modes).toEqual({
      'row-basic': 'HORIZONTAL',
      'column-stretch-end': 'VERTICAL',
      'row-between': 'HORIZONTAL',
      'row-fill': 'HORIZONTAL',
      'row-fit': 'HORIZONTAL',
      // Lines packed at the end while their layers align at the start, which auto layout ties.
      'row-wrap': 'NONE',
      'row-absolute': 'HORIZONTAL',
      'row-wrap-start': 'HORIZONTAL',
      // Auto layout has no space around.
      'row-around': 'NONE',
      'column-centre-end': 'VERTICAL',
      // Auto layout skips a hidden layer rather than keeping its space.
      'row-hidden-kept': 'NONE',
      nested: 'VERTICAL'
    })
  })
})
