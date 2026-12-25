import { expect, test } from 'bun:test'

import { createAPI } from '#core-tests/helpers/figma-api'

import { registerTestFont } from '@open-pencil/test-support/fonts/bundled'

import { ReadOnlyLibraryDefinitionError } from '#core/editor/capabilities'
import { graphOf } from '#core/figma-api/graph'

test('a library style a document only uses refuses every edit', async () => {
  await registerTestFont('Inter')
  const api = createAPI()
  const paint = api.createPaintStyle()
  const text = api.createTextStyle()
  const effect = api.createEffectStyle()
  const grid = api.createGridStyle()
  const graph = graphOf(api)
  const nodes = [...graph.getAllNodes()].filter((node) => node.sharedStyleType !== null)
  expect(nodes).toHaveLength(4)
  for (const node of nodes)
    graph.updateNode(node.id, {
      librarySource: {
        identity: { libraryId: 'design-system', assetKey: node.id, revisionId: 'r1' },
        sourceNodeId: 'source',
        readOnly: true
      }
    })
  const edits = [
    () => (paint.name = 'Mine'),
    () => (paint.description = 'Mine'),
    () => (paint.paints = []),
    () => (text.fontSize = 40),
    () => (effect.effects = []),
    () => (grid.layoutGrids = []),
    () => paint.setPluginData('key', 'value'),
    () => paint.setSharedPluginData('tokens', 'key', 'value'),
    () => paint.remove()
  ]
  for (const edit of edits) expect(edit).toThrow(ReadOnlyLibraryDefinitionError)
})
