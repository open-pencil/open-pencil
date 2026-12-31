import { describe, expect, test } from 'bun:test'

import { SceneGraph, type Stroke } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import {
  instanceLayerId,
  instanceMainComponent,
  recordInstanceOverride,
  setLayerOverride
} from '@open-pencil/scene-graph/instances'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

/**
 * A Chip whose width and whose bar's width are bound to a Size variable (S 100, L 200), drawn
 * in a Card, and a Card placed in mode L, as Figma draws a nested instance in its outer mode.
 */
function chipInLargeCard() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const collection = graph.createCollection('Size')
  const large = expectDefined(graph.createMode(collection.id, 'L'), 'mode')
  const width = graph.createVariable('Width', 'FLOAT', collection.id, 100)
  width.valuesByMode[large] = 200
  const chip = graph.createNode('COMPONENT', page, { name: 'Chip', width: 100, height: 20 })
  graph.bindVariable(chip.id, 'width', width.id)
  const bar = graph.createNode('RECTANGLE', chip.id, { name: 'Bar', width: 100, height: 4 })
  graph.bindVariable(bar.id, 'width', width.id)
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 300, height: 40 })
  expectDefined(graph.createInstance(chip.id, card.id), 'chip in card')
  const placed = expectDefined(graph.createInstance(card.id, page), 'placed card')
  // The placed card sets its own mode, as the editor and the reader record it.
  setLayerOverride(graph, placed, 'variableModes')
  graph.updateNode(placed.id, { variableModes: { [collection.id]: large } })
  reconcileVariableBindings(graph)
  const nested = () => expectDefined(graph.getChildren(placed.id)[0], 'nested chip')
  const nestedBar = () => expectDefined(graph.getChildren(nested().id)[0], 'nested bar')
  return { graph, chip, card, nested, nestedBar }
}

test('syncing an edited component keeps a bound number in the mode its copy sits in', () => {
  const { graph, chip, card, nested, nestedBar } = chipInLargeCard()
  expect([nested().width, nestedBar().width]).toEqual([200, 200])

  graph.updateNode(chip.id, { opacity: 0.9 })
  graph.syncInstancesTogether([chip.id, card.id])

  expect(nested().opacity).toBe(0.9)
  expect([nested().width, nestedBar().width]).toEqual([200, 200])
})

test('syncing a component that rebinds a number resolves its copies by the new binding', () => {
  const { graph, chip, card, nested } = chipInLargeCard()
  const collection = expectDefined([...graph.variableCollections.values()][0], 'collection')
  const large = expectDefined(
    collection.modes.find((mode) => mode.name === 'L'),
    'mode'
  ).modeId
  // 100 in either mode, so the copy in the card shows the component's own width.
  const flat = graph.createVariable('Flat', 'FLOAT', collection.id, 100)
  flat.valuesByMode[large] = 100
  graph.bindVariable(chip.id, 'width', flat.id)
  graph.syncInstancesTogether([chip.id, card.id])
  expect(nested().width).toBe(100)
  // The same value as the old binding in the component's mode, another in the card's.
  const wide = graph.createVariable('Wide', 'FLOAT', collection.id, 100)
  wide.valuesByMode[large] = 300
  graph.bindVariable(chip.id, 'width', wide.id)
  graph.syncInstancesTogether([chip.id, card.id])

  expect(nested().boundVariables.width).toBe(wide.id)
  expect(nested().width).toBe(300)
})

test('syncing a component that rebinds a number keeps the value its instance overrides', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const collection = graph.createCollection('Look')
  const faded = graph.createVariable('Faded', 'FLOAT', collection.id, 0.8)
  const dim = graph.createVariable('Dim', 'FLOAT', collection.id, 0.5)
  const chip = graph.createNode('COMPONENT', page, { name: 'Chip', width: 40, height: 20 })
  graph.bindVariable(chip.id, 'opacity', faded.id)
  reconcileVariableBindings(graph)
  const instance = expectDefined(graph.createInstance(chip.id, page), 'instance')
  setLayerOverride(graph, instance, 'opacity')
  graph.updateNode(instance.id, { opacity: 0.3 })

  graph.bindVariable(chip.id, 'opacity', dim.id)
  reconcileVariableBindings(graph, { subtrees: [chip.id] })
  graph.syncInstances(chip.id)

  expect(expectDefined(graph.getNode(instance.id), 'synced instance').opacity).toBe(0.3)
})

