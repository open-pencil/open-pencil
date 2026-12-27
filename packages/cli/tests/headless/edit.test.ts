import { expect, test } from 'bun:test'
import { join } from 'node:path'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { measureTextHeadlessly } from '@open-pencil/core/io/formats/raster'
import { getTextMeasurer } from '@open-pencil/core/layout'
import { fontManager } from '@open-pencil/core/text'
import { SceneGraph } from '@open-pencil/scene-graph'
import { FIXTURES } from '@open-pencil/test-support/paths'

import { editDocument } from '#cli/headless'

test('sizes the text an edit writes in the fonts its characters load after it', async () => {
  // A family nothing loaded yet, as a script's new characters need a web font fetched again.
  const family = 'Edit Test Han'
  const font = await Bun.file(join(FIXTURES, 'fonts', 'NotoSansSC-Regular.ttf')).arrayBuffer()
  fontManager.setHostFontLoader(async (name) => (name === family ? font : null))
  try {
    await measureTextHeadlessly()
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const id = await editDocument(
      graph,
      () =>
        graph.createNode('TEXT', pageId, {
          text: '中文字',
          fontFamily: family,
          fontSize: 40,
          textAutoResize: 'WIDTH_AND_HEIGHT'
        }).id
    )
    const node = graph.getNode(id)
    if (!node) throw new Error('Expected the text')
    const measured = getTextMeasurer()?.(node)
    if (!measured) throw new Error('Expected the text measured in its font')
    // Each Han character is one em wide in the font, so three at 40 px are 120 px; a stand-in
    // measures them otherwise.
    expect(node.width).toBe(120)
    expect(node.width).toBe(measured.width)
    expect(node.height).toBe(measured.height)
  } finally {
    fontManager.setHostFontLoader(null)
  }
})

test('brings instances in line with the components an edit changes, without a read', async () => {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const component = figma.createComponent()
  const shape = figma.createRectangle()
  component.appendChild(shape)
  const instance = component.createInstance()
  const copyId = graph.getNode(instance.id)?.childIds[0] ?? ''
  const green = { r: 0, g: 1, b: 0, a: 1 }

  await editDocument(graph, () => {
    shape.fills = [{ type: 'SOLID', color: { r: 0, g: 1, b: 0 } }]
  })

  expect(graph.getNode(copyId)?.fills[0].color).toEqual(green)
})
