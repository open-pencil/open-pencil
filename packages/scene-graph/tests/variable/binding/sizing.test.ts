import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { parseInstanceLayerId } from '@open-pencil/scene-graph/instances'
import { hasInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import { layoutSizing } from '@open-pencil/scene-graph/layout'
import { adjustLayerForNewBinding } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

/** Where an instance records the overrides of a copy inside it. */
function layerPath(copy: SceneNode): readonly string[] {
  return parseInstanceLayerId(copy.id)?.path ?? []
}

function sizeVariable() {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const size = graph.createVariable('Card width', 'FLOAT', collection.id, 120)
  const page = graph.getPages()[0].id
  const row = graph.createNode('FRAME', page, {
    name: 'Row',
    width: 400,
    height: 100,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED'
  })
  return { graph, size, page, row }
}

function bindAsAuthored(graph: SceneGraph, nodeId: string, field: string, variableId: string) {
  graph.bindVariable(nodeId, field, variableId)
  adjustLayerForNewBinding(graph, nodeId, field)
}

function sizings(graph: SceneGraph, node: SceneNode) {
  return [layoutSizing(graph, node, 'HORIZONTAL'), layoutSizing(graph, node, 'VERTICAL')]
}

describe('binding a size to a variable fixes that side, as Figma does', () => {
  test('a hugging auto layout child gets a fixed width and keeps hugging its height', () => {
    const { graph, size, row } = sizeVariable()
    const card = graph.createNode('FRAME', row.id, {
      name: 'Card',
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })
    expect(sizings(graph, card)).toEqual(['HUG', 'HUG'])

    bindAsAuthored(graph, card.id, 'width', size.id)

    expect(sizings(graph, card)).toEqual(['FIXED', 'HUG'])
    expect(card.primaryAxisSizing).toBe('FIXED')
  })

  test('a child filling the row stops growing when its width binds', () => {
    const { graph, size, row } = sizeVariable()
    const card = graph.createNode('FRAME', row.id, {
      name: 'Card',
      layoutGrow: 1,
      layoutAlignSelf: 'STRETCH'
    })
    expect(sizings(graph, card)).toEqual(['FILL', 'FILL'])

    bindAsAuthored(graph, card.id, 'width', size.id)

    expect(sizings(graph, card)).toEqual(['FIXED', 'FILL'])
    expect(card.layoutGrow).toBe(0)
  })

  test('a child stretched across the row stops stretching when its height binds', () => {
    const { graph, size, row } = sizeVariable()
    const card = graph.createNode('FRAME', row.id, {
      name: 'Card',
      layoutGrow: 1,
      layoutAlignSelf: 'STRETCH'
    })

    bindAsAuthored(graph, card.id, 'height', size.id)

    expect(sizings(graph, card)).toEqual(['FILL', 'FIXED'])
    expect(card.layoutAlignSelf).toBe('AUTO')
  })

  test('hugging text keeps hugging its height when its width binds', () => {
    const { graph, size, row } = sizeVariable()
    const label = graph.createNode('TEXT', row.id, {
      name: 'Label',
      text: 'Label',
      textAutoResize: 'WIDTH_AND_HEIGHT'
    })

    bindAsAuthored(graph, label.id, 'width', size.id)

    expect(label.textAutoResize).toBe('HEIGHT')
    expect(sizings(graph, label)).toEqual(['FIXED', 'HUG'])
  })

  test('an auto layout frame on the page stops hugging its bound width', () => {
    const { graph, size, page } = sizeVariable()
    const stack = graph.createNode('FRAME', page, {
      name: 'Stack',
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })

    bindAsAuthored(graph, stack.id, 'width', size.id)

    expect(sizings(graph, stack)).toEqual(['FIXED', 'HUG'])
    expect(stack.counterAxisSizing).toBe('FIXED')
  })

  test('minimum and maximum bindings leave hug and fill as they are', () => {
    const { graph, size, row } = sizeVariable()
    const hugging = graph.createNode('FRAME', row.id, {
      name: 'Hugging',
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })
    const filling = graph.createNode('FRAME', row.id, {
      name: 'Filling',
      layoutGrow: 1,
      layoutAlignSelf: 'STRETCH'
    })

    for (const field of ['minWidth', 'maxWidth', 'minHeight', 'maxHeight']) {
      bindAsAuthored(graph, hugging.id, field, size.id)
      bindAsAuthored(graph, filling.id, field, size.id)
    }

    expect(sizings(graph, hugging)).toEqual(['HUG', 'HUG'])
    expect(sizings(graph, filling)).toEqual(['FILL', 'FILL'])
  })

  test('a binding the document holds keeps the hug or fill it came with', () => {
    const { graph, size, row } = sizeVariable()
    const card = graph.createNode('FRAME', row.id, { name: 'Card', layoutGrow: 1 })

    graph.bindVariable(card.id, 'width', size.id)

    expect(layoutSizing(graph, card, 'HORIZONTAL')).toBe('FILL')
  })

  test('unbinding keeps the side fixed', () => {
    const { graph, size, row } = sizeVariable()
    const card = graph.createNode('FRAME', row.id, { name: 'Card', layoutGrow: 1 })
    bindAsAuthored(graph, card.id, 'width', size.id)

    graph.unbindVariable(card.id, 'width')

    expect(layoutSizing(graph, card, 'HORIZONTAL')).toBe('FIXED')
    expect(card.layoutGrow).toBe(0)
  })

  test('a layer inside an instance records the sizing it gave up as an override', () => {
    const { graph, size, page } = sizeVariable()
    const component = graph.createNode('COMPONENT', page, {
      name: 'Toolbar',
      width: 400,
      height: 40,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED'
    })
    graph.createNode('FRAME', component.id, { name: 'Slot', layoutGrow: 1 })
    const instance = expectDefined(graph.createInstance(component.id, page), 'instance')
    const slot = graph.getChildren(instance.id)[0]

    bindAsAuthored(graph, slot.id, 'width', size.id)

    expect(slot.layoutGrow).toBe(0)
    expect(hasInstanceOverride(instance.instanceOverrides, layerPath(slot), 'layoutGrow')).toBe(
      true
    )
  })

  test('a fixed layer inside an instance claims its fixed sizing when bound', () => {
    const { graph, size, page } = sizeVariable()
    const component = graph.createNode('COMPONENT', page, { name: 'Card' })
    graph.createNode('FRAME', component.id, {
      name: 'Body',
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED'
    })
    const instance = expectDefined(graph.createInstance(component.id, page), 'instance')
    const body = graph.getChildren(instance.id)[0]

    bindAsAuthored(graph, body.id, 'width', size.id)

    const overrides = expectDefined(graph.getNode(instance.id), 'instance').instanceOverrides
    expect(hasInstanceOverride(overrides, layerPath(body), 'primaryAxisSizing')).toBe(true)
  })
})
