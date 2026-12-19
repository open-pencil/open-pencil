import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import {
  bindingOverrideField,
  clearInstanceOverrides,
  cloneInstanceOverrideState,
  createInstanceOverrideState,
  deleteInstanceOverride,
  deserializeInstanceOverrideState,
  getInstanceOverride,
  hasInstanceOverride,
  overriddenBindingField,
  serializeInstanceOverrideState,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'

describe('instance override state', () => {
  test('stores self and descendant values structurally', () => {
    const state = createInstanceOverrideState()
    setInstanceOverride(state, 'instance', 'instance', 'visible', false)
    setInstanceOverride(state, 'instance', 'child', 'text', 'Custom')
    expect(getInstanceOverride(state, 'instance', 'instance', 'visible')).toBe(false)
    expect(getInstanceOverride(state, 'instance', 'child', 'text')).toBe('Custom')
    expect(hasInstanceOverride(state, 'instance', 'child', 'text')).toBe(true)
  })

  test('reports presence for an explicit undefined override', () => {
    const state = createInstanceOverrideState()
    setInstanceOverride(state, 'instance', 'child', 'visible', undefined)
    expect(hasInstanceOverride(state, 'instance', 'child', 'visible')).toBe(true)
  })

  test('round-trips explicit undefined values through JSON', () => {
    const state = createInstanceOverrideState()
    state.self.set('opacity', undefined)
    state.descendants.set('child', new Map([['visible', undefined]]))
    // eslint-disable-next-line unicorn/prefer-structured-clone -- exercise the JSON boundary
    const serialized: unknown = JSON.parse(JSON.stringify(serializeInstanceOverrideState(state)))
    const restored = deserializeInstanceOverrideState(serialized)

    expect(hasInstanceOverride(restored, 'instance', 'instance', 'opacity')).toBe(true)
    expect(getInstanceOverride(restored, 'instance', 'instance', 'opacity')).toBeUndefined()
    expect(hasInstanceOverride(restored, 'instance', 'child', 'visible')).toBe(true)
    expect(getInstanceOverride(restored, 'instance', 'child', 'visible')).toBeUndefined()
  })

  test('ignores malformed serialized entries', () => {
    const state = deserializeInstanceOverrideState({ self: [null], descendants: [] })
    expect(state.self.size).toBe(0)
    expect(state.descendants.size).toBe(0)
  })

  test('deletes empty descendant buckets', () => {
    const state = createInstanceOverrideState()
    setInstanceOverride(state, 'instance', 'child', 'text')
    expect(deleteInstanceOverride(state, 'instance', 'child', 'text')).toBe(true)
    expect(state.descendants.has('child')).toBe(false)
  })

  test('clones independently and clears', () => {
    const state = createInstanceOverrideState()
    setInstanceOverride(state, 'instance', 'child', 'text', 'Custom')
    const clone = cloneInstanceOverrideState(state)
    setInstanceOverride(clone, 'instance', 'child', 'text', 'Other')
    expect(getInstanceOverride(state, 'instance', 'child', 'text')).toBe('Custom')
    clearInstanceOverrides(state)
    expect(state.descendants.size).toBe(0)
  })
})

describe('binding override fields', () => {
  test('claim one binding of the layer, which they name', () => {
    expect(bindingOverrideField('fills/0/color')).toBe('boundVariables/fills/0/color')
    expect(overriddenBindingField(bindingOverrideField('opacity'))).toBe('opacity')
  })

  test('are not overrides of the layer’s fields, nor of all its bindings', () => {
    for (const field of ['fills', 'opacity', 'boundVariables'])
      expect(overriddenBindingField(field)).toBeNull()
  })
})

describe('recording an edit as an override', () => {
  test('records a size for an instance and one nested in it, never for another layer', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const icon = graph.createNode('COMPONENT', page.id, { width: 16, height: 16 })
    const card = graph.createNode('COMPONENT', page.id, { width: 120, height: 100 })
    graph.createNode('TEXT', card.id, { text: 'Label' })
    graph.createInstance(icon.id, card.id)
    const instance = graph.createInstance(card.id, page.id)
    if (!instance) throw new Error('Expected an instance')
    const [label, nested] = graph.getChildren(instance.id)

    for (const layer of [instance, label, nested])
      recordInstanceOverride(graph, layer.id, ['width', 'height', 'opacity'])

    const owned = (id: string) => {
      const owner = graph.getNode(id)?.type === 'INSTANCE' ? id : instance.id
      const state = graph.getNode(owner)?.instanceOverrides
      return [...((id === owner ? state?.self : state?.descendants.get(id))?.keys() ?? [])]
    }
    expect(owned(instance.id).toSorted()).toEqual(['height', 'opacity', 'width'])
    expect(owned(nested.id).toSorted()).toEqual(['height', 'opacity', 'width'])
    expect(owned(label.id)).toEqual(['opacity'])
  })
})
