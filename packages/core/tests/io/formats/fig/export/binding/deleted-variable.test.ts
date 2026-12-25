import { expect, test } from 'bun:test'

import { open } from '#core-tests/helpers/fig/archive'
import { aliasGuids, savedRecord } from '#core-tests/helpers/fig/saved-records'

import { createEditor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'
import {
  exportFigFile,
  populateAllFigPages,
  populateFigPage
} from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { layerNamed, pageNamed } from '@open-pencil/test-support/traversal'

import { parseFigFileViaWorker } from '#core/io/formats/fig/read'
import {
  createFigPopulationWorker,
  releaseFigPopulationWorker
} from '#core/kiwi/fig/population/client'
import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'

// Figma keeps a deleted variable as a soft-deleted record: layers on every page stay bound to it.

const RADIUS = 8

async function archiveHoldingItsVariables() {
  await initCodec()
  const source = new SceneGraph()
  const first = source.getPages()[0]
  const component = source.createNode('COMPONENT', first.id, { name: 'Card' })
  source.createNode('RECTANGLE', component.id, { name: 'Box', width: 40 })
  const local = source.createNode('RECTANGLE', first.id, { name: 'Local', width: 40 })
  const placedPage = source.addPage('Placed')
  const loose = source.createNode('RECTANGLE', placedPage.id, { name: 'Loose', width: 30 })
  const collection = source.createCollection('Local variables')
  const radius = source.createVariable('Radius', 'FLOAT', collection.id, RADIUS)
  const kept = source.createVariable('Kept', 'FLOAT', collection.id, 2)
  const instance = expectDefined(
    source.createInstance(component.id, placedPage.id, { name: 'Placed card' }),
    'instance'
  )
  const editor = createEditor({ graph: source })
  const box = source.getChildren(instance.id)[0]
  editor.bindVariable(box.id, 'cornerRadius', radius.id)
  editor.bindVariable(box.id, 'strokeWeight', kept.id)
  editor.bindVariable(local.id, 'cornerRadius', radius.id)
  editor.bindVariable(loose.id, 'cornerRadius', radius.id)
  editor.bindVariable(loose.id, 'strokeWeight', kept.id)
  const bytes = await exportFigFile(source)
  const guids = new Map(
    parseFigBuffer(bytes.slice().buffer).nodeChanges.flatMap((record) =>
      record.guid && (record.type === 'VARIABLE' || record.type === 'VARIABLE_SET')
        ? [[record.name, guidToString(record.guid)]]
        : []
    )
  )
  return {
    bytes,
    radius: expectDefined(guids.get('Radius'), 'radius'),
    kept: expectDefined(guids.get('Kept'), 'kept'),
    collection: expectDefined(guids.get('Local variables'), 'collection')
  }
}

async function openWithRadiusDeleted() {
  const { bytes, radius, kept, collection } = await archiveHoldingItsVariables()
  const graph = await open(bytes)
  const editor = createEditor({ graph })
  editor.removeVariable(radius)
  return { graph, editor, radius, kept, collection }
}

function expectLooseBound(graph: SceneGraph, radius: string, kept: string) {
  expect(layerNamed(graph, 'Loose').boundVariables).toEqual({
    cornerRadius: radius,
    strokeWeight: kept
  })
}

async function expectSavedBound(saved: Uint8Array, radius: string, kept: string) {
  expect(savedRecord(saved, 'Radius').isSoftDeleted).toBe(true)
  expect(savedRecord(saved, 'Kept').isSoftDeleted).toBeFalsy()
  for (const name of ['Placed card', 'Loose']) {
    expect(aliasGuids(savedRecord(saved, name))).toEqual(expect.arrayContaining([radius, kept]))
  }
  expect(aliasGuids(savedRecord(saved, 'Local'))).toContain(radius)

  const reopened = await open(saved)
  expect(reopened.variables.get(radius)?.deleted).toBe(true)
  expect(reopened.getLiveVariables().map((variable) => variable.name)).toEqual(['Kept'])
  populateAllFigPages(reopened)
  expectLooseBound(reopened, radius, kept)
  expect(layerNamed(reopened, 'Local').boundVariables.cornerRadius).toBe(radius)
}

test('a page opened after a variable is deleted keeps its layers bound to it', async () => {
  const { graph, radius, kept } = await openWithRadiusDeleted()
  populateFigPage(graph, pageNamed(graph, 'Placed').id)

  expectLooseBound(graph, radius, kept)
  expect(graph.resolveVariableForNode(layerNamed(graph, 'Loose').id, radius)).toBe(RADIUS)
  expect(graph.getLiveVariables().map((variable) => variable.name)).toEqual(['Kept'])
})

test('a deleted variable stays bound on the page loaded when it was deleted', async () => {
  const { graph, radius } = await openWithRadiusDeleted()

  const local = layerNamed(graph, 'Local')
  expect(local.boundVariables.cornerRadius).toBe(radius)
  expect(local.cornerRadius).toBe(RADIUS)
})

test('a save that leaves a page unopened keeps the deleted variable and its bindings', async () => {
  const { graph, radius, kept } = await openWithRadiusDeleted()

  await expectSavedBound(await exportFigFile(graph), radius, kept)
})

test('a save after a page opened keeps the deleted variable and its bindings', async () => {
  const { graph, radius, kept } = await openWithRadiusDeleted()
  populateFigPage(graph, pageNamed(graph, 'Placed').id)

  await expectSavedBound(await exportFigFile(graph), radius, kept)
})

test('a save that loads a page for an edited component keeps the deleted variable bound', async () => {
  const { graph, radius, kept } = await openWithRadiusDeleted()
  graph.updateNode(layerNamed(graph, 'Box').id, { width: 60 })

  await expectSavedBound(await exportFigFile(graph), radius, kept)
})

test('a whole save keeps the deleted variable and its bindings', async () => {
  const { graph, radius, kept } = await openWithRadiusDeleted()
  releaseFigArchive(graph)

  await expectSavedBound(await exportFigFile(graph), radius, kept)
})

test('the population worker loads a page bound to a deleted variable', async () => {
  const { bytes, radius, kept } = await archiveHoldingItsVariables()
  const graph = await parseFigFileViaWorker(bytes.slice().buffer, { populate: 'first-page' })
  try {
    createEditor({ graph }).removeVariable(radius)
    expect(await createFigPopulationWorker(graph)?.populate(pageNamed(graph, 'Placed').id)).toBe(
      true
    )

    expectLooseBound(graph, radius, kept)
    await expectSavedBound(await exportFigFile(graph), radius, kept)
  } finally {
    releaseFigPopulationWorker(graph)
  }
}, 20000)

test('undo brings a deleted variable back in its place and redo deletes it again', async () => {
  const { graph, editor, radius, kept, collection } = await openWithRadiusDeleted()
  populateFigPage(graph, pageNamed(graph, 'Placed').id)
  const order = () => graph.variableCollections.get(collection)?.variableIds

  editor.undoAction()
  expect(graph.variables.get(radius)?.deleted).toBeUndefined()
  expect(order()).toEqual([radius, kept])
  expectLooseBound(graph, radius, kept)

  editor.redoAction()
  expect(graph.variables.get(radius)?.deleted).toBe(true)
  expect(order()).toEqual([kept])
  expectLooseBound(graph, radius, kept)
})

test('a deleted collection deletes its variables and keeps the layers bound to them', async () => {
  const { bytes, radius, kept, collection } = await archiveHoldingItsVariables()
  const graph = await open(bytes)
  createEditor({ graph }).removeCollection(collection)

  expect(graph.variableCollections.get(collection)?.deleted).toBe(true)
  expect(graph.getLiveVariables()).toEqual([])
  populateFigPage(graph, pageNamed(graph, 'Placed').id)
  expectLooseBound(graph, radius, kept)

  const saved = await exportFigFile(graph)
  expect(savedRecord(saved, 'Local variables').isSoftDeleted).toBe(true)
  expect(savedRecord(saved, 'Kept').isSoftDeleted).toBe(true)
  const reopened = await open(saved)
  expect(reopened.variableCollections.get(collection)?.deleted).toBe(true)
  expect(reopened.variables.get(kept)?.deleted).toBe(true)
  populateAllFigPages(reopened)
  expectLooseBound(reopened, radius, kept)
})

test('a text opened after a variable is deleted keeps its ranges bound to it', async () => {
  await initCodec()
  const source = new SceneGraph()
  const text = source.createNode('TEXT', source.addPage('Notes').id, {
    name: 'Note',
    text: 'Hello world'
  })
  const collection = source.createCollection('Local variables')
  const size = source.createVariable('Size', 'FLOAT', collection.id, 11)
  const api = new FigmaAPI(source)
  const node = expectDefined(api.getNodeById(text.id), 'text')
  if (node.type !== 'TEXT') {
    throw new Error('Expected a text')
  }
  node.setRangeBoundVariable(0, 5, 'fontSize', api.variables.getVariableById(size.id))
  const bytes = await exportFigFile(source)
  const sizeGuid = guidToString(expectDefined(savedRecord(bytes, 'Size').guid, 'size'))
  const graph = await open(bytes)
  createEditor({ graph }).removeVariable(sizeGuid)
  populateFigPage(graph, pageNamed(graph, 'Notes').id)

  const saved = await exportFigFile(graph)

  expect(aliasGuids(savedRecord(saved, 'Note'))).toContain(sizeGuid)
  expect(savedRecord(saved, 'Size').isSoftDeleted).toBe(true)
})
