import { afterEach, expect, test } from 'bun:test'

import { disposeEditors, openEditor } from '#core-tests/helpers/open-editor'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import {
  createSpecNode,
  parseSpecBlock,
  redrawSpecTokens,
  renderSpecMarkdown,
  replaceSpecBlocks
} from '@open-pencil/core/specs'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

afterEach(disposeEditors)

interface SpecScene {
  graph: SceneGraph
  spec: SceneNode
  collectionId: string
}

async function specScene(markdown: string): Promise<SpecScene> {
  const editor = openEditor()
  const { graph } = editor
  const collection = graph.createCollection('Colors')
  graph.createVariable('color/primary', 'COLOR', collection.id, { r: 0, g: 0, b: 1, a: 1 })
  const spec = createSpecNode(graph, editor.state.currentPageId)
  await renderSpecMarkdown(graph, spec.id, markdown)
  return { graph, spec, collectionId: collection.id }
}

const TABLE = '::tokens{collection="Colors"}\n::\n'
const CODE = '```js\nlet a = 1\n```\n'

const REDRAWS: {
  name: string
  markdown: string
  layer: (scene: SpecScene) => SceneNode
  redraw: (scene: SpecScene) => Promise<unknown>
}[] = [
  {
    name: 'drawing a token table again',
    markdown: TABLE,
    layer: ({ graph, spec }) => graph.getChildren(graph.getChildren(spec.id)[0].id)[1],
    redraw: ({ graph, spec, collectionId }) => {
      graph.createMode(collectionId, 'Dark')
      return redrawSpecTokens(graph, [spec])
    }
  },
  {
    name: 'turning a token table back into its Markdown',
    markdown: TABLE,
    layer: ({ graph, spec }) => graph.getChildren(graph.getChildren(spec.id)[0].id)[1],
    redraw: ({ graph, spec, collectionId }) => {
      graph.removeCollection(collectionId)
      return redrawSpecTokens(graph, [spec])
    }
  },
  {
    name: 'writing Markdown without the block',
    markdown: CODE,
    layer: ({ graph, spec }) => graph.getChildren(spec.id)[0],
    redraw: ({ graph, spec }) => renderSpecMarkdown(graph, spec.id, 'Text.\n')
  },
  {
    name: 'replacing the block',
    markdown: CODE,
    layer: ({ graph, spec }) => graph.getChildren(spec.id)[0],
    redraw: async ({ graph, spec }) => {
      const text = await parseSpecBlock('Text.')
      return replaceSpecBlocks(graph, spec.id, [{ id: spec.childIds[0] }], [text])
    }
  }
]

test.each(REDRAWS)(
  '$name keeps the main component its instances use',
  async ({ markdown, layer, redraw }) => {
    const scene = await specScene(markdown)
    const { graph, spec } = scene
    const figma = new FigmaAPI(graph)
    const main = figma.createComponentFromNode(expectDefined(figma.getNodeById(layer(scene).id))).id
    const use = expectDefined(graph.createInstance(main, expectDefined(spec.parentId)))

    await redraw(scene)

    expect(graph.getNode(main)?.deletedFrom).toContain(spec.id)
    expect(use.componentId).toBe(main)
  }
)
