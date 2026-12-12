import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

function nestedBoundText() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const sizes = graph.createCollection('Sizes')
  const large = expectDefined(graph.createMode(sizes.id, 'Large'), 'large mode')
  const label = graph.createVariable('Label', 'STRING', sizes.id, 'small')
  label.valuesByMode[large] = 'large'
  const shown = graph.createVariable('Shown', 'BOOLEAN', sizes.id, false)
  shown.valuesByMode[large] = true
  const inner = graph.createNode('COMPONENT', page.id, { width: 100, height: 100 })
  const text = graph.createNode('TEXT', inner.id, { width: 40, height: 20, text: 'small' })
  graph.bindVariable(text.id, 'text', label.id)
  graph.bindVariable(text.id, 'visible', shown.id)
  const outer = graph.createNode('COMPONENT', page.id, { width: 200, height: 200 })
  graph.createInstance(inner.id, outer.id)
  const frame = graph.createNode('FRAME', page.id, { width: 300, height: 300 })
  const instance = expectDefined(graph.createInstance(outer.id, frame.id), 'instance')
  const nested = expectDefined(graph.getChildren(instance.id).at(0), 'nested instance')
  const copy = expectDefined(graph.getChildren(nested.id).at(0), 'nested copy')
  const overrideOnOuter = (field: 'text' | 'visible', value: string | boolean) => {
    graph.updateNode(copy.id, { [field]: value })
    setInstanceOverride(instance.instanceOverrides, instance.id, copy.id, field, value)
  }
  const switchMode = (modeId: string) => {
    graph.updateNode(frame.id, { variableModes: { [sizes.id]: modeId } })
    reconcileVariableBindings(graph, { subtrees: [frame.id] })
  }
  return { large, copy, overrideOnOuter, switchMode }
}

describe('a bound value an outer instance overrides keeps the override', () => {
  test('bound text', () => {
    const { large, copy, overrideOnOuter, switchMode } = nestedBoundText()
    overrideOnOuter('text', 'typed')

    switchMode(large)

    expect(copy.text).toBe('typed')
  })

  test('bound visibility', () => {
    const { large, copy, overrideOnOuter, switchMode } = nestedBoundText()
    overrideOnOuter('visible', false)

    switchMode(large)

    expect(copy.visible).toBe(false)
  })
})
