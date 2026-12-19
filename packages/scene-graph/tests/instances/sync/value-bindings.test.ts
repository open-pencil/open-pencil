import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

/** A component whose layers bind text and visibility, with one instance in another mode. */
function instanceInAnotherMode() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const viewport = graph.createCollection('Viewport')
  const mobile = graph.createMode(viewport.id, 'Mobile') ?? ''
  const wide = graph.createVariable('Wide', 'BOOLEAN', viewport.id, true)
  wide.valuesByMode[mobile] = false
  const label = graph.createVariable('Label', 'STRING', viewport.id, 'Navigation')
  label.valuesByMode[mobile] = 'Menu'
  const header = graph.createNode('COMPONENT', page)
  const text = graph.createNode('TEXT', header.id, {
    text: 'Navigation',
    boundVariables: { text: label.id, visible: wide.id }
  })
  const placed = expectDefined(graph.createInstance(header.id, page))
  graph.updateNode(placed.id, { variableModes: { [viewport.id]: mobile } })
  recordInstanceOverride(graph, placed.id, ['variableModes'])
  reconcileVariableBindings(graph)
  const layer = expectDefined(graph.getNode(placed.childIds[0]))
  return { graph, header, text, layer, viewport, wide, label }
}

test('a component sync keeps bound text and visibility in the mode of the instance', () => {
  const { graph, header, layer } = instanceInAnotherMode()
  expect([layer.visible, layer.text]).toEqual([false, 'Menu'])

  graph.updateNode(header.id, { cornerRadius: 8 })
  graph.syncInstances(header.id)

  expect([layer.visible, layer.text]).toEqual([false, 'Menu'])
})

test('a component sync resolves rebound text and visibility in the mode of the instance', () => {
  const { graph, header, text, layer, viewport, wide, label } = instanceInAnotherMode()
  const shown = graph.createVariable('Shown', 'BOOLEAN', viewport.id, true)
  const title = graph.createVariable('Title', 'STRING', viewport.id, 'Navigation')
  graph.updateNode(text.id, { boundVariables: { text: title.id, visible: shown.id } })
  graph.syncInstances(header.id)
  expect([layer.visible, layer.text]).toEqual([true, 'Navigation'])

  // The component's values stay the same, so only the new bindings tell the copy to change.
  graph.updateNode(text.id, { boundVariables: { text: label.id, visible: wide.id } })
  graph.syncInstances(header.id)

  expect([layer.visible, layer.text]).toEqual([false, 'Menu'])
})

test('a component sync leaves the component layer in its own mode', () => {
  const { graph, header, text } = instanceInAnotherMode()

  graph.syncInstances(header.id)

  expect([text.visible, text.text]).toEqual([true, 'Navigation'])
})

test('a nested instance keeps the mode of the instance around it', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const viewport = graph.createCollection('Viewport')
  const mobile = graph.createMode(viewport.id, 'Mobile') ?? ''
  const wide = graph.createVariable('Wide', 'BOOLEAN', viewport.id, true)
  wide.valuesByMode[mobile] = false
  const header = graph.createNode('COMPONENT', page)
  graph.createNode('RECTANGLE', header.id, { boundVariables: { visible: wide.id } })
  const screen = graph.createNode('COMPONENT', page)
  expectDefined(graph.createInstance(header.id, screen.id))
  const board = expectDefined(graph.createInstance(screen.id, page))
  graph.updateNode(board.id, { variableModes: { [viewport.id]: mobile } })
  recordInstanceOverride(graph, board.id, ['variableModes'])
  reconcileVariableBindings(graph)
  const nested = expectDefined(graph.getNode(board.childIds[0]))
  const layer = expectDefined(graph.getNode(nested.childIds[0]))

  graph.updateNode(header.id, { cornerRadius: 8 })
  graph.syncInstancesTogether([header.id, screen.id])

  expect(layer.visible).toBe(false)
})

test('a recorded mode changes bound text and visibility beside a bound number', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const viewport = graph.createCollection('Viewport')
  const mobile = graph.createMode(viewport.id, 'Mobile') ?? ''
  const fade = graph.createVariable('Fade', 'FLOAT', viewport.id, 1)
  fade.valuesByMode[mobile] = 0.5
  const wide = graph.createVariable('Wide', 'BOOLEAN', viewport.id, true)
  wide.valuesByMode[mobile] = false
  const label = graph.createVariable('Label', 'STRING', viewport.id, 'Navigation')
  label.valuesByMode[mobile] = 'Menu'
  const header = graph.createNode('COMPONENT', page)
  const text = graph.createNode('TEXT', header.id, {
    text: 'Navigation',
    boundVariables: { opacity: fade.id, text: label.id, visible: wide.id }
  })
  const placed = expectDefined(graph.createInstance(header.id, page))
  const layer = expectDefined(graph.getNode(placed.childIds[0]))
  // As a collaborator's record arrives: the record, not the copy, holds the mode.
  setInstanceOverride(placed.instanceOverrides, [text.id], 'variableModes', {
    [viewport.id]: mobile
  })

  graph.syncInstances(header.id)

  expect([layer.opacity, layer.visible, layer.text]).toEqual([0.5, false, 'Menu'])
})
