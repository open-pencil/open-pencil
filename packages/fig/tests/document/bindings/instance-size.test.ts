import { expect, test } from 'bun:test'

import { applyDocumentLayoutBindings } from '#fig/document/bindings/layout'

import { SceneGraph } from '@open-pencil/scene-graph'
import { instanceLayerId, setLayerOverride } from '@open-pencil/scene-graph/instances'

test('a bound child keeps the size its instance overrides when a bound parent resizes it', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const collection = graph.createCollection('Sizes')
  const frameWidth = graph.createVariable('Frame width', 'FLOAT', collection.id, 64)
  const barWidth = graph.createVariable('Bar width', 'FLOAT', collection.id, 20)
  const instance = graph.createNode('INSTANCE', page, { width: 100, height: 10 })
  // The instance's copies, named by their paths.
  const frame = graph.createNode(
    'FRAME',
    instance.id,
    { width: 40, height: 10, boundVariables: { width: frameWidth.id } },
    instanceLayerId(instance.id, ['1:1'])
  )
  const bar = graph.createNode(
    'RECTANGLE',
    frame.id,
    {
      x: 10,
      width: 44,
      height: 10,
      horizontalConstraint: 'STRETCH',
      boundVariables: { width: barWidth.id }
    },
    instanceLayerId(instance.id, ['1:2'])
  )
  setLayerOverride(graph, bar, 'width', 44)

  applyDocumentLayoutBindings(graph, { sizes: new Set(), placements: new Set() }, [
    instance,
    frame,
    bar
  ])

  expect(frame.width).toBe(64)
  expect(bar.width).toBe(44)
})
