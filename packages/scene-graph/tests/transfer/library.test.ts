import { expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { internalCanvas, sharedStyleLayers } from '@open-pencil/scene-graph/shared-styles'
import {
  applyGraphTransfer,
  captureTransferredState,
  prepareGraphTransfer,
  removeGraphTransfer
} from '@open-pencil/scene-graph/transfer'
import { expectDefined } from '@open-pencil/test-support/assert'
import { addLibraryFillStyle, solidFill } from '@open-pencil/test-support/library'

const RED: Color = { r: 1, g: 0, b: 0, a: 1 }
const BLUE: Color = { r: 0, g: 0, b: 1, a: 1 }

/**
 * A fragment as a paste from a library's document brings it: a layer using a library style and
 * one library variable, the variable's collection with a Light and a Dark mode under the
 * library's own IDs, and the layer set to Dark. `variable` names the variable the layer binds.
 */
function fragment(variable: 'Red' | 'Blue' = 'Red') {
  const source = new SceneGraph()
  source.addCollection({
    id: 'library:brand',
    name: 'Brand',
    key: 'collection-key',
    version: '1:1',
    modes: [
      { modeId: 'library:light', name: 'Light' },
      { modeId: 'library:dark', name: 'Dark' }
    ],
    defaultModeId: 'library:light',
    variableIds: []
  })
  const color = variable === 'Red' ? RED : BLUE
  source.addVariable({
    id: `library:${variable}`,
    name: `Brand/${variable}`,
    type: 'COLOR',
    collectionId: 'library:brand',
    key: `${variable}-key`,
    version: '1:2',
    description: '',
    hiddenFromPublishing: false,
    valuesByMode: { 'library:light': color, 'library:dark': color }
  })
  const style = addLibraryFillStyle(source, { key: 'style-key', version: '1:3', color: RED })
  const layer = source.createNode('RECTANGLE', source.getPages()[0].id, {
    name: 'Swatch',
    fills: solidFill(color),
    fillStyleId: expectDefined(style.source.id),
    boundVariables: { 'fills/0/color': `library:${variable}` },
    variableModes: { 'library:brand': 'library:dark' }
  })
  return { source, layer, dependencyPage: internalCanvas(source).id }
}

function paste(target: SceneGraph, variable: 'Red' | 'Blue' = 'Red') {
  const { source, layer, dependencyPage } = fragment(variable)
  const plan = prepareGraphTransfer({
    source,
    target,
    rootIds: [layer.id],
    dependencyPageIds: [dependencyPage],
    parentId: target.getPages()[0].id
  })
  applyGraphTransfer(target, plan)
  return { plan, layer: expectDefined(target.getNode(plan.rootIds[0])) }
}

function libraryStyles(graph: SceneGraph): SceneNode[] {
  return [...sharedStyleLayers(graph).values()].filter(
    (style) => style.source.fig.rawNodeFields.key === 'style-key'
  )
}

test('pasting a library style and variable again binds the copies the document holds', () => {
  const target = new SceneGraph()
  const first = paste(target).layer
  const second = paste(target).layer

  expect(target.variableCollections.size).toBe(1)
  expect(target.variables.size).toBe(1)
  expect(libraryStyles(target)).toHaveLength(1)
  expect(second.fillStyleId).toBe(expectDefined(first.fillStyleId))
  expect(second.boundVariables).toEqual(first.boundVariables)
  // The second layer keeps the mode it was set to, in the collection the document holds.
  expect(second.variableModes).toEqual(first.variableModes)
  const collection = [...target.variableCollections.values()][0]
  expect(
    collection.modes.find((mode) => mode.modeId === Object.values(second.variableModes)[0])?.name
  ).toBe('Dark')
})

test('pasting a style reuses the first copy of the same library version', () => {
  const target = new SceneGraph()
  const key = 'style-key'
  addLibraryFillStyle(target, { key, version: '1:2', color: BLUE })
  const matching = addLibraryFillStyle(target, { key, version: '1:3', color: RED })
  addLibraryFillStyle(target, { key, version: '1:3', color: RED })

  const { layer } = paste(target)

  expect(layer.fillStyleId).toBe(expectDefined(matching.source.id))
  expect(libraryStyles(target)).toHaveLength(3)
})

test('a library collection remembers its library modes, which a later paste pairs exactly', () => {
  const target = new SceneGraph()
  paste(target)
  const collection = [...target.variableCollections.values()][0]
  expect(collection.modes.every((mode) => mode.libraryModeId)).toBe(true)
  // Renamed in the document, the modes still pair with the library's by their link.
  for (const mode of collection.modes) mode.name = `${mode.name} (renamed)`
  paste(target)
  expect(target.variableCollections.size).toBe(1)
})

test('a variable new to a library collection the document holds joins it, until undone', () => {
  const target = new SceneGraph()
  paste(target, 'Red')
  const collection = [...target.variableCollections.values()][0]
  const red = collection.variableIds[0]
  const { plan, layer } = paste(target, 'Blue')
  const blue = expectDefined(target.variables.get(layer.boundVariables['fills/0/color'] ?? ''))
  expect(target.variableCollections.size).toBe(1)
  expect(blue.collectionId).toBe(collection.id)
  expect(collection.variableIds).toEqual([red, blue.id])
  const dark = Object.values(layer.variableModes)[0]
  expect(target.resolveColorVariableForNode(layer.id, blue.id)).toEqual(BLUE)
  expect(Object.keys(blue.valuesByMode).sort()).toEqual(
    collection.modes.map((mode) => mode.modeId).sort()
  )
  expect(collection.modes.some((mode) => mode.modeId === dark)).toBe(true)

  const captured = captureTransferredState(target, plan)
  removeGraphTransfer(target, captured)
  expect(target.variables.has(blue.id)).toBe(false)
  expect(collection.variableIds).toEqual([red])
  applyGraphTransfer(target, captured)
  expect(collection.variableIds).toEqual([red, blue.id])
})

test('the paste that brought a library collection stays while a later variable is in it', () => {
  const target = new SceneGraph()
  const red = paste(target, 'Red').plan
  const blue = paste(target, 'Blue')
  // The Blue layer leaves its mode to the collection, so only the variable names it.
  target.updateNode(blue.layer.id, { variableModes: {} })

  expect(() => removeGraphTransfer(target, captureTransferredState(target, red))).toThrow()
  removeGraphTransfer(target, captureTransferredState(target, blue.plan))
  removeGraphTransfer(target, captureTransferredState(target, red))
  expect(target.variableCollections.size).toBe(0)
  expect(target.variables.size).toBe(0)
})

test('a library copy whose modes do not pair becomes the document’s own instead', () => {
  const target = new SceneGraph()
  paste(target)
  const held = [...target.variableCollections.values()][0]
  // The library's Dark mode is unknown to the document's copy, which has only Light.
  held.modes = held.modes.slice(0, 1).map((mode) => ({ ...mode, libraryModeId: 'other' }))
  for (const variable of target.variables.values())
    variable.valuesByMode = { [held.modes[0].modeId]: RED }
  paste(target)
  const collections = [...target.variableCollections.values()]
  expect(collections).toHaveLength(2)
  expect(collections.filter((collection) => collection.key === 'collection-key')).toHaveLength(1)
  expect([...target.variables.values()].filter((variable) => variable.key)).toHaveLength(1)
})

/** A fragment from a document 0.17 saved: two copies of one library collection and variable. */
function pasteTwoCopies(target: SceneGraph) {
  const source = new SceneGraph()
  const layers = [0, 1].map((index) => {
    source.addCollection({
      id: `library:brand:${index}`,
      name: 'Brand',
      key: 'collection-key',
      version: '1:1',
      modes: [{ modeId: `library:light:${index}`, name: 'Light', libraryModeId: 'library:light' }],
      defaultModeId: `library:light:${index}`,
      variableIds: []
    })
    source.addVariable({
      id: `library:Red:${index}`,
      name: 'Brand/Red',
      type: 'COLOR',
      collectionId: `library:brand:${index}`,
      key: 'Red-key',
      version: '1:2',
      description: '',
      hiddenFromPublishing: false,
      valuesByMode: { [`library:light:${index}`]: RED }
    })
    return source.createNode('RECTANGLE', source.getPages()[0].id, {
      fills: solidFill(RED),
      boundVariables: { 'fills/0/color': `library:Red:${index}` }
    }).id
  })
  applyGraphTransfer(
    target,
    prepareGraphTransfer({
      source,
      target,
      rootIds: layers,
      dependencyPageIds: [],
      parentId: target.getPages()[0].id
    })
  )
}

const keyedCollections = (graph: SceneGraph) =>
  [...graph.variableCollections.values()].filter((collection) => collection.key)
const keyedVariables = (graph: SceneGraph) =>
  [...graph.variables.values()].filter((variable) => variable.key)

test('a paste bringing two copies of a library collection keeps one as the library’s', () => {
  const fresh = new SceneGraph()
  pasteTwoCopies(fresh)
  expect(keyedCollections(fresh)).toHaveLength(1)
  expect(keyedVariables(fresh)).toHaveLength(1)

  const holding = new SceneGraph()
  paste(holding)
  pasteTwoCopies(holding)
  expect(keyedCollections(holding)).toHaveLength(1)
  expect(keyedVariables(holding)).toHaveLength(1)
})
