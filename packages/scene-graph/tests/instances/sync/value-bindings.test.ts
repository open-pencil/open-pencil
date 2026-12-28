import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import {
  bindingOverrideField,
  cloneInstanceOverrideState,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'
import { createDefaultSourceMetadata } from '@open-pencil/scene-graph/node-defaults'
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
  return { graph, header, text, layer, viewport, wide, label, placed }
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

// A binding record that reaches the instance without its copy, as from a collaborator or an undo,
// shows in the copy once it syncs, as a new copy shows it.
test('a sync gives a copy the bindings its owner records', () => {
  const { graph, header, text, layer, viewport, placed } = instanceInAnotherMode()
  const title = graph.createVariable('Title', 'STRING', viewport.id, 'Title')
  const mobile = expectDefined(viewport.modes.find((mode) => mode.name === 'Mobile')).modeId
  title.valuesByMode[mobile] = 'Mobile title'
  const overrides = cloneInstanceOverrideState(placed.instanceOverrides)
  setInstanceOverride(overrides, [text.id], bindingOverrideField('text'), title.id)
  setInstanceOverride(overrides, [text.id], bindingOverrideField('visible'), null)
  graph.updateNode(placed.id, { instanceOverrides: overrides })

  graph.syncInstances(header.id)

  expect(layer.boundVariables).toEqual({ text: title.id })
  expect(layer.text).toBe('Mobile title')
})

/** A component's text beside a variable for a font family and one for a font style. */
function labelWithFaceVariables() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const fonts = graph.createCollection('Fonts')
  const family = graph.createVariable('Family', 'STRING', fonts.id, 'Roboto')
  const medium = graph.createVariable('Medium', 'STRING', fonts.id, 'Medium')
  const component = graph.createNode('COMPONENT', page)
  const label = graph.createNode('TEXT', component.id, {
    text: 'A',
    fontFamily: 'Inter',
    fontWeight: 400,
    fontStyle: 'Regular'
  })
  return { graph, page, family, medium, component, label }
}

test('a copy made with a recorded weight keeps it over a font style bound to a variable', () => {
  const { graph, page, medium, component, label } = labelWithFaceVariables()
  const first = expectDefined(graph.createInstance(component.id, page))
  const [copy] = graph.getChildren(first.id)
  graph.updateNode(copy.id, { fontWeight: 700, boundVariables: { fontStyle: medium.id } })
  recordInstanceOverride(graph, copy.id, ['fontWeight', bindingOverrideField('fontStyle')])

  const second = expectDefined(
    graph.createInstance(component.id, page, {
      instanceOverrides: cloneInstanceOverrideState(first.instanceOverrides)
    })
  )
  const [again] = graph.getChildren(second.id)
  expect(again.boundVariables.fontStyle).toBe(medium.id)
  expect([again.fontWeight, again.fontStyle]).toEqual([700, 'Regular'])

  graph.updateNode(label.id, { opacity: 0.5, boundVariables: { fontStyle: medium.id } })
  graph.syncInstances(component.id)
  expect(again.fontWeight).toBe(700)
})

test('a sync keeps the weight a copy takes from its own bound font style', () => {
  const { graph, page, medium, component, label } = labelWithFaceVariables()
  const placed = expectDefined(graph.createInstance(component.id, page))
  const [copy] = graph.getChildren(placed.id)
  graph.updateNode(copy.id, { boundVariables: { fontStyle: medium.id } })
  recordInstanceOverride(graph, copy.id, [bindingOverrideField('fontStyle')])
  reconcileVariableBindings(graph)
  expect([copy.fontStyle, copy.fontWeight]).toEqual(['Medium', 500])

  graph.updateNode(label.id, { opacity: 0.5 })
  graph.syncInstances(component.id)
  expect([copy.opacity, copy.fontStyle, copy.fontWeight]).toEqual([0.5, 'Medium', 500])
})

test('a sync gives a copy the slant of its layer beside a font style bound to a number', () => {
  const { graph, page, component, label } = labelWithFaceVariables()
  const sizes = graph.createCollection('Sizes')
  const heavy = graph.createVariable('Heavy', 'FLOAT', sizes.id, 700)
  const placed = expectDefined(graph.createInstance(component.id, page))
  const [copy] = graph.getChildren(placed.id)
  graph.updateNode(copy.id, { boundVariables: { fontStyle: heavy.id } })
  recordInstanceOverride(graph, copy.id, [bindingOverrideField('fontStyle')])

  graph.updateNode(label.id, { italic: true })
  graph.syncInstances(component.id)
  expect(copy.italic).toBe(true)
})

test('a sync gives a copy the weight of the font style its owner binds it to instead', () => {
  const { graph, page, medium, component, label } = labelWithFaceVariables()
  const regular = graph.createVariable('Regular', 'STRING', medium.collectionId, 'Regular')
  const placed = expectDefined(graph.createInstance(component.id, page))
  const [copy] = graph.getChildren(placed.id)
  graph.updateNode(copy.id, { boundVariables: { fontStyle: medium.id } })
  recordInstanceOverride(graph, copy.id, [bindingOverrideField('fontStyle')])
  reconcileVariableBindings(graph)
  expect([copy.fontStyle, copy.fontWeight]).toEqual(['Medium', 500])

  const overrides = cloneInstanceOverrideState(placed.instanceOverrides)
  setInstanceOverride(overrides, [label.id], bindingOverrideField('fontStyle'), regular.id)
  graph.updateNode(placed.id, { instanceOverrides: overrides })
  graph.syncInstances(component.id)
  expect([copy.fontStyle, copy.fontWeight]).toEqual(['Regular', 400])
})

