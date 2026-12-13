import { afterEach, expect, test } from 'bun:test'
import { join } from 'node:path'

import {
  measureDocumentText,
  measureTextHeadlessly,
  stopMeasuringTextHeadlessly
} from '@open-pencil/core/io/formats/raster'
import { createSVGNodesFromImport, prepareSVGImport } from '@open-pencil/core/io/formats/svg'
import { computeAllLayouts, getTextMeasurer } from '@open-pencil/core/layout'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { FIXTURES } from '@open-pencil/test-support/paths'

import { fontManager } from '#core/text/font/manager'

/**
 * Answers for `family` alone, with a face whose Han characters are each one em wide. Each test
 * names a family of its own, which nothing loaded yet, so its text is first measured in a stand-in.
 */
async function serveFamily(family: string): Promise<void> {
  const font = await Bun.file(join(FIXTURES, 'fonts', 'NotoSansSC-Regular.ttf')).arrayBuffer()
  fontManager.setHostFontLoader(async (name) => (name === family ? font : null))
}

afterEach(async () => {
  await stopMeasuringTextHeadlessly()
  fontManager.setHostFontLoader(null)
})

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
  const family = 'Measure Test Han'
  await serveFamily(family)
  await measureTextHeadlessly()
  const first = documentWithText('shared-text', family)
  const second = documentWithText('shared-text', family)
  computeAllLayouts(first)
  computeAllLayouts(second)

  await measureDocumentText(first)
  await measureDocumentText(second)

  // Three Han characters at 40 px are 120 px in the font.
  expect(expectDefined(first.getNode('shared-text'), 'first text').width).toBe(120)
  expect(expectDefined(second.getNode('shared-text'), 'second text').width).toBe(120)
})

test('lays out again in its font the text an SVG brings before its fonts load', async () => {
  const family = 'Measure Test SVG Han'
  await serveFamily(family)
  await measureTextHeadlessly()
  const graph = new SceneGraph()
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><text x="0" y="40" font-family="${family}" font-size="40">中文字</text></svg>`
  // As a document read from an SVG file is built, with its fonts loaded only afterwards.
  createSVGNodesFromImport(
    graph,
    graph.getPages()[0].id,
    expectDefined(prepareSVGImport(svg), 'the SVG')
  )

  await measureDocumentText(graph)

  const text = expectDefined(
    [...graph.getAllNodes()].find((node) => node.type === 'TEXT'),
    'the SVG text'
  )
  expect(text.width).toBe(120)
})

test('estimates text again once its measurers are taken out', async () => {
  await measureTextHeadlessly()
  expect(getTextMeasurer()).not.toBeNull()

  await stopMeasuringTextHeadlessly()

  expect(getTextMeasurer()).toBeNull()
})
