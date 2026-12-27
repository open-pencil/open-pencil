import { expectDefined } from '#test-support/assert'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { rescaleNodeTree } from '@open-pencil/scene-graph/scaling'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'

const PLACED = 'Placed'

/** The two texts of `liveScaledTexts`' placed instance in `graph`, the unbound one first. */
export function placedScaledTexts(graph: SceneGraph): { plain: SceneNode; bound: SceneNode } {
  const placed = expectDefined(
    [...graph.nodes.values()].find((node) => node.type === 'INSTANCE' && node.name === PLACED),
    'placed instance'
  )
  const nested = expectDefined(graph.getChildren(placed.id).at(0), 'nested instance')
  const [plain, bound] = graph.getChildren(nested.id)
  return { plain: expectDefined(plain, 'plain text'), bound: expectDefined(bound, 'bound text') }
}

/**
 * Two texts of size 20 in a component, the second bound to a variable of 20, an instance of it
 * rescaled `inner` in a second component, and an instance of that one rescaled `outer` on the
 * page. Rescaling keeps the scales as doubles, which a file rounds to single precision.
 */
export function liveScaledTexts(inner: number, outer: number) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const collection = graph.createCollection('Sizes')
  const size = graph.createVariable('Size', 'FLOAT', collection.id, 20)
  const component = graph.createNode('COMPONENT', page, { width: 40, height: 20 })
  graph.createNode('TEXT', component.id, { text: 'Plain', fontSize: 20 })
  const bound = graph.createNode('TEXT', component.id, { text: 'Bound', fontSize: 20 })
  graph.bindVariable(bound.id, 'fontSize', size.id)
  const holder = graph.createNode('COMPONENT', page, { width: 100, height: 100 })
  rescaleNodeTree(graph, expectDefined(graph.createInstance(component.id, holder.id)).id, inner)
  const placed = expectDefined(graph.createInstance(holder.id, page))
  graph.updateNode(placed.id, { name: PLACED })
  rescaleNodeTree(graph, placed.id, outer)
  reconcileVariableBindings(graph)
  return { graph, page, ...placedScaledTexts(graph) }
}
