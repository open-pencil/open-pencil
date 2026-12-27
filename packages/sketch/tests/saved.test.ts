import { describe, expect, test } from 'bun:test'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { parseSketchFile, readSketchArchive } from '@open-pencil/sketch'
import { expectDefined } from '@open-pencil/test-support/assert'
import { repoPath } from '@open-pencil/test-support/paths'

import { savedSource } from './helpers/saved'

const saved = new Uint8Array(
  await Bun.file(repoPath('packages/sketch/tests/fixtures/saved.sketch')).arrayBuffer()
)

/** What a page shows, layer by layer, with styles and variables by name rather than ID. */
function outline(graph: SceneGraph) {
  const variable = (id: string) => graph.variables.get(id)?.name
  const layers = (parentId: string): unknown[] =>
    graph.getChildren(parentId).map((node) => ({
      type: node.type,
      name: node.name,
      box: [node.x, node.y, node.width, node.height],
      clipsContent: node.clipsContent,
      fills: node.fills,
      text: node.text,
      fontFamily: node.fontFamily,
      runs: node.styleRuns.map((run) => ({
        ...run,
        style: {
          ...run.style,
          boundVariables: Object.values(run.style.boundVariables ?? {}).map(variable)
        }
      })),
      bound: Object.entries(node.boundVariables).map(([field, id]) => [field, variable(id)]),
      fillStyle: node.fillStyleId && graph.getSharedStyleNode(node.fillStyleId, 'FILL')?.name,
      textStyle: node.textStyleId && graph.getSharedStyleNode(node.textStyleId, 'TEXT')?.name,
      component: node.componentId && graph.getNode(node.componentId)?.name,
      children: layers(node.id)
    }))
  return layers(graph.getPages()[0].id)
}

describe('a document as Sketch saves it', () => {
  test('is file format 182, as Sketch 2025 writes', () => {
    expect(readSketchArchive(saved).meta.version).toBe(182)
  })

  test('reads as the format 146 document Sketch saved it from', () => {
    const fromSketch = parseSketchFile(saved)
    const source = parseSketchFile(savedSource())
    expect(Object.fromEntries(fromSketch.skipped)).toEqual({})
    expect(outline(fromSketch.graph)).toEqual(outline(source.graph))
  })

  test('keeps the symbol, its instance’s overrides, the shared styles, and the swatch', () => {
    const { graph } = parseSketchFile(saved)
    const [symbol, screen] = graph.getChildren(graph.getPages()[0].id)
    const [card, , title, buy] = graph.getChildren(screen.id)
    const [background, label] = graph.getChildren(buy.id)
    expect([symbol.type, screen.type, buy.type]).toEqual(['COMPONENT', 'FRAME', 'INSTANCE'])
    expect(label.text).toBe('Buy')
    expect(background.fills[0].color).toMatchObject({ r: 0, g: 0.6, b: 0.3 })
    expect(graph.getSharedStyleNode(expectDefined(card.fillStyleId), 'FILL')?.name).toBe(
      'Surfaces/Card'
    )
    expect(graph.getSharedStyleNode(expectDefined(title.textStyleId), 'TEXT')?.name).toBe('Title')
    const [swatchRun] = title.styleRuns
    expect(graph.variables.get(swatchRun.style.boundVariables?.['fills/0/color'] ?? '')?.name).toBe(
      'Brand'
    )
  })
})
