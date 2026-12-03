import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import {
  cloneInstanceOverrideState,
  getInstanceOverride,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'
import { rescaleNodeTree } from '@open-pencil/scene-graph/scaling'
import { expectDefined } from '@open-pencil/test-support/assert'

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
