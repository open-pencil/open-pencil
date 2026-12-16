import { expect, test } from 'bun:test'

import { foldVariantPropertyCopies } from '#fig/document/component/links'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  assignmentOverrideField,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

test('folds a nested assignment on its owner even across an intervening component', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const property = '1:101'
  const copy = '1:102'
  const set = graph.createNode('COMPONENT_SET', page.id, {
    componentPropertyDefinitions: [{ id: property, name: 'Title', type: 'TEXT', defaultValue: '' }]
  })
  const variant = graph.createNode('COMPONENT', set.id)
  const owner = graph.createNode('INSTANCE', page.id)
  const container = graph.createNode('COMPONENT', owner.id)
  const nested = expectDefined(graph.createInstance(variant.id, container.id))
  nested.componentPropertyAssignments = { [copy]: 'Local' }
  setInstanceOverride(
    owner.instanceOverrides,
    owner.id,
    nested.id,
    assignmentOverrideField(copy),
    'Local'
  )

  foldVariantPropertyCopies(graph, [nested], () => new Map([[copy, property]]))

  expect(nested.componentPropertyAssignments).toEqual({ [property]: 'Local' })
  const fields = expectDefined(owner.instanceOverrides.descendants.get(nested.id))
  expect(fields.has(assignmentOverrideField(copy))).toBe(false)
  expect(fields.get(assignmentOverrideField(property))).toBe('Local')
})