// Figma (desktop 126) keeps such a layer at its x and grows it, in the instance's mode and
// after the component changes: constraints place a layer when its parent resizes, not when
// its own bound size does.
test('syncing keeps a right-constrained layer at its x as its bound width grows', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const collection = graph.createCollection('Size')
  const large = expectDefined(graph.createMode(collection.id, 'L'), 'mode')
  const width = graph.createVariable('Width', 'FLOAT', collection.id, 100)
  width.valuesByMode[large] = 200
  const box = graph.createNode('COMPONENT', page, { name: 'Box', width: 300, height: 40 })
  const bar = graph.createNode('RECTANGLE', box.id, {
    name: 'Bar',
    x: 180,
    width: 100,
    height: 4,
    horizontalConstraint: 'MAX'
  })
  graph.bindVariable(bar.id, 'width', width.id)
  const placed = expectDefined(graph.createInstance(box.id, page), 'placed box')
  setLayerOverride(graph, placed, 'variableModes')
  graph.updateNode(placed.id, { variableModes: { [collection.id]: large } })
  reconcileVariableBindings(graph)

  graph.updateNode(box.id, { opacity: 0.9 })
  graph.syncInstances(box.id)

  const copy = expectDefined(graph.getChildren(placed.id)[0], 'bar copy')
  expect(copy.width).toBe(200)
  expect(copy.x).toBe(180)
})

test('syncing a component that changed its own mode resolves its copies in the new mode', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const collection = graph.createCollection('Size')
  const large = expectDefined(graph.createMode(collection.id, 'L'), 'mode')
  const width = graph.createVariable('Width', 'FLOAT', collection.id, 100)
  width.valuesByMode[large] = 200
  const chip = graph.createNode('COMPONENT', page, { name: 'Chip', width: 100, height: 20 })
  graph.bindVariable(chip.id, 'width', width.id)
  const instance = expectDefined(graph.createInstance(chip.id, page), 'instance')
  expect(instance.width).toBe(100)

  graph.updateNode(chip.id, { variableModes: { [collection.id]: large } })
  reconcileVariableBindings(graph, { subtrees: [chip.id] })
  graph.syncInstances(chip.id)

  const synced = expectDefined(graph.getNode(instance.id), 'synced instance')
  expect(synced.variableModes).toEqual({ [collection.id]: large })
  expect(synced.width).toBe(200)
})

test('syncing a component keeps a bound number its instance overrides', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const collection = graph.createCollection('Look')
  const faded = graph.createVariable('Faded', 'FLOAT', collection.id, 0.8)
  const chip = graph.createNode('COMPONENT', page, { name: 'Chip', width: 40, height: 20 })
  graph.bindVariable(chip.id, 'opacity', faded.id)
  reconcileVariableBindings(graph)
  const instance = expectDefined(graph.createInstance(chip.id, page), 'instance')
  setLayerOverride(graph, instance, 'opacity')
  graph.updateNode(instance.id, { opacity: 0.3 })

  graph.updateNode(chip.id, { width: 60 })
  graph.syncInstances(chip.id)

  const synced = expectDefined(graph.getNode(instance.id), 'synced instance')
  expect(synced.width).toBe(60)
  expect(synced.opacity).toBe(0.3)
})

const paint = (color: Color): Stroke => ({ ...colorToFill(color), weight: 1, align: 'INSIDE' })

test.each(['fills', 'strokes'] as const)(
  'syncing an outer instance keeps the literal %s it sets on a nested layer unbound',
  (list) => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const collection = graph.createCollection('Theme')
    const gray = { r: 0.5, g: 0.5, b: 0.5, a: 1 }
    const tone = graph.createVariable('Gray', 'COLOR', collection.id, gray)
    const inner = graph.createNode('COMPONENT', page, { name: 'Inner' })
    const shape = graph.createNode('RECTANGLE', inner.id, { name: 'Shape', [list]: [paint(gray)] })
    graph.bindVariable(shape.id, `${list}/0/color`, tone.id)
    const outer = graph.createNode('COMPONENT', page, { name: 'Outer' })
    expectDefined(graph.createInstance(inner.id, outer.id), 'inner in outer')
    const placed = expectDefined(graph.createInstance(outer.id, page), 'placed outer')
    const nested = () =>
      expectDefined(
        graph.getChildren(expectDefined(graph.getChildren(placed.id)[0], 'nested inner').id)[0],
        'shape'
      )
    const literal = [paint({ r: 0.1, g: 0.2, b: 0.3, a: 1 })]
    // The outer instance claims the shape's paints; the shape itself binds nothing.
    graph.updateNode(nested().id, { [list]: literal, boundVariables: {} })
    setLayerOverride(graph, nested(), list, literal)

    graph.syncInstance(placed.id)

    expect(nested().boundVariables).toEqual({})
    expect(nested()[list][0].color).toEqual(literal[0].color)
  }
)

