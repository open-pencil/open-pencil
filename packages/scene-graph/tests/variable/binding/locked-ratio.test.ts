import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

function lockedInstance() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const sizes = graph.createCollection('Sizes')
  const large = expectDefined(graph.createMode(sizes.id, 'Large'), 'large mode')
  const height = graph.createVariable('Height', 'FLOAT', sizes.id, 20)
  height.valuesByMode[large] = 60
  const component = graph.createNode('COMPONENT', page.id, { width: 100, height: 100 })
  const shape = graph.createNode('RECTANGLE', component.id, {
    width: 40,
    height: 20,
    targetAspectRatio: { x: 2, y: 1 }
  })
  graph.bindVariable(shape.id, 'height', height.id)
  const frame = graph.createNode('FRAME', page.id, { width: 300, height: 300 })
  const instance = expectDefined(graph.createInstance(component.id, frame.id), 'instance')
  const copy = graph.getChildren(instance.id)[0]
  const switchMode = (modeId: string) => {
    graph.updateNode(frame.id, { variableModes: { [sizes.id]: modeId } })
    reconcileVariableBindings(graph, { subtrees: [frame.id] })
  }
  return { graph, large, height, component, shape, instance, copy, switchMode }
}

function nestedLockedInstance() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const sizes = graph.createCollection('Sizes')
  const large = expectDefined(graph.createMode(sizes.id, 'Large'), 'large mode')
  const height = graph.createVariable('Height', 'FLOAT', sizes.id, 20)
  height.valuesByMode[large] = 60
  const inner = graph.createNode('COMPONENT', page.id, { width: 100, height: 100 })
  const shape = graph.createNode('RECTANGLE', inner.id, {
    width: 40,
    height: 20,
    targetAspectRatio: { x: 2, y: 1 }
  })
  graph.bindVariable(shape.id, 'height', height.id)
  const outer = graph.createNode('COMPONENT', page.id, { width: 200, height: 200 })
  graph.createInstance(inner.id, outer.id)
  const frame = graph.createNode('FRAME', page.id, { width: 300, height: 300 })
  const instance = expectDefined(graph.createInstance(outer.id, frame.id), 'instance')
  const nested = expectDefined(graph.getChildren(instance.id).at(0), 'nested instance')
  const copy = expectDefined(graph.getChildren(nested.id).at(0), 'nested copy')
  const switchMode = (modeId: string) => {
    graph.updateNode(frame.id, { variableModes: { [sizes.id]: modeId } })
    reconcileVariableBindings(graph, { subtrees: [frame.id] })
  }
  return { graph, large, instance, copy, switchMode }
}

const box = (node: { width: number; height: number }) => [node.width, node.height]

describe('a bound size keeps a locked aspect ratio in the editor', () => {
  test('switching to a mode with a taller height widens the layer', () => {
    const { copy, large, switchMode } = lockedInstance()

    switchMode(large)

    expect(box(copy)).toEqual([120, 60])
  })

  test('editing the variable moves the width with the height', () => {
    const { graph, copy, large, height, switchMode } = lockedInstance()
    switchMode(large)

    height.valuesByMode[large] = 30
    reconcileVariableBindings(graph, { variables: [height.id] })

    expect(box(copy)).toEqual([60, 30])
  })

  test('a component edit synced to the instance keeps the ratio', () => {
    const { graph, component, shape, copy, large, switchMode } = lockedInstance()
    switchMode(large)

    graph.updateNode(shape.id, { opacity: 0.5 })
    graph.syncInstances(component.id)

    expect(copy.opacity).toBe(0.5)
    expect(box(copy)).toEqual([120, 60])
  })

  test('a width the instance overrides stays as overridden', () => {
    const { graph, instance, copy, large, switchMode } = lockedInstance()
    graph.updateNode(copy.id, { width: 50 })
    setInstanceOverride(instance.instanceOverrides, instance.id, copy.id, 'width')

    switchMode(large)

    expect(box(copy)).toEqual([50, 60])
  })

  test('a component edit synced to the instance keeps an overridden width', () => {
    const { graph, component, shape, instance, copy, large, switchMode } = lockedInstance()
    graph.updateNode(copy.id, { width: 50 })
    setInstanceOverride(instance.instanceOverrides, instance.id, copy.id, 'width')
    switchMode(large)

    graph.updateNode(shape.id, { opacity: 0.5 })
    graph.syncInstances(component.id)

    expect(copy.opacity).toBe(0.5)
    expect(box(copy)).toEqual([50, 60])
  })

  test('a width an outer instance overrides stays as overridden', () => {
    const { graph, instance, copy, large, switchMode } = nestedLockedInstance()
    graph.updateNode(copy.id, { width: 50 })
    setInstanceOverride(instance.instanceOverrides, instance.id, copy.id, 'width')

    switchMode(large)

    expect(box(copy)).toEqual([50, 60])
  })
})
