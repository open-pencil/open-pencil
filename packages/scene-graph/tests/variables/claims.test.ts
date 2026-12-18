import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import {
  STROKE_WEIGHT_SIDES,
  independentStrokeWeightChanges
} from '@open-pencil/scene-graph/strokes'
import { applySidesApart } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

test('an instance with its own stroke weight keeps it on the sides it sets apart', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, {
    width: 100,
    height: 100,
    strokes: [{ ...colorToFill({ r: 0, g: 0, b: 0, a: 1 }), weight: 1, align: 'INSIDE' }],
    strokeWeight: 1
  })
  const instance = expectDefined(graph.createInstance(component.id, page), 'instance')
  graph.updateNode(instance.id, { strokeWeight: 3 })
  recordInstanceOverride(graph, instance.id, ['strokeWeight'])

  const current = expectDefined(graph.getNode(instance.id), 'instance')
  const changes = { ...independentStrokeWeightChanges(current), borderTopWeight: 4 }
  applySidesApart(graph, current, changes, STROKE_WEIGHT_SIDES, 'borderTopWeight')
  graph.syncInstances(component.id)

  const synced = expectDefined(graph.getNode(instance.id), 'instance')
  expect([
    synced.borderTopWeight,
    synced.borderRightWeight,
    synced.borderBottomWeight,
    synced.borderLeftWeight
  ]).toEqual([4, 3, 3, 3])
})
