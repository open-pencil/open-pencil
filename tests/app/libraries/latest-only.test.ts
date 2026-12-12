import { afterEach, describe, expect, test } from 'bun:test'

import {
  materializeLibraryAsset,
  MemoryLibraryCatalog,
  type ComponentLibraryRevision,
  type LibraryCatalog
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'

import { createEditorStore } from '@/app/editor/session'
import { LibraryService } from '@/app/libraries/service'

const editors: Array<ReturnType<typeof createEditorStore>> = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

/**
 * A library that serves only its latest version, as a library file does, on a machine that never
 * read the one the document uses.
 */
function latestOnly(catalog: MemoryLibraryCatalog): LibraryCatalog {
  return {
    listLibraries: () => catalog.listLibraries(),
    publishRevision: (input) => catalog.publishRevision(input),
    async getRevision(libraryId, revisionId): Promise<ComponentLibraryRevision> {
      const summary = (await catalog.listLibraries()).find(
        (library) => library.libraryId === libraryId
      )
      if (revisionId && revisionId !== summary?.latestRevisionId) {
        throw new Error(`Library revision not found: ${libraryId}/${revisionId}`)
      }
      return catalog.getRevision(libraryId, revisionId)
    }
  }
}

function library(width: number, label: string) {
  const graph = new SceneGraph()
  const button = graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Button',
    componentKey: 'button',
    width
  })
  graph.createNode('TEXT', button.id, { name: 'Label', text: label })
  return graph
}

async function documentBehindItsLibrary() {
  const catalog = new MemoryLibraryCatalog()
  const first = await catalog.publishRevision({
    libraryId: 'library',
    name: 'Library',
    graph: library(80, 'Old'),
    publishedAt: '2026-01-01T00:00:00Z'
  })
  await catalog.publishRevision({
    libraryId: 'library',
    name: 'Library',
    graph: library(120, 'New'),
    previousRevisionId: first.manifest.revisionId,
    publishedAt: '2026-01-02T00:00:00Z'
  })
  const graph = new SceneGraph()
  const { componentId } = materializeLibraryAsset(graph, first, 'button')
  const instance = graph.createInstance(componentId, graph.getPages()[0].id)
  if (!instance) throw new Error('Expected the instance')
  const editor = createEditorStore(graph)
  editors.push(editor)
  const service = new LibraryService(latestOnly(catalog))
  return { graph, instance, editor, service, first, catalog }
}

describe('a document whose library serves only its latest version', () => {
  test('lists the library and what its latest version changes', async () => {
    const { editor, service } = await documentBehindItsLibrary()
    expect(await service.refresh(editor)).toBe(true)
    expect(service.enabledAssets.value.map((asset) => asset.asset.key)).toEqual(['button'])
    expect(service.updates.value.map((update) => update.changes.length)).toEqual([1])
    const [group] = await service.getUpdateGroups(editor)
    expect(group?.assetKey).toBe('button')
  })

  test('lists the latest version for a file that keeps none of the version it uses', async () => {
    const { first, catalog } = await documentBehindItsLibrary()
    const graph = new SceneGraph()
    graph.enabledLibraries.set('library', {
      libraryId: 'library',
      revisionId: first.manifest.revisionId,
      enabled: true
    })
    const editor = createEditorStore(graph)
    editors.push(editor)
    const service = new LibraryService(latestOnly(catalog))

    expect(await service.refresh(editor)).toBe(true)
    expect(service.enabledAssets.value.map((asset) => asset.asset.key)).toEqual(['button'])
    expect(service.updates.value).toEqual([])
  })

  test('takes the update', async () => {
    const { graph, instance, editor, service } = await documentBehindItsLibrary()
    await service.refresh(editor)
    await service.applyUpdate(editor, 'library')
    expect(graph.getNode(instance.id)?.width).toBe(120)
    expect(service.updates.value).toEqual([])
  })
})