test('a copy with a stroke paint of its own keeps its component’s new weight through every edit', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  const line = graph.createNode('RECTANGLE', card.id, {
    strokes: [paint({ r: 0, g: 0, b: 1, a: 1 })]
  })
  const instance = expectDefined(graph.createInstance(card.id, page), 'instance')
  const copy = graph.getChildren(instance.id)[0]
  graph.updateNode(copy.id, { strokes: [paint({ r: 1, g: 0, b: 0, a: 1 })] })
  recordInstanceOverride(graph, copy.id, ['strokes'])
  graph.updateNode(line.id, { strokeWeight: 5 })

  for (const opacity of [0.9, 0.8, 0.7]) {
    graph.updateNode(line.id, { opacity })
    graph.syncInstances(card.id)
    expect(copy.strokes).toMatchObject([{ color: { r: 1, b: 0 }, weight: 5 }])
  }
})

// Figma (desktop, 2026-11-07): a copy in an instance resized to 113.3×57.1, then synced after its
// component's layer changes, scales by the exact ratio; one Left & right stretched past zero in a
// 70-wide instance stays turned over.
test('syncing places copies by their constraints, exactly, and keeps them turned over', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const box = graph.createNode('COMPONENT', page, { name: 'Box', width: 100, height: 50 })
  const dot = graph.createNode('RECTANGLE', box.id, {
    x: 0.7,
    y: 3.75,
    width: 22.6,
    height: 16.5,
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE'
  })
  const bar = graph.createNode('RECTANGLE', box.id, {
    x: 10,
    y: 30,
    width: 20,
    height: 10,
    horizontalConstraint: 'STRETCH'
  })
  const resized = (width: number, height: number) => {
    const instance = expectDefined(graph.createInstance(box.id, page), 'instance')
    for (const field of ['width', 'height']) setLayerOverride(graph, instance, field)
    graph.updateNode(instance.id, { width, height })
    return instance
  }
  const scaled = resized(113.3, 57.1)
  const narrow = resized(70, 57.1)

  graph.updateNode(dot.id, { x: 1.3, width: 22.9 })
  graph.updateNode(bar.id, { y: 31 })
  graph.syncInstances(box.id)

  const round = (value: number) => Math.round(value * 1e4) / 1e4
  const dotCopy = expectDefined(graph.getChildren(scaled.id)[0], 'dot copy')
  expect([dotCopy.x, dotCopy.y, dotCopy.width, dotCopy.height].map(round)).toEqual([
    1.4729, 4.2825, 25.9457, 18.843
  ])
  const barCopy = expectDefined(graph.getChildren(narrow.id)[1], 'bar copy')
  expect(barCopy).toMatchObject({ x: 0, y: 31, width: 10, height: 10, flipX: true })
})

test('a boolean in a resized instance keeps its box when its constraints keep its operands', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 300, height: 220 })
  // A subtraction whose result is smaller than its operands' bounds, which only the renderer knows.
  const boolean = graph.createNode('BOOLEAN_OPERATION', card.id, {
    x: 40,
    y: 40,
    width: 30,
    height: 60,
    booleanOperation: 'SUBTRACT'
  })
  graph.createNode('RECTANGLE', boolean.id, { width: 60, height: 60 })
  graph.createNode('RECTANGLE', boolean.id, { x: 30, width: 30, height: 60 })
  const instance = expectDefined(graph.createInstance(card.id, page), 'instance')
  for (const field of ['width', 'height']) setLayerOverride(graph, instance, field)
  graph.updateNode(instance.id, { width: 400, height: 300 })

  graph.updateNode(card.id, { opacity: 0.9 })
  graph.syncInstances(card.id)

  const copy = expectDefined(graph.getChildren(instance.id)[0], 'boolean copy')
  expect([copy.x, copy.y, copy.width, copy.height]).toEqual([40, 40, 30, 60])
})

/** An instance whose label copy overrides its text, with the label then replaced by a namesake. */
function replacedLabel(text: string) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, { name: 'Button' })
  const old = graph.createNode('TEXT', component.id, { name: 'Label', text: 'Old' })
  const instance = graph.createInstance(component.id, page)
  const copy = instance ? graph.getChildren(instance.id)[0] : undefined
  if (!instance || !copy) throw new Error('Expected the instance and its copy')
  graph.updateNode(copy.id, { text: 'Edited' })
  setLayerOverride(graph, copy, 'text')
  const label = graph.createNode('TEXT', component.id, { name: 'Label', text })
  graph.deleteNode(old.id)
  return { graph, component, instance, copy, label }
}

