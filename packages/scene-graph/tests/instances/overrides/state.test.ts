import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  copyLayerTrees,
  instanceLayerId,
  isSwappedAt,
  sourceLayerId
} from '@open-pencil/scene-graph/instances'
import {
  bindingOverrideField,
  clearInstanceOverrides,
  cloneInstanceOverrideState,
  createInstanceOverrideState,
  deleteInstanceOverride,
  deserializeInstanceOverrideState,
  forEachInstanceOverride,
  getInstanceOverride,
  hasInstanceOverride,
  instanceSwapLookup,
  overriddenBindingField,
  remapInstanceOverrideState,
  serializeInstanceOverrideState,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

describe('instance override state', () => {
  test('stores the instance’s own fields and those of layers by path', () => {
    const state = createInstanceOverrideState()
    setInstanceOverride(state, [], 'visible', false)
    setInstanceOverride(state, ['1:2', '1:5'], 'text', 'Custom')
    expect(getInstanceOverride(state, [], 'visible')).toBe(false)
    expect(getInstanceOverride(state, ['1:2', '1:5'], 'text')).toBe('Custom')
    expect(hasInstanceOverride(state, ['1:2'], 'text')).toBe(false)
    expect([...state.layers.keys()]).toEqual(['1:2;1:5'])
  })

  test('reports presence for an explicit undefined override', () => {
    const state = createInstanceOverrideState()
    setInstanceOverride(state, ['1:2'], 'visible', undefined)
    expect(hasInstanceOverride(state, ['1:2'], 'visible')).toBe(true)
  })

  test('round-trips explicit undefined values through JSON', () => {
    const state = createInstanceOverrideState()
    state.self.set('opacity', undefined)
    state.layers.set('1:2', new Map([['visible', undefined]]))
    // eslint-disable-next-line unicorn/prefer-structured-clone -- exercise the JSON boundary
    const serialized: unknown = JSON.parse(JSON.stringify(serializeInstanceOverrideState(state)))
    const restored = deserializeInstanceOverrideState(serialized)

    expect(hasInstanceOverride(restored, [], 'opacity')).toBe(true)
    expect(getInstanceOverride(restored, [], 'opacity')).toBeUndefined()
    expect(hasInstanceOverride(restored, ['1:2'], 'visible')).toBe(true)
    expect(getInstanceOverride(restored, ['1:2'], 'visible')).toBeUndefined()
  })

  test('keeps a state saved with copy ids apart for migration', () => {
    const restored = deserializeInstanceOverrideState({
      self: [],
      descendants: [['copy', [['text', { defined: true, value: 'Custom' }]]]]
    })
    expect(restored.layers.size).toBe(0)
    expect(restored.legacyCopies?.get('copy')?.get('text')).toBe('Custom')
  })

  test('ignores malformed serialized entries', () => {
    const state = deserializeInstanceOverrideState({ self: [null], layers: [[1, []]] })
    expect(state.self.size).toBe(0)
    expect(state.layers.size).toBe(0)
  })

  test('deletes empty layer buckets', () => {
    const state = createInstanceOverrideState()
    setInstanceOverride(state, ['1:2'], 'text', 'Custom')
    expect(deleteInstanceOverride(state, ['1:2'], 'text')).toBe(true)
    expect(state.layers.size).toBe(0)
  })

  test('clones independently and clears', () => {
    const state = createInstanceOverrideState()
    setInstanceOverride(state, ['1:2'], 'text', 'Custom')
    const clone = cloneInstanceOverrideState(state)
    setInstanceOverride(clone, ['1:2'], 'text', 'Other')
    expect(getInstanceOverride(state, ['1:2'], 'text')).toBe('Custom')
    clearInstanceOverrides(state)
    expect(state.layers.size).toBe(0)
  })

  test('visits every override with its path', () => {
    const state = createInstanceOverrideState()
    setInstanceOverride(state, [], 'opacity', 0.5)
    setInstanceOverride(state, ['1:2', '1:5'], 'fills', [])
    const visited: unknown[] = []
    forEachInstanceOverride(state, (path, field, value) => visited.push([path, field, value]))
    expect(visited).toEqual([
      [[], 'opacity', 0.5],
      [['1:2', '1:5'], 'fills', []]
    ])
  })

  test('remaps the component layers paths name, swapped components, and variables, in text runs too', () => {
    const state = createInstanceOverrideState()
    setInstanceOverride(state, ['1:2', '1:5'], 'componentId', '1:9')
    setInstanceOverride(state, ['1:2'], 'boundVariables/opacity', 'var')
    setInstanceOverride(state, ['1:2'], 'name', '1:2')
    const run = { start: 0, length: 4, style: { boundVariables: { fontSize: 'var' } } }
    setInstanceOverride(state, ['1:2'], 'styleRuns', [run])
    const remapped = remapInstanceOverrideState(state, {
      node: (id) => `new-${id}`,
      variable: (id) => `new-${id}`
    })
    expect(getInstanceOverride(remapped, ['new-1:2', 'new-1:5'], 'componentId')).toBe('new-1:9')
    expect(getInstanceOverride(remapped, ['new-1:2'], 'boundVariables/opacity')).toBe('new-var')
    expect(getInstanceOverride(remapped, ['new-1:2'], 'name')).toBe('1:2')
    expect(getInstanceOverride(remapped, ['new-1:2'], 'styleRuns')).toEqual([
      { ...run, style: { boundVariables: { fontSize: 'new-var' } } }
    ])
  })

  test('remaps a nested instance’s swap property value, by the property’s type, not its text', () => {
    const state = createInstanceOverrideState()
    setInstanceOverride(state, ['1:2'], 'componentPropertyAssignments/icon', '1:9')
    setInstanceOverride(state, ['1:2'], 'componentPropertyAssignments/label', '1:9')
    const swaps = instanceSwapLookup(() => [
      {
        componentPropertyDefinitions: [
          { id: 'icon', name: 'Icon', type: 'INSTANCE_SWAP', defaultValue: '1:8' },
          { id: 'label', name: 'Label', type: 'TEXT', defaultValue: 'Go' }
        ]
      }
    ])
    const remapped = remapInstanceOverrideState(state, {
      node: (id) => `new-${id}`,
      variable: (id) => id,
      swapProperty: swaps
    })
    const at = (field: string) => getInstanceOverride(remapped, ['new-1:2'], field)
    expect(at('componentPropertyAssignments/icon')).toBe('new-1:9')
    expect(at('componentPropertyAssignments/label')).toBe('1:9')
  })
})

describe('copying layer trees into another graph', () => {
  test('points a swap property value a nested instance is given at the copied component', () => {
    const source = new SceneGraph()
    const page = source.getPages()[0]
    const star = source.createNode('COMPONENT', page.id, { name: 'Star' })
    const dot = source.createNode('COMPONENT', page.id, { name: 'Dot' })
    const button = source.createNode('COMPONENT', page.id, {
      name: 'Button',
      componentPropertyDefinitions: [
        { id: 'icon', name: 'Icon', type: 'INSTANCE_SWAP', defaultValue: dot.id },
        { id: 'label', name: 'Label', type: 'TEXT', defaultValue: 'Go' }
      ]
    })
    const card = source.createNode('COMPONENT', page.id, { name: 'Card' })
    const nested = expectDefined(source.createInstance(button.id, card.id))
    const outer = expectDefined(source.createInstance(card.id, page.id))
    const overrides = cloneInstanceOverrideState(outer.instanceOverrides)
    setInstanceOverride(overrides, [nested.id], 'componentPropertyAssignments/icon', star.id)
    // A label that reads like a component id is text all the same.
    setInstanceOverride(overrides, [nested.id], 'componentPropertyAssignments/label', star.id)
    source.updateNode(outer.id, { instanceOverrides: overrides })

    const target = new SceneGraph()
    const ids = copyLayerTrees(
      source,
      target,
      [star.id, dot.id, button.id, card.id, outer.id],
      target.getPages()[0].id
    )
    const copied = expectDefined(target.getNode(expectDefined(ids.get(outer.id))))
    const path = [expectDefined(ids.get(nested.id))]
    const value = (field: string) => getInstanceOverride(copied.instanceOverrides, path, field)
    expect(value('componentPropertyAssignments/icon')).toBe(expectDefined(ids.get(star.id)))
    expect(value('componentPropertyAssignments/label')).toBe(star.id)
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

describe('swaps an owner records', () => {
  test('only a component id at a path swaps the nested instance there', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id)
    const owner = expectDefined(graph.createInstance(component.id, page.id), 'owner')
    setInstanceOverride(owner.instanceOverrides, ['outer'], 'componentId', 'swapped')
    setInstanceOverride(owner.instanceOverrides, ['outer', 'inner'], 'componentId', true)

    expect(isSwappedAt(owner, ['outer'])).toBe(true)
    expect(isSwappedAt(owner, ['outer', 'inner'])).toBe(false)
    // The layer below comes from the component swapped in at the shallower path.
    expect(sourceLayerId(owner, ['outer', 'inner', 'leaf'])).toBe(
      instanceLayerId('inner', ['leaf'])
    )
  })
})
