import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  getLayerOverride,
  recordInstanceOverride,
  renameKeptOverrides,
  setLayerOverride
} from '@open-pencil/scene-graph/instances'

import { fills, must, rectangles, swappable } from '../helpers/swappable'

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
    graph.bindVariable(must(graph.getChildren(offVariant.id)[0]).id, 'fills/0/color', blue.id)
    graph.swapInstanceComponent(instance.id, offVariant.id)
    expect(child('Bg').boundVariables).toEqual({ opacity: faint.id, 'fills/0/color': blue.id })
  })

  test('come back with the unit scale of a binding their overrides kept', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const collection = graph.createCollection('Size')
    const gap = graph.createVariable('Gap', 'FLOAT', collection.id, 4)
    const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Chip' })
    const small = graph.createNode('COMPONENT', set.id, { name: 'Size=Small' })
    graph.createNode('FRAME', small.id, { name: 'Row', width: 10, height: 10 })
    const large = graph.createNode('COMPONENT', set.id, { name: 'Size=Large' })
    const chip = must(graph.createInstance(small.id, pageId))
    const row = must(graph.getChildren(chip.id)[0])
    // The instance binds the row's spacing, at twice the variable's value.
    setLayerOverride(graph, row, 'boundVariables/itemSpacing')
    graph.updateNode(row.id, {
      boundVariables: { itemSpacing: gap.id },
      variableBindingScales: { itemSpacing: 2 },
      itemSpacing: 8
    })

    graph.swapInstanceComponent(chip.id, large.id)
    graph.swapInstanceComponent(chip.id, small.id)

    const restored = must(graph.getChildren(chip.id)[0])
    expect(restored.boundVariables.itemSpacing).toBe(gap.id)
    expect(restored.variableBindingScales.itemSpacing).toBe(2)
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
    const other = must(graph.createInstance(onVariant.id, graph.getPages()[0].id))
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
