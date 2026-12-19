import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  instanceLayerId,
  migrateInstanceLayers,
  recordInstanceOverride,
  setLayerOverride
} from '@open-pencil/scene-graph/instances'
import {
  bindingOverrideField,
  deserializeInstanceOverrideState,
  getInstanceOverride,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'
import { createDefaultSourceMetadata } from '@open-pencil/scene-graph/node-defaults'
import { expectDefined } from '@open-pencil/test-support/assert'

/** A card component holding a rectangle, and an instance of it drawn at twice its size. */
function scaledCard() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 100, height: 100 })
  const rect = graph.createNode('RECTANGLE', card.id, {
    name: 'Rect',
    width: 40,
    height: 40,
    cornerRadius: 4,
    opacity: 1
  })
  const instance = expectDefined(graph.createInstance(card.id, page), 'instance')
  graph.updateNode(instance.id, { componentScale: 2 })
  graph.syncInstance(instance.id)
  const copyId = instanceLayerId(instance.id, [rect.id])
  return { graph, card, rect, instance, copyId }
}

describe('override values', () => {
  test('an override records the layer’s value without the instance’s scale', () => {
    const { graph, rect, instance, copyId } = scaledCard()
    graph.updateNode(copyId, { cornerRadius: 12 })
    recordInstanceOverride(graph, copyId, ['cornerRadius'])
    expect(getInstanceOverride(instance.instanceOverrides, [rect.id], 'cornerRadius')).toBe(6)

    // A later edit records its value over the earlier one.
    graph.updateNode(copyId, { cornerRadius: 20 })
    recordInstanceOverride(graph, copyId, ['cornerRadius'])
    expect(getInstanceOverride(instance.instanceOverrides, [rect.id], 'cornerRadius')).toBe(10)
  })

  test('a sync gives a copy the value its owner records, at the copy’s scale', () => {
    const { graph, card, rect, instance, copyId } = scaledCard()
    // As a collaborator's or an undone override arrives: the record, not the copy, holds it.
    setInstanceOverride(instance.instanceOverrides, [rect.id], 'cornerRadius', 5)
    setInstanceOverride(instance.instanceOverrides, [rect.id], 'opacity', 0.25)

    graph.syncInstances(card.id)

    const copy = expectDefined(graph.getNode(copyId), 'copy')
    expect(copy.cornerRadius).toBe(10)
    expect(copy.opacity).toBe(0.25)
  })

  test('a copy built again shows what its owner records for its path', () => {
    const { graph, card, rect, instance, copyId } = scaledCard()
    graph.updateNode(copyId, { opacity: 0.5 })
    recordInstanceOverride(graph, copyId, ['opacity'])
    graph.deleteNode(copyId)

    graph.syncInstances(card.id)

    expect(graph.getNode(copyId)?.opacity).toBe(0.5)
    expect(getInstanceOverride(instance.instanceOverrides, [rect.id], 'opacity')).toBe(0.5)
  })

  test('a copy built again takes every binding its owner records in one map', () => {
    const { graph, card, rect, instance, copyId } = scaledCard()
    const collection = graph.createCollection('Theme')
    const faint = graph.createVariable('Faint', 'FLOAT', collection.id, 0.2)
    const strong = graph.createVariable('Strong', 'FLOAT', collection.id, 0.9)
    graph.bindVariable(rect.id, 'opacity', faint.id)
    graph.syncInstances(card.id)
    setInstanceOverride(instance.instanceOverrides, [rect.id], 'boundVariables', {
      opacity: strong.id
    })
    graph.deleteNode(copyId)

    graph.syncInstances(card.id)

    expect(graph.getNode(copyId)?.boundVariables.opacity).toBe(strong.id)
  })

  test('a copy built again shows the text a variable its owner binds gives', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const card = graph.createNode('COMPONENT', page, { name: 'Card' })
    const label = graph.createNode('TEXT', card.id, { name: 'Label', text: 'Default' })
    const instance = expectDefined(graph.createInstance(card.id, page), 'instance')
    const collection = graph.createCollection('Copy')
    const variable = graph.createVariable('Title', 'STRING', collection.id, 'From variable')
    setInstanceOverride(
      instance.instanceOverrides,
      [label.id],
      bindingOverrideField('text'),
      variable.id
    )
    const copyId = instanceLayerId(instance.id, [label.id])
    graph.deleteNode(copyId)

    graph.syncInstances(card.id)

    expect(graph.getNode(copyId)?.text).toBe('From variable')
  })

  test('a copy built again keeps text and visibility its owner records over their binding', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const card = graph.createNode('COMPONENT', page, { name: 'Card' })
    const label = graph.createNode('TEXT', card.id, { name: 'Label', text: 'Default' })
    const collection = graph.createCollection('Copy')
    const title = graph.createVariable('Title', 'STRING', collection.id, 'From variable')
    const shown = graph.createVariable('Shown', 'BOOLEAN', collection.id, true)
    graph.bindVariable(label.id, 'text', title.id)
    graph.bindVariable(label.id, 'visible', shown.id)
    const instance = expectDefined(graph.createInstance(card.id, page), 'instance')
    const copyId = instanceLayerId(instance.id, [label.id])
    // An outer instance's edit of a bound value wins over the variable, as a sync keeps it.
    setInstanceOverride(instance.instanceOverrides, [label.id], 'text', 'Custom')
    setInstanceOverride(instance.instanceOverrides, [label.id], 'visible', false)
    graph.deleteNode(copyId)

    graph.syncInstances(card.id)

    const copy = expectDefined(graph.getNode(copyId), 'copy')
    expect(copy.text).toBe('Custom')
    expect(copy.visible).toBe(false)
  })

  /** A card whose rectangle binds its opacity to a variable that is 0.5 in a second mode. */
  function cardWithModes() {
    const { graph, card, rect, instance, copyId } = scaledCard()
    const collection = graph.createCollection('Theme')
    const dim = expectDefined(graph.createMode(collection.id, 'Dim'), 'dim mode')
    const fade = graph.createVariable('Fade', 'FLOAT', collection.id, 1)
    fade.valuesByMode[dim] = 0.5
    graph.bindVariable(rect.id, 'opacity', fade.id)
    graph.syncInstances(card.id)
    // As a collaborator's record arrives: the record, not the copy, holds the mode.
    setInstanceOverride(instance.instanceOverrides, [rect.id], 'variableModes', {
      [collection.id]: dim
    })
    return { graph, card, copyId }
  }

  test('a sync shows a copy’s bindings in the modes its owner records', () => {
    const { graph, card, copyId } = cardWithModes()

    graph.syncInstances(card.id)

    expect(graph.getNode(copyId)?.opacity).toBe(0.5)
  })

  test('a copy built again shows its bindings in the modes its owner records', () => {
    const { graph, card, copyId } = cardWithModes()
    graph.deleteNode(copyId)

    graph.syncInstances(card.id)

    expect(graph.getNode(copyId)?.opacity).toBe(0.5)
  })

  /** A card whose text takes its size from a style bound to a variable that is 20 in a second mode. */
  function cardWithStyledText() {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const collection = graph.createCollection('Type scale')
    const roomy = expectDefined(graph.createMode(collection.id, 'Roomy'), 'roomy mode')
    const size = graph.createVariable('Body size', 'FLOAT', collection.id, 14)
    size.valuesByMode[roomy] = 20
    graph.createNodeWithId('style:body', 'TEXT', page, {
      sharedStyleType: 'TEXT',
      internalOnly: true,
      fontSize: 14,
      boundVariables: { fontSize: size.id },
      source: { ...createDefaultSourceMetadata(), id: 'style:body' }
    })
    const card = graph.createNode('COMPONENT', page, { name: 'Card' })
    const label = graph.createNode('TEXT', card.id, {
      text: 'Label',
      fontSize: 14,
      textStyleId: 'style:body'
    })
    const instance = expectDefined(graph.createInstance(card.id, page), 'instance')
    setInstanceOverride(instance.instanceOverrides, [label.id], 'variableModes', {
      [collection.id]: roomy
    })
    return { graph, card, label, instance, copyId: instanceLayerId(instance.id, [label.id]) }
  }

  test('a copy built again shows its text style’s bindings in the modes its owner records', () => {
    const { graph, card, copyId } = cardWithStyledText()
    graph.deleteNode(copyId)

    graph.syncInstances(card.id)

    expect(graph.getNode(copyId)?.fontSize).toBe(20)
  })

  test('a copy built again keeps a recorded value over its text style’s binding', () => {
    const { graph, card, label, instance, copyId } = cardWithStyledText()
    setInstanceOverride(instance.instanceOverrides, [label.id], 'fontSize', 30)
    graph.deleteNode(copyId)

    graph.syncInstances(card.id)

    expect(graph.getNode(copyId)?.fontSize).toBe(30)
  })

  test('a new copy draws its strokes with the line fields its owner records', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const icon = graph.createNode('COMPONENT', page, { name: 'Icon' })
    graph.createNode('RECTANGLE', icon.id, { name: 'Glyph' })
    const star = graph.createNode('COMPONENT', page, { name: 'Star' })
    graph.createNode('RECTANGLE', star.id, {
      name: 'Point',
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 1, a: 1 },
          opacity: 1,
          visible: true,
          weight: 1,
          align: 'INSIDE'
        }
      ]
    })
    const card = graph.createNode('COMPONENT', page, { name: 'Card' })
    expectDefined(graph.createInstance(icon.id, card.id, { name: 'Icon' }), 'icon')
    const instance = expectDefined(graph.createInstance(card.id, page), 'instance')
    const nested = graph.getChildren(instance.id)[0]
    graph.swapInstanceComponent(nested.id, star.id)
    const pointId = graph.getChildren(nested.id)[0].id
    graph.updateNode(pointId, { strokeWeight: 5 })
    recordInstanceOverride(graph, pointId, ['strokeWeight'])
    // The swapped instance is built again with its layers, which no sync visits afterwards.
    graph.deleteNode(nested.id)

    graph.syncInstances(card.id)

    const point = expectDefined(graph.getNode(pointId), 'point')
    expect(point.strokeWeight).toBe(5)
    expect(point.strokes.map((stroke) => stroke.weight)).toEqual([5])
  })

  test('a copy built again leaves a binding its owner removed, and shows the value recorded', () => {
    const { graph, card, rect, instance, copyId } = scaledCard()
    const collection = graph.createCollection('Theme')
    const radius = graph.createVariable('Radius', 'FLOAT', collection.id, 6)
    graph.bindVariable(rect.id, 'cornerRadius', radius.id)
    graph.syncInstances(card.id)
    setInstanceOverride(
      instance.instanceOverrides,
      [rect.id],
      bindingOverrideField('cornerRadius'),
      null
    )
    setInstanceOverride(instance.instanceOverrides, [rect.id], 'cornerRadius', 5)
    graph.deleteNode(copyId)

    graph.syncInstances(card.id)

    const copy = expectDefined(graph.getNode(copyId), 'copy')
    expect(copy.boundVariables).toEqual({})
    expect(copy.variableBindingScales).toEqual({})
    expect(copy.cornerRadius).toBe(10)
  })

  test('a copy built again binds the variable its owner records, at the copy’s scale, and shows its value', () => {
    const { graph, card, rect, instance, copyId } = scaledCard()
    const collection = graph.createCollection('Theme')
    const radius = graph.createVariable('Radius', 'FLOAT', collection.id, 6)
    setInstanceOverride(
      instance.instanceOverrides,
      [rect.id],
      bindingOverrideField('cornerRadius'),
      radius.id
    )
    graph.deleteNode(copyId)

    graph.syncInstances(card.id)

    const copy = expectDefined(graph.getNode(copyId), 'copy')
    expect(copy.boundVariables).toEqual({ cornerRadius: radius.id })
    expect(copy.variableBindingScales).toEqual({ cornerRadius: 2 })
    // The variable's 6 at the copy's scale, not the component's radius scaled to the copy.
    expect(copy.cornerRadius).toBe(12)
  })

  test('size stays with layout and constraints, and a bound field with its variable', () => {
    const { graph, card, rect, copyId } = scaledCard()
    const copy = expectDefined(graph.getNode(copyId), 'copy')
    graph.updateNode(copyId, { width: 30 })
    setLayerOverride(graph, copy, 'width', 7)
    setLayerOverride(graph, copy, 'opacity', 0.3)
    // The component binds the opacity, so the copy shows what the variable gives it.
    graph.updateNode(rect.id, { boundVariables: { opacity: 'faded' } })

    graph.syncInstances(card.id)

    expect(graph.getNode(copyId)?.width).toBe(30)
    expect(graph.getNode(copyId)?.opacity).toBe(1)
  })

  test('overrides saved as flags take the values the layers they flag show', () => {
    const graph = new SceneGraph()
    const page = graph.addPage('Page')
    const card = graph.createNode('COMPONENT', page.id, { name: 'Card' })
    const label = graph.createNode('TEXT', card.id, { name: 'Label', text: 'Title' })
    const instance = graph.createNode('INSTANCE', page.id, {
      name: 'Card',
      componentId: card.id,
      opacity: 0.5,
      componentScale: 2,
      cornerRadius: 8
    })
    const copy = graph.createNode('TEXT', instance.id, {
      name: 'Label',
      text: 'Custom',
      fontSize: 24,
      componentId: label.id
    })
    instance.instanceOverrides = deserializeInstanceOverrideState({
      self: [
        ['opacity', { defined: true, value: true }],
        ['cornerRadius', { defined: true, value: true }]
      ],
      descendants: [
        [
          copy.id,
          [
            ['text', { defined: true, value: true }],
            ['fontSize', { defined: true, value: true }]
          ]
        ]
      ]
    })

    migrateInstanceLayers(graph)

    const state = instance.instanceOverrides
    expect(getInstanceOverride(state, [], 'opacity')).toBe(0.5)
    // Lengths are recorded without the instance's scale.
    expect(getInstanceOverride(state, [], 'cornerRadius')).toBe(4)
    expect(getInstanceOverride(state, [label.id], 'text')).toBe('Custom')
    expect(getInstanceOverride(state, [label.id], 'fontSize')).toBe(24)
  })

  test('a flag on a field the layer leaves empty takes that empty value', () => {
    const graph = new SceneGraph()
    const page = graph.addPage('Page')
    const card = graph.createNode('COMPONENT', page.id, { name: 'Card' })
    const label = graph.createNode('TEXT', card.id, {
      name: 'Label',
      text: 'Title',
      lineHeight: { value: 20, unit: 'PIXELS' }
    })
    const instance = graph.createNode('INSTANCE', page.id, { name: 'Card', componentId: card.id })
    // Automatic line height is null.
    const copy = graph.createNode('TEXT', instance.id, {
      name: 'Label',
      text: 'Title',
      lineHeight: null,
      componentId: label.id
    })
    instance.instanceOverrides = deserializeInstanceOverrideState({
      self: [],
      descendants: [[copy.id, [['lineHeight', { defined: true, value: true }]]]]
    })

    migrateInstanceLayers(graph)

    const state = instance.instanceOverrides
    expect(getInstanceOverride(state, [label.id], 'lineHeight')).toBeNull()
  })
})