test('a copy keeps the optical size its own bound family brought', () => {
  const { graph, page, component, label } = labelWithFaceVariables()
  const own = graph.createCollection('Own')
  const family = graph.createVariable('Family', 'STRING', own.id, 'Fraunces')
  const placed = expectDefined(graph.createInstance(component.id, page))
  const [copy] = graph.getChildren(placed.id)
  graph.updateNode(copy.id, { boundVariables: { fontFamily: family.id } })
  recordInstanceOverride(graph, copy.id, [bindingOverrideField('fontFamily')])
  reconcileVariableBindings(graph)
  // The layer sets an optical size of its family, which the copy's family does not have.
  graph.updateNode(label.id, { opticalSizeFromFontSize: false })
  graph.syncInstances(component.id)
  expect([copy.fontFamily, copy.opticalSizeFromFontSize]).toEqual(['Fraunces', true])

  // One that shows the layer's family takes the layer's optical size too.
  const same = label.fontFamily
  for (const mode of Object.keys(family.valuesByMode)) family.valuesByMode[mode] = same
  reconcileVariableBindings(graph)
  graph.syncInstances(component.id)
  expect([copy.fontFamily, copy.opticalSizeFromFontSize]).toEqual([same, false])

  // Nor does a mode the sync brings leave the family of the old one.
  const mode = expectDefined(graph.createMode(own.id, 'Serif'))
  family.valuesByMode[mode] = 'Fraunces'
  graph.updateNode(label.id, { variableModes: { [own.id]: mode } })
  graph.syncInstances(component.id)
  expect([copy.fontFamily, copy.opticalSizeFromFontSize]).toEqual(['Fraunces', true])
})

test('a copy shows the whole style its own binding names in the mode a sync brings', () => {
  const { graph, component, label, copy, medium } = mediumCopy()
  const mode = expectDefined(graph.createMode(medium.collectionId, 'Loud'))
  medium.valuesByMode[mode] = 'Bold Italic'
  graph.updateNode(label.id, { fontWeight: 300, variableModes: { [medium.collectionId]: mode } })
  graph.syncInstances(component.id)
  expect([copy.fontStyle, copy.fontWeight, copy.italic]).toEqual(['Bold Italic', 700, true])
})

/** A copy whose own binding gives it the style Medium, and the ways a test changes it. */
function mediumCopy() {
  const made = labelWithFaceVariables()
  const { graph, page, medium, component, label } = made
  const placed = expectDefined(graph.createInstance(component.id, page))
  const [copy] = graph.getChildren(placed.id)
  graph.updateNode(copy.id, { boundVariables: { fontStyle: medium.id } })
  recordInstanceOverride(graph, copy.id, [bindingOverrideField('fontStyle')])
  reconcileVariableBindings(graph)
  expect([copy.fontStyle, copy.fontWeight]).toEqual(['Medium', 500])
  const record = (binding: string | null) => {
    const overrides = cloneInstanceOverrideState(placed.instanceOverrides)
    setInstanceOverride(overrides, [label.id], bindingOverrideField('fontStyle'), binding)
    graph.updateNode(placed.id, { instanceOverrides: overrides })
  }
  return { ...made, copy, record }
}

test('a copy takes the weight and slant of its layer while a text style decides its font', () => {
  const { graph, page, component, label, copy } = mediumCopy()
  const style = graph.createNodeWithId('style:body', 'TEXT', page, {
    sharedStyleType: 'TEXT',
    internalOnly: true,
    fontFamily: 'Inter',
    source: { ...createDefaultSourceMetadata(), id: 'style:body' }
  })
  graph.updateNode(label.id, {
    textStyleId: style.id,
    fontStyle: 'Bold Italic',
    fontWeight: 700,
    italic: true
  })
  graph.syncInstances(component.id)
  expect(copy.textStyleId).toBe(style.id)
  expect([copy.fontStyle, copy.fontWeight, copy.italic]).toEqual(['Bold Italic', 700, true])
})

test('a copy takes the weight of its layer when its font style variable is empty', () => {
  const { graph, medium, component, label, copy } = mediumCopy()
  for (const mode of Object.keys(medium.valuesByMode)) medium.valuesByMode[mode] = ''
  graph.updateNode(label.id, { fontWeight: 700 })
  graph.syncInstances(component.id)
  expect(copy.fontWeight).toBe(700)
})

test('a copy with a weight of its own keeps it and takes the slant of its layer, not of its variable', () => {
  const { graph, component, label, copy } = mediumCopy()
  graph.updateNode(copy.id, { fontWeight: 650 })
  recordInstanceOverride(graph, copy.id, ['fontWeight'])
  graph.updateNode(label.id, { italic: true })
  graph.syncInstances(component.id)
  expect([copy.fontStyle, copy.fontWeight, copy.italic]).toEqual(['Medium', 650, true])
})

test('a copy whose binding its owner removes shows the font of its layer at once', () => {
  const { graph, component, copy, record } = mediumCopy()
  record(null)
  graph.syncInstances(component.id)
  expect(copy.boundVariables.fontStyle).toBeUndefined()
  expect([copy.fontStyle, copy.fontWeight]).toEqual(['Regular', 400])
})

test("a text's own font binding waits while it uses a text style", () => {
  const { graph, page, family, label } = labelWithFaceVariables()
  const style = graph.createNodeWithId('style:body', 'TEXT', page, {
    sharedStyleType: 'TEXT',
    internalOnly: true,
    fontFamily: 'Inter',
    source: { ...createDefaultSourceMetadata(), id: 'style:body' }
  })
  graph.updateNode(label.id, { textStyleId: style.id, boundVariables: { fontFamily: family.id } })
  reconcileVariableBindings(graph)
  expect(label.fontFamily).toBe('Inter')

  graph.updateNode(label.id, { textStyleId: null })
  reconcileVariableBindings(graph)
  expect(label.fontFamily).toBe('Roboto')
})
