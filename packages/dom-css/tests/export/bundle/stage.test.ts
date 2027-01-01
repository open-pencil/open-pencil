import { expect, test } from 'bun:test'

import { stageBounds, stagedNodes } from '#dom-css/export/bundle/stage'
import { sceneNodeToDesignDocument } from '#dom-css/export/projection'

import { SceneGraph } from '@open-pencil/scene-graph'

test('a spaced text its column stretched keeps room for the spacing that ends its lines', () => {
  const graph = new SceneGraph()
  const column = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 100,
    height: 40,
    layoutMode: 'VERTICAL'
  })
  const text = graph.createNode('TEXT', column.id, {
    text: 'Spaced',
    width: 100,
    height: 20,
    textAutoResize: 'HEIGHT',
    layoutAlignSelf: 'STRETCH',
    letterSpacing: { value: 2, unit: 'PIXELS' }
  })
  const document = sceneNodeToDesignDocument(graph, text.id)
  const [staged] = stagedNodes(document, stageBounds(document))
  if (staged?.type !== 'element') throw new Error('Expected an element')
  expect(staged.inlineStyle?.width).toBe('calc(100px + 2px)')
})
