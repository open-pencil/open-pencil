import { describe, expect, test } from 'bun:test'

import { uniq } from 'es-toolkit'

import { createLibraryRevision } from '@open-pencil/core/library'
import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { getSharedStyles } from '@open-pencil/scene-graph/shared-styles'
import { expectDefined } from '@open-pencil/test-support/assert'

import {
  createLibraryAssetSource,
  DocumentLibraryAssets,
  type EnabledLibraryRevision,
  type LibraryAssetEditor,
  type LibraryAssetTarget,
  stillEnabledRevisions
} from '@/app/libraries/assets'

const RED = { r: 1, g: 0, b: 0, a: 1 }

function solid(): Fill {
  return { type: 'SOLID', color: RED, opacity: 1, visible: true }
}

/** A library publishing a fill style and a color token that aliases another. */
async function library(libraryId = 'ds', name = 'Acme UI'): Promise<EnabledLibraryRevision> {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const brand = graph.createCollection('Brand')
  const red = graph.createVariable('red', 'COLOR', brand.id, RED)
  graph.createVariable('accent', 'COLOR', brand.id, { aliasId: red.id })
  graph.createVariable('radius', 'FLOAT', brand.id, 4)
  const style = graph.createNode('RECTANGLE', page.id, {
    name: 'Danger',
    sharedStyleType: 'FILL',
    fills: [solid()]
  })
  style.source.id = 'S:danger,'
  const revision = await createLibraryRevision({ libraryId, name, graph })
  return { libraryId, revision }
}

function sourceFor(graph: SceneGraph, enabled: EnabledLibraryRevision[]) {
  const changes: string[] = []
  const target: LibraryAssetTarget = { graph, enabled, changed: () => changes.push('changed') }
  return { source: createLibraryAssetSource(() => target), changes }
}

