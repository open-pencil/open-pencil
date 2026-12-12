import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { hasInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import { adjustLayerForNewBinding } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

function boundLayer(props: Partial<SceneNode>, field: string) {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const size = graph.createVariable('Size', 'FLOAT', collection.id, 7)
  const layer = graph.createNode('FRAME', graph.getPages()[0].id, props)
  graph.bindVariable(layer.id, field, size.id)
  adjustLayerForNewBinding(graph, layer.id, field)
  return { graph, layer }
}

const UNIFORM_STROKE = { strokeWeight: 2, borderTopWeight: 0, borderRightWeight: 0 }
const SIDES_APART = {
  strokeWeight: 1,
  independentStrokeWeights: true,
  borderTopWeight: 1,
  borderRightWeight: 2,
  borderBottomWeight: 3,
  borderLeftWeight: 4
}

const sideWeights = (node: SceneNode) => [
  node.borderTopWeight,
  node.borderRightWeight,
  node.borderBottomWeight,
  node.borderLeftWeight
]

// Figma desktop 126, through `setBoundVariable`.
describe('binding a corner or a stroke side draws them apart, as Figma does', () => {
  test('a corner bound on uniform corners keeps the others at the radius', () => {
    const { layer } = boundLayer({ cornerRadius: 5 }, 'topLeftRadius')
    expect(layer).toMatchObject({
      independentCorners: true,
      topRightRadius: 5,
      bottomLeftRadius: 5
    })
  })

  test('a stroke side bound on uniform strokes keeps the others at the weight', () => {
    const { layer } = boundLayer(UNIFORM_STROKE, 'borderTopWeight')
    expect(layer.independentStrokeWeights).toBe(true)
    expect(sideWeights(layer)).toEqual([2, 2, 2, 2])
  })

  test('a stroke weight bound on sides apart gives every side that weight', () => {
    const { layer } = boundLayer(SIDES_APART, 'strokeWeight')
    expect(layer.independentStrokeWeights).toBe(false)
  })

  test('a padding side bound changes nothing else', () => {
    const padding = { paddingLeft: 10, paddingRight: 10, paddingTop: 10, paddingBottom: 10 }
    const { layer } = boundLayer({ layoutMode: 'HORIZONTAL', ...padding }, 'paddingLeft')
    expect(layer).toMatchObject(padding)
  })

  test('a stroke side bound inside an instance records the sides as its override', () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Sizes')
    const size = graph.createVariable('Size', 'FLOAT', collection.id, 7)
    const page = graph.getPages()[0].id
    const component = graph.createNode('COMPONENT', page, {})
    graph.createNode('FRAME', component.id, UNIFORM_STROKE)
    const instance = expectDefined(graph.createInstance(component.id, page), 'instance')
    const copy = expectDefined(graph.getNode(instance.childIds[0]), 'copy')
    graph.bindVariable(copy.id, 'borderTopWeight', size.id)
    adjustLayerForNewBinding(graph, copy.id, 'borderTopWeight')
    const overrides = instance.instanceOverrides
    expect(hasInstanceOverride(overrides, instance.id, copy.id, 'independentStrokeWeights')).toBe(
      true
    )
  })
})
