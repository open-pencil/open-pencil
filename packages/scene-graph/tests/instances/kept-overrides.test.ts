import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  getLayerOverride,
  recordInstanceOverride,
  renameKeptOverrides
} from '@open-pencil/scene-graph/instances'
import {
  cloneInstanceOverrideState,
  getInstanceOverride,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'
import { rescaleNodeTree } from '@open-pencil/scene-graph/scaling'
import { expectDefined } from '@open-pencil/test-support/assert'

import { fills, rectangles, swappable } from '../helpers/swappable'

describe('bindings a switch keeps', () => {
  test('re-apply a binding override per field, keeping the new layer’s other bindings', () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const strong = graph.createVariable('Strong', 'FLOAT', collection.id, 0.9)
    const round = graph.createVariable('Round', 'FLOAT', collection.id, 6)
    const { instance, onVariant, child } = swappable(
      rectangles('Bg'),
      (g, id) => {
        const bg = g.createNode('RECTANGLE', id, { name: 'Bg', width: 10, height: 10 })
        g.bindVariable(bg.id, 'opacity', strong.id)
      },
      graph
    )
    const bg = child('Bg')
    graph.bindVariable(bg.id, 'cornerRadius', round.id)
    recordInstanceOverride(graph, bg.id, ['boundVariables/cornerRadius'])
    graph.swapInstanceComponent(instance.id, onVariant.id)
    expect(child('Bg').boundVariables).toEqual({ opacity: strong.id, cornerRadius: round.id })
  })

  test('keep their own binding of one field, taking the new layer’s fill binding', () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const faint = graph.createVariable('Faint', 'FLOAT', collection.id, 0.4)
    const tone = graph.createVariable('Tone', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
    const { instance, onVariant, child } = swappable(
      rectangles('Bg'),
      (g, id) => {
        const bg = g.createNode('RECTANGLE', id, { name: 'Bg', width: 10, height: 10, fills })
        g.bindVariable(bg.id, 'fills/0/color', tone.id)
      },
      graph
    )
    graph.bindVariable(child('Bg').id, 'opacity', faint.id)
    graph.swapInstanceComponent(instance.id, onVariant.id)
    expect(child('Bg').boundVariables).toEqual({ opacity: faint.id, 'fills/0/color': tone.id })
  })

  test('come back with their own binding of one field and the component’s current others', () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const faint = graph.createVariable('Faint', 'FLOAT', collection.id, 0.4)
    const red = graph.createVariable('Red', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
    const blue = graph.createVariable('Blue', 'COLOR', collection.id, { r: 0, g: 0, b: 1, a: 1 })
    const { instance, offVariant, onVariant, child } = swappable(
      (g, id) => {
        const bg = g.createNode('RECTANGLE', id, { name: 'Bg', width: 10, height: 10, fills })
        g.bindVariable(bg.id, 'fills/0/color', red.id)
      },
      () => undefined,
      graph
    )
    graph.bindVariable(child('Bg').id, 'opacity', faint.id)
    graph.swapInstanceComponent(instance.id, onVariant.id)
    graph.bindVariable(
      expectDefined(graph.getChildren(offVariant.id)[0]).id,
      'fills/0/color',
      blue.id
    )
    graph.swapInstanceComponent(instance.id, offVariant.id)
    expect(child('Bg').boundVariables).toEqual({ opacity: faint.id, 'fills/0/color': blue.id })
  })
})

describe('overrides a switch kept', () => {
  test('are dropped from an id another instance is renamed onto', () => {
    const { graph, instance, offVariant, onVariant, child, override } = swappable(
      rectangles('Bg'),
      () => undefined
    )
    override(child('Bg').id, { opacity: 0.5 })
    graph.swapInstanceComponent(instance.id, onVariant.id)
    const other = expectDefined(graph.createInstance(onVariant.id, graph.getPages()[0].id))
    renameKeptOverrides(graph, new Map([[other.id, instance.id]]))
    graph.swapInstanceComponent(instance.id, offVariant.id)
    expect(child('Bg').opacity).toBe(1)
  })

  test('stay recorded but hidden while a property assignment at the same level wins', () => {
    const { graph, instance, offVariant, onVariant, child, override } = swappable(
      (g, id) => {
        g.createNode('TEXT', id, {
          name: 'Label',
          text: 'Default',
          componentPropertyReferences: [{ propertyId: 'label', field: 'TEXT' }]
        })
      },
      () => undefined
    )
    override(child('Label').id, { text: 'Edited' })
    graph.updateNode(instance.id, { componentPropertyAssignments: { label: 'Assigned' } })
    graph.syncInstances(offVariant.id)
    expect(child('Label').text).toBe('Assigned')

    graph.swapInstanceComponent(instance.id, onVariant.id)
    graph.swapInstanceComponent(instance.id, offVariant.id)

    expect(child('Label').text).toBe('Assigned')
    expect(getLayerOverride(graph, child('Label'), 'text')).toBe('Edited')
  })
})

