import { afterEach, beforeAll, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { sharedStyleLayers } from '@open-pencil/scene-graph/shared-styles'
import { expectDefined } from '@open-pencil/test-support/assert'
import { addLibraryFillStyle, solidFill } from '@open-pencil/test-support/library'

beforeAll(initCodec)

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

function opened(graph: SceneGraph): Editor {
  const editor = createEditor({ graph })
  editors.push(editor)
  return editor
}

const RED: Color = { r: 1, g: 0, b: 0, a: 1 }

/** A document's layer using a library style and a library variable, copied as its own. */
async function copiedLibraryLayer() {
  const graph = new SceneGraph()
  graph.addCollection({
    id: 'brand',
    name: 'Brand',
    key: 'collection-key',
    version: '1:1',
    modes: [{ modeId: 'light', name: 'Light', libraryModeId: 'library:light' }],
    defaultModeId: 'light',
    variableIds: []
  })
  graph.addVariable({
    id: 'red',
    name: 'Brand/Red',
    type: 'COLOR',
    collectionId: 'brand',
    key: 'red-key',
    version: '1:2',
    description: '',
    hiddenFromPublishing: false,
    valuesByMode: { light: RED }
  })
  const style = addLibraryFillStyle(graph, { key: 'style-key', version: '1:3', color: RED })
  const layer = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    name: 'Swatch',
    fills: solidFill(RED),
    fillStyleId: expectDefined(style.source.id),
    boundVariables: { 'fills/0/color': 'red' }
  })
  const editor = opened(graph)
  editor.select([layer.id])
  return expectDefined((await editor.prepareCopy()).snapshot)
}

function keyedStyles(graph: SceneGraph): SceneNode[] {
  return [...sharedStyleLayers(graph).values()].filter(
    (style) => style.source.fig.rawNodeFields.key === 'style-key'
  )
}

function swatches(graph: SceneGraph): SceneNode[] {
  return [...graph.getAllNodes()].filter((node) => node.name === 'Swatch')
}

test('pasting a library style and variable from another document again reuses the copies', async () => {
  const snapshot = await copiedLibraryLayer()
  const target = new SceneGraph()
  const editor = opened(target)
  await editor.pasteSnapshot(snapshot)
  await editor.pasteSnapshot(snapshot)

  expect(keyedStyles(target)).toHaveLength(1)
  expect(target.variableCollections.size).toBe(1)
  expect(target.variables.size).toBe(1)
  const [first, second] = swatches(target)
  expect(second.fillStyleId).toBe(expectDefined(first.fillStyleId))
  expect(second.boundVariables).toEqual(first.boundVariables)

  // Undoing the second paste leaves the copies the first one brought.
  editor.undo.undo()
  expect(swatches(target)).toHaveLength(1)
  expect(keyedStyles(target)).toHaveLength(1)
  expect(target.variables.size).toBe(1)
})
