import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { findComponentPropertyTarget } from '@open-pencil/scene-graph/components'
import { instanceLayerId } from '@open-pencil/scene-graph/instances'

test('component properties follow source identity when instance siblings are reordered', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const component = graph.createNode('COMPONENT', page.id)
  const source = graph.createNode('RECTANGLE', component.id, {
    name: 'Target',
    componentPropertyReferences: [{ propertyId: 'show', field: 'VISIBLE' }]
  })
  graph.createNode('RECTANGLE', component.id, { name: 'Other' })
  const instance = graph.createInstance(component.id, page.id)
  if (!instance) throw new Error('Missing instance')
  instance.childIds = instance.childIds.toReversed()
  expect(findComponentPropertyTarget(graph, instance, 'show')?.node.id).toBe(
    instanceLayerId(instance.id, [source.id])
  )
})