/** A set whose first variant draws a Bar and second an Other, and an instance of the first at 2×. */
function switchable() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Switch' })
  const off = graph.createNode('COMPONENT', set.id, { name: 'State=Off' })
  const bar = graph.createNode('FRAME', off.id, { name: 'Bar', width: 10, height: 10 })
  const on = graph.createNode('COMPONENT', set.id, { name: 'State=On', y: 100 })
  graph.createNode('RECTANGLE', on.id, { name: 'Other', width: 10, height: 10 })
  const instance = expectDefined(graph.createInstance(off.id, pageId, { x: 500 }))
  // Placed at twice the component's size, so lengths show twice what is recorded.
  rescaleNodeTree(graph, instance.id, 2)
  const shown = () => expectDefined(graph.getChildren(instance.id)[0])
  const switchAway = () => {
    graph.swapInstanceComponent(instance.id, on.id)
    graph.swapInstanceComponent(instance.id, off.id)
  }
  return { graph, instance, bar, shown, switchAway }
}

describe('overrides a variant switch keeps for a layer it removes', () => {
  // An override holds the value it records, so what comes back is that value, even where the
  // layer showed another when the switch removed it, as with a record that arrived without its
  // copy.
  test('come back as their owner records them, at the copy’s scale', () => {
    const { graph, instance, bar, shown, switchAway } = switchable()
    const overrides = cloneInstanceOverrideState(instance.instanceOverrides)
    setInstanceOverride(overrides, [bar.id], 'cornerRadius', 3)
    graph.updateNode(instance.id, { instanceOverrides: overrides })

    switchAway()

    expect(shown().cornerRadius).toBe(6)
    expect(getInstanceOverride(instance.instanceOverrides, [bar.id], 'cornerRadius')).toBe(3)
  })

  test('come back with the unit scale of a binding they kept', () => {
    const { graph, shown, switchAway } = switchable()
    const collection = graph.createCollection('Size')
    const gap = graph.createVariable('Gap', 'FLOAT', collection.id, 4)
    graph.bindVariable(shown().id, 'itemSpacing', gap.id)
    recordInstanceOverride(graph, shown().id, ['boundVariables/itemSpacing'])
    expect(shown().variableBindingScales.itemSpacing).toBe(2)

    switchAway()

    expect(shown().boundVariables.itemSpacing).toBe(gap.id)
    expect(shown().variableBindingScales.itemSpacing).toBe(2)
  })

  test('come back with a conversion their binding holds apart from the copy’s scale', () => {
    const { graph, instance, shown, switchAway } = switchable()
    const collection = graph.createCollection('Size')
    const gap = graph.createVariable('Gap', 'FLOAT', collection.id, 40)
    graph.bindVariable(shown().id, 'itemSpacing', gap.id)
    // As a `.fig` binding that multiplies its variable by a quarter reads at the copy's scale.
    graph.updateNode(shown().id, { variableBindingScales: { itemSpacing: 0.5 } })
    recordInstanceOverride(graph, shown().id, ['boundVariables/itemSpacing'])

    switchAway()

    expect(shown().boundVariables.itemSpacing).toBe(gap.id)
    expect(shown().variableBindingScales.itemSpacing).toBe(0.5)
    expect(instance.componentScale).toBe(2)
  })

  test('come back in the mode their owner records for one collection', () => {
    const { graph, instance, bar, shown, switchAway } = switchable()
    const collection = graph.createCollection('Theme')
    const dark = expectDefined(graph.createMode(collection.id, 'Dark'))
    // As a `.fig` instance claims one collection's mode.
    const overrides = cloneInstanceOverrideState(instance.instanceOverrides)
    setInstanceOverride(overrides, [bar.id], `variableModes/${collection.id}`, dark)
    graph.updateNode(instance.id, { instanceOverrides: overrides })

    switchAway()

    expect(shown().variableModes).toEqual({ [collection.id]: dark })
  })

  // Sync and new copies leave a size to layout, but a layer a switch brings back shows the size
  // its owner kept for it, as it showed before the switch removed it.
  test('bring back a resized layer at the size its owner records', () => {
    const { graph, shown, switchAway } = switchable()
    graph.updateNode(shown().id, { width: 80 })
    recordInstanceOverride(graph, shown().id, ['width'])

    switchAway()

    expect(shown().width).toBe(80)
    expect(shown().height).toBe(20)
  })
})
