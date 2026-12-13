import { expect, test } from 'bun:test'
import { join } from 'node:path'

import { measureDocumentText, measureTextHeadlessly } from '@open-pencil/core/io/formats/raster'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { FIXTURES } from '@open-pencil/test-support/paths'

import { fontManager } from '#core/text/font/manager'

/** A document holding, in a frame that hugs it, a text with `id` in `family` at 40 px. */
function documentWithText(id: string, family: string): SceneGraph {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG'
  })
  graph.createNodeWithId(id, 'TEXT', frame.id, {
    text: '中文字',
    fontFamily: family,
    fontSize: 40,
    textAutoResize: 'WIDTH_AND_HEIGHT'
  })
  return graph
}

test('lays out again in its font the text of each document, though documents share its id', async () => {
  // A family nothing loaded yet, so both texts are first measured in a stand-in.
  const family = 'Measure Test Han'
  const font = await Bun.file(join(FIXTURES, 'fonts', 'NotoSansSC-Regular.ttf')).arrayBuffer()
  fontManager.setHostFontLoader(async (name) => (name === family ? font : null))
  try {
    await measureTextHeadlessly()
    const first = documentWithText('shared-text', family)
    const second = documentWithText('shared-text', family)
    computeAllLayouts(first)
    computeAllLayouts(second)

    await measureDocumentText(first)
    await measureDocumentText(second)

    // Each Han character is one em wide in the font, so three at 40 px are 120 px.
    expect(expectDefined(first.getNode('shared-text'), 'first text').width).toBe(120)
    expect(expectDefined(second.getNode('shared-text'), 'second text').width).toBe(120)
  } finally {
    fontManager.setHostFontLoader(null)
  }
})
