import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { setLayerOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

/** An instance whose padding bindings differ from its component's, with `claims` recorded. */
function claimedBindings(claims: string[]) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, {
    boundVariables: { paddingLeft: 'source-left', paddingRight: 'source-right' },
    variableBindingScales: { paddingLeft: 1, paddingRight: 1 },
    paddingLeft: 20,
    paddingRight: 30
  })
  const instance = expectDefined(graph.createInstance(component.id, page))
  graph.updateNode(instance.id, {
    boundVariables: { paddingLeft: 'local-left', paddingRight: 'local-right' },
    variableBindingScales: { paddingLeft: 0.5, paddingRight: 0.25 },
    paddingLeft: 10,
    paddingRight: 7.5
  })
  for (const claim of claims) setLayerOverride(graph, instance, claim, true)
  graph.syncInstances(component.id)
  return instance
}

test('a claim of every binding keeps them all through a sync', () => {
  const instance = claimedBindings(['boundVariables'])
  expect(instance.boundVariables).toEqual({
    paddingLeft: 'local-left',
    paddingRight: 'local-right'
  })
  expect(instance.variableBindingScales).toEqual({ paddingLeft: 0.5, paddingRight: 0.25 })
  expect([instance.paddingLeft, instance.paddingRight]).toEqual([10, 7.5])
})

// Overrides are recorded on one instance, its outermost; a per-field claim there says which
// bindings the instance keeps, and the others follow the component.
test('per-field claims beside a claim of every binding keep only the bindings they name', () => {
  const instance = claimedBindings(['boundVariables', 'boundVariables/paddingLeft'])
  expect(instance.boundVariables).toEqual({
    paddingLeft: 'local-left',
    paddingRight: 'source-right'
  })
  expect(instance.paddingLeft).toBe(10)
})
