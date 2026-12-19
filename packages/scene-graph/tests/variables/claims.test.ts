import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import { getLayerOverride, recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { bindingOverrideField } from '@open-pencil/scene-graph/instances/overrides'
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

test('removing a variable clears the bindings instances recorded to it', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const collection = graph.createCollection('Theme')
  const fade = graph.createVariable('Fade', 'FLOAT', collection.id, 0.5)
  const round = graph.createVariable('Round', 'FLOAT', collection.id, 6)
  const card = graph.createNode('COMPONENT', page)
  graph.createNode('RECTANGLE', card.id)
  const instance = expectDefined(graph.createInstance(card.id, page), 'instance')
  const layer = expectDefined(graph.getNode(instance.childIds[0]), 'layer')
  graph.bindVariable(layer.id, 'opacity', fade.id)
  graph.bindVariable(layer.id, 'cornerRadius', round.id)

  graph.removeVariable(fade.id)

  expect(getLayerOverride(graph, layer, bindingOverrideField('opacity'))).toBeNull()
  expect(getLayerOverride(graph, layer, bindingOverrideField('cornerRadius'))).toBe(round.id)

  graph.deleteNode(layer.id)
  graph.syncInstances(card.id)

  expect(graph.getNode(layer.id)?.boundVariables).toEqual({ cornerRadius: round.id })
})