// Copies are matched to their layers by id, never by name: a namesake that replaces a layer is
// another layer, as in Figma, so the copy of the old one goes with what it overrode.
describe('instance sync', () => {
  test('gives a namesake that replaces a layer a copy of its own', () => {
    const { graph, component, instance, copy, label } = replacedLabel('New')
    const oldId = copy.id

    graph.syncInstances(component.id)

    const [synced] = graph.getChildren(instance.id)
    expect(synced?.id).toBe(instanceLayerId(instance.id, [label.id]))
    expect(synced?.text).toBe('New')
    expect(graph.getNode(oldId)).toBeUndefined()
    expect(instance.instanceOverrides.layers.size).toBe(0)
  })
})

test('a frame in an instance follows the auto layout version of its component', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, { width: 100, height: 40 })
  const row = graph.createNode('FRAME', component.id, {
    layoutMode: 'HORIZONTAL',
    shrinksPastPadding: true
  })
  const instance = expectDefined(graph.createInstance(component.id, page), 'instance')
  const copy = () => expectDefined(graph.getChildren(instance.id)[0], 'copy')
  expect(copy().shrinksPastPadding).toBe(true)

  graph.updateNode(copy().id, { shrinksPastPadding: true })
  recordInstanceOverride(graph, copy().id, ['shrinksPastPadding'])
  graph.updateNode(row.id, { shrinksPastPadding: false })
  graph.syncInstances(component.id)

  expect(copy().shrinksPastPadding).toBe(false)
})

function legacyRowComponent(shrinksPastPadding: boolean) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, {
    layoutMode: 'HORIZONTAL',
    shrinksPastPadding
  })
  return { graph, page, component }
}

test('an instance takes the auto layout version of its component', () => {
  const { graph, page, component } = legacyRowComponent(true)
  expect(
    expectDefined(graph.createInstance(component.id, page), 'instance').shrinksPastPadding
  ).toBe(true)
})

test('syncing gives an instance the auto layout version its component changed to', () => {
  const { graph, page, component } = legacyRowComponent(false)
  const instance = expectDefined(graph.createInstance(component.id, page), 'instance')
  graph.updateNode(component.id, { shrinksPastPadding: true })
  graph.syncInstances(component.id)
  expect(instance.shrinksPastPadding).toBe(true)
})

test('a swapped nested instance keeps the auto layout version of the component it shows', () => {
  const { graph, page, component: legacy } = legacyRowComponent(true)
  const current = graph.createNode('COMPONENT', page, { layoutMode: 'HORIZONTAL' })
  const card = graph.createNode('COMPONENT', page, { width: 200, height: 80 })
  expectDefined(graph.createInstance(legacy.id, card.id), 'nested')
  const instance = expectDefined(graph.createInstance(card.id, page), 'instance')
  const copy = expectDefined(graph.getChildren(instance.id)[0], 'copy')
  graph.swapInstanceComponent(copy.id, current.id)
  expect(expectDefined(graph.getNode(copy.id), 'swapped').shrinksPastPadding).toBe(false)

  graph.syncInstances(card.id)

  expect(expectDefined(graph.getNode(copy.id), 'swapped').shrinksPastPadding).toBe(false)
})

test('swapping the outer instance gives its nested row the auto layout version of the new row', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const legacy = graph.createNode('COMPONENT', page, {
    layoutMode: 'HORIZONTAL',
    shrinksPastPadding: true
  })
  const current = graph.createNode('COMPONENT', page, { layoutMode: 'HORIZONTAL' })
  const first = graph.createNode('COMPONENT', page, { name: 'First' })
  const second = graph.createNode('COMPONENT', page, { name: 'Second' })
  graph.updateNode(expectDefined(graph.createInstance(legacy.id, first.id), 'legacy row').id, {
    name: 'Row'
  })
  graph.updateNode(expectDefined(graph.createInstance(current.id, second.id), 'current row').id, {
    name: 'Row'
  })
  const instance = expectDefined(graph.createInstance(first.id, page), 'instance')
  const row = () => expectDefined(graph.getChildren(instance.id)[0], 'row')
  expect(row().shrinksPastPadding).toBe(true)

  graph.swapInstanceComponent(instance.id, second.id)

  expect(instanceMainComponent(graph, row())?.id).toBe(current.id)
  expect(row().shrinksPastPadding).toBe(false)
})