describe('library styles and variables for pickers', () => {
  test('offers a library’s styles and variables of the asked kind, named by library', async () => {
    const graph = new SceneGraph()
    const { source } = sourceFor(graph, [await library()])

    expect(source.styles('fill')).toEqual([
      expect.objectContaining({ libraryName: 'Acme UI', name: 'Danger' })
    ])
    expect(source.styles('text')).toEqual([])
    expect(
      source
        .variables(['COLOR'])
        .map((option) => option.name)
        .sort()
    ).toEqual(['accent', 'red'])
    const red = source.variables(['COLOR']).find((option) => option.name === 'red')
    expect(red).toMatchObject({ collection: 'Brand', color: RED })
    expect(source.variables(['FLOAT']).map((option) => option.name)).toEqual(['radius'])
  })

  test('keeps two libraries of the same name apart by their IDs', async () => {
    const { source } = sourceFor(new SceneGraph(), [
      await library('ds'),
      await library('ds-2'),
      // Named as another's heading would be, it still gets one of its own.
      await library('x', 'Acme UI (ds)')
    ])

    expect(source.styles('fill').map((option) => option.libraryName)).toEqual([
      'Acme UI (ds)',
      'Acme UI (ds-2)',
      'Acme UI (ds) (x)'
    ])
    expect(uniq(source.variables(['FLOAT']).map((option) => option.libraryName))).toEqual([
      'Acme UI (ds)',
      'Acme UI (ds-2)',
      'Acme UI (ds) (x)'
    ])
  })

  test('brings one in on use, and no longer offers what the file holds', async () => {
    const graph = new SceneGraph()
    const { source, changes } = sourceFor(graph, [await library()])
    const danger = source.styles('fill')[0]
    const accent = source.variables(['COLOR']).find((option) => option.name === 'accent')
    if (!danger || !accent) throw new Error('The library offers nothing')

    const styleId = expectDefined(source.importStyle(danger.id))
    const variableId = expectDefined(source.importVariable(accent.id))

    expect(getSharedStyles(graph, 'fill').map((style) => style.id)).toEqual([styleId])
    expect(graph.resolveColorVariable(variableId)).toEqual(RED)
    expect(changes).toEqual(['changed', 'changed'])
    // What came in is the file's now; the alias it brought is too.
    expect(source.styles('fill')).toEqual([])
    expect(source.variables(['COLOR'])).toEqual([])
  })

  test('offers a library variable again once its copy in the file is deleted', async () => {
    const graph = new SceneGraph()
    const { source } = sourceFor(graph, [await library()])
    const radius = source.variables(['FLOAT'])[0]
    const id = expectDefined(source.importVariable(expectDefined(radius).id))
    expect(source.variables(['FLOAT'])).toEqual([])

    // Deleted as Figma deletes one: kept for the layers bound to it, gone from every list.
    Object.assign(expectDefined(graph.variables.get(id)), { deleted: true })

    expect(source.variables(['FLOAT']).map((option) => option.name)).toEqual(['radius'])

    // Brought in again, the same copy comes back, so layers bound to it follow it again.
    const again = expectDefined(source.variables(['FLOAT'])[0])
    // Reported before it is rewritten, so undo can put the deleted copy back.
    const reported: string[] = []
    const stop = graph.observeNodeChanges({
      before: () => undefined,
      created: () => undefined,
      beforeRecord: (kind, recordId) => reported.push(`${kind}:${recordId}`)
    })
    expect(source.importVariable(again.id)).toBe(id)
    stop()
    expect(reported).toContain(`variable:${id}`)
    expect(graph.getLiveVariables().map((variable) => variable.id)).toEqual([id])
    expect(source.variables(['FLOAT'])).toEqual([])
  })

  test('brings back a collection the file deleted with the variable it brings', async () => {
    const graph = new SceneGraph()
    const { source } = sourceFor(graph, [await library()])
    const id = expectDefined(
      source.importVariable(expectDefined(source.variables(['FLOAT'])[0]).id)
    )
    const variable = expectDefined(graph.variables.get(id))
    const collection = expectDefined(graph.variableCollections.get(variable.collectionId))

    Object.assign(collection, { deleted: true })
    Object.assign(variable, { deleted: true })
    const again = expectDefined(source.variables(['FLOAT'])[0])

    expect(source.importVariable(again.id)).toBe(id)
    expect(collection.deleted).toBeUndefined()
    expect(graph.getLiveVariables().map((item) => item.id)).toEqual([id])
  })

  test('offers what a read through a stand-in for the active editor found', async () => {
    const enabled = await library()
    const graph = new SceneGraph()
    graph.enabledLibraries.set('ds', {
      libraryId: 'ds',
      revisionId: enabled.revision.manifest.revisionId,
      enabled: true
    })
    const editor: LibraryAssetEditor = { graph, requestRender: () => undefined }
    // App-level UI reads through an object that follows the active tab, never the tab's editor.
    const standIn: LibraryAssetEditor = { graph, requestRender: () => undefined }
    const assets = new DocumentLibraryAssets(() => editor)

    assets.remember(standIn, [enabled])

    expect(assets.source.styles('fill').map((style) => style.name)).toEqual(['Danger'])
  })

  test('offers nothing and brings nothing in without a document', async () => {
    const enabled = [await library()]
    const source = createLibraryAssetSource(() => null)
    const option = sourceFor(new SceneGraph(), enabled).source.styles('fill')[0]

    expect(source.styles('fill')).toEqual([])
    expect(source.importStyle(option?.id ?? '')).toBeUndefined()
  })

  test('offers a latest version standing in for the one the file uses until the file moves on', async () => {
    const latest = await library()
    const graph = new SceneGraph()
    const binding = { libraryId: 'ds', revisionId: 'unreadable', enabled: true }
    graph.enabledLibraries.set('ds', binding)
    const read = [{ ...latest, boundRevisionId: 'unreadable' }]

    const ids = () => stillEnabledRevisions(graph, read).map((item) => item.libraryId)

    expect(ids()).toEqual(['ds'])
    graph.enabledLibraries.set('ds', { ...binding, revisionId: 'another' })
    expect(ids()).toEqual([])
  })
})
