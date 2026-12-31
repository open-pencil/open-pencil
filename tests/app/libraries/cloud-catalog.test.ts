import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import 'fake-indexeddb/auto'
import { uniq } from 'es-toolkit'

import { cloudChecksum, type CloudObjectFetch } from '@open-pencil/cloud/client'
import type { CloudLibrary } from '@open-pencil/cloud/contract'
import {
  LibraryRevisionConflictError,
  LibraryRevisionIntegrityError,
  readPublishedLibraryRevision,
  readSourceLibraryPublication,
  writeSourceLibraryPublication
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'

import { createEditorStore } from '@/app/editor/session'
import {
  CloudLibraryCatalog,
  CloudLibraryTakenError,
  type CloudLibraryCatalogTarget
} from '@/app/libraries/catalog/cloud'
import { LibraryService } from '@/app/libraries/service'

import { closeLibraryCaches, isolatedLibraryCache } from '#tests/helpers/libraries/cache'

afterEach(closeLibraryCaches)

const WORKSPACE = 'workspace'
const EXPIRES = '2027-01-01T00:00:00.000Z'

/** A Cloud workspace as its library routes answer, with an object store behind them. */
function memoryWorkspace() {
  const objects = new Map<string, Uint8Array>()
  const uploads = new Map<string, { checksum: string; key: string }>()
  const published: (CloudLibrary & { key: string; checksum: string; byteSize: number })[] = []
  const objectFetch: CloudObjectFetch = async (url, init) => {
    if (init.method === 'PUT') {
      objects.set(url, new Uint8Array(await new Response(init.body).arrayBuffer()))
      return new Response(null, { status: 200 })
    }
    const bytes = objects.get(url)
    return bytes ? new Response(bytes.slice()) : new Response(null, { status: 404 })
  }
  const newest = (libraryId: string) =>
    published.findLast((library) => library.libraryId === libraryId)
  const client: CloudLibraryCatalogTarget['client'] = {
    async listWorkspaceLibraries() {
      const ids = uniq(published.map((library) => library.libraryId))
      return ids.flatMap((id) => newest(id) ?? [])
    },
    async getWorkspaceLibrary(_workspaceId, libraryId, revisionId) {
      const library = revisionId
        ? published.find((item) => item.libraryId === libraryId && item.revisionId === revisionId)
        : newest(libraryId)
      if (!library) throw new Error('not found')
      return {
        library,
        checksum: library.checksum,
        byteSize: library.byteSize,
        download: { url: library.key, method: 'GET', headers: {}, expiresAt: EXPIRES }
      }
    },
    async createLibraryUpload(documentId, input) {
      const id = crypto.randomUUID()
      const key = `https://objects.example.com/${documentId}/${id}.json`
      uploads.set(id, { checksum: input.checksum, key })
      return {
        id,
        upload: { kind: 'single', url: key, method: 'PUT', headers: {}, expiresAt: EXPIRES }
      }
    },
    async publishLibrary(documentId, versionId, input) {
      const upload = uploads.get(input.uploadId)
      const bytes = upload && objects.get(upload.key)
      if (!upload || !bytes || (await cloudChecksum(bytes)) !== input.checksum) {
        throw new Error('invalid upload')
      }
      const library = {
        ...input.library,
        available: true,
        publishedAt: EXPIRES,
        documentId,
        versionId,
        key: upload.key,
        checksum: input.checksum,
        byteSize: bytes.byteLength
      }
      published.push(library)
      return library
    }
  }
  let unreachable = false
  const listed = client.listWorkspaceLibraries
  client.listWorkspaceLibraries = async (workspaceId) => {
    if (unreachable) throw new Error('offline')
    return listed(workspaceId)
  }
  return {
    client,
    objectFetch,
    objects,
    published,
    /** Moves a document to Trash: its libraries stay listed for their IDs, unavailable. */
    trash(documentId: string) {
      for (const library of published)
        if (library.documentId === documentId) library.available = false
    },
    goOffline() {
      unreachable = true
    }
  }
}

function sourceGraph() {
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Button', componentKey: 'button' })
  return graph
}

/** A catalog publishing from `documentId`, recording each version it names. */
function catalogFor(workspace: ReturnType<typeof memoryWorkspace>, documentId: string) {
  const named: string[] = []
  const catalog = new CloudLibraryCatalog({
    client: workspace.client,
    workspaceId: WORKSPACE,
    objectFetch: workspace.objectFetch,
    publisher: {
      documentId,
      async nameVersion(input) {
        named.push(input.name)
        return { id: crypto.randomUUID() }
      }
    }
  })
  return { catalog, named }
}

describe('Cloud library catalog', () => {
  test('answers with the version its reader holds only while the library’s file is intact', async () => {
    const workspace = memoryWorkspace()
    const { catalog } = catalogFor(workspace, 'design-system')
    const input = { libraryId: 'kit', name: 'Kit', graph: sourceGraph() }
    const { revisionId } = (await catalog.publishRevision(input)).manifest
    const held = await catalog.getRevision('kit')
    const asked: string[] = []
    const holds = async (id: string) => {
      asked.push(id)
      return held
    }

    expect(await catalog.getRevision('kit', revisionId, holds)).toBe(held)
    expect(await catalog.getRevision('kit', undefined, holds)).toBe(held)
    expect(asked).toEqual([revisionId, revisionId])
    const read = await catalog.getRevision('kit', revisionId, async () => null)
    expect(read).not.toBe(held)
    expect(read.manifest).toEqual(held.manifest)

    for (const [key, bytes] of workspace.objects) {
      const damaged = bytes.slice()
      damaged[0] ^= 1
      workspace.objects.set(key, damaged)
    }
    await expect(catalog.getRevision('kit', revisionId, holds)).rejects.toBeInstanceOf(
      LibraryRevisionIntegrityError
    )
  })

  test('reads a library another workspace publishes alike by its own name', async () => {
    const cache = isolatedLibraryCache()
    const read = async (workspaceId: string, name: string) => {
      const { catalog } = catalogFor(memoryWorkspace(), workspaceId)
      const input = { libraryId: 'kit', name, graph: sourceGraph() }
      const { revisionId } = (await catalog.publishRevision(input)).manifest
      const service = new LibraryService(undefined, cache)
      service.places.useWorkspaces(() => ({
        catalog,
        location: { kind: 'cloud', origin: 'https://cloud.example.com', workspaceId }
      }))
      const editor = createEditorStore()
      await service.refresh(editor)
      const { manifest } = await service.catalogOf(editor).getRevision('kit', revisionId)
      editor.dispose()
      return manifest
    }
    const first = await read('first', 'Kit')
    const second = await read('second', 'Other kit')

    expect(second.revisionId).toBe(first.revisionId)
    expect([first.name, second.name]).toEqual(['Kit', 'Other kit'])
  })

  test('keeps a version it read once, and reads it from this computer after a reload', async () => {
    const workspace = memoryWorkspace()
    const { catalog } = catalogFor(workspace, 'design-system')
    await catalog.publishRevision({ libraryId: 'kit', name: 'Kit', graph: sourceGraph() })
    const cache = isolatedLibraryCache()
    const kept = spyOn(cache, 'cacheRevision')
    const read = spyOn(cache, 'getRevisionOfFile')
    // Each has nothing in memory, as the app after a reload.
    const session = () => {
      const service = new LibraryService(undefined, cache)
      service.places.useWorkspaces(() => ({
        catalog,
        location: { kind: 'cloud', origin: 'https://cloud.example.com', workspaceId: WORKSPACE }
      }))
      return service
    }
    const editor = createEditorStore()
    const first = session()
    await first.refresh(editor)
    await first.enable(editor, 'kit')
    kept.mockClear()
    read.mockClear()

    const reloaded = session()
    await reloaded.refresh(editor)
    expect(reloaded.enabledAssets.value.map((asset) => asset.asset.key)).toEqual(['button'])
    expect(read).toHaveBeenCalledTimes(1)
    expect(kept).not.toHaveBeenCalled()

    // One this computer can't read back comes from its library, and is kept again.
    read.mockRejectedValue(new Error('The database could not be opened'))
    const uncached = session()
    await uncached.refresh(editor)
    expect(uncached.enabledAssets.value.map((asset) => asset.asset.key)).toEqual(['button'])
    expect(kept).toHaveBeenCalledTimes(1)
    editor.dispose()
  })

  test('publishes a revision on a version it names, and reads back the revision', async () => {
    const workspace = memoryWorkspace()
    const { catalog, named } = catalogFor(workspace, 'brand-document')
    const revision = await catalog.publishRevision({
      libraryId: 'design-system',
      name: 'Design system',
      graph: sourceGraph(),
      publishedAt: '2026-01-01T00:00:00.000Z'
    })

    expect(named).toEqual(['Design system'])
    expect(workspace.published).toMatchObject([
      {
        libraryId: 'design-system',
        revisionId: revision.manifest.revisionId,
        previousRevisionId: null,
        assetCount: 1,
        documentId: 'brand-document'
      }
    ])
    expect(await catalog.listLibraries()).toMatchObject([
      { libraryId: 'design-system', latestRevisionId: revision.manifest.revisionId }
    ])
    const restored = await catalog.getRevision('design-system')
    expect(restored.manifest).toEqual(revision.manifest)
    expect([...restored.graph.getAllNodes()].some((node) => node.componentKey === 'button')).toBe(
      true
    )
  })

  test('names no version for a publication the workspace refuses', async () => {
    const workspace = memoryWorkspace()
    const { catalog } = catalogFor(workspace, 'brand-document')
    await catalog.publishRevision({
      libraryId: 'design-system',
      name: 'Design system',
      graph: sourceGraph()
    })

    const other = catalogFor(workspace, 'copy-of-brand')
    await expect(
      other.catalog.publishRevision({
        libraryId: 'design-system',
        name: 'Design system',
        graph: sourceGraph()
      })
    ).rejects.toBeInstanceOf(CloudLibraryTakenError)

    const stale = catalogFor(workspace, 'brand-document')
    await expect(
      stale.catalog.publishRevision({
        libraryId: 'design-system',
        name: 'Design system',
        graph: sourceGraph(),
        previousRevisionId: null
      })
    ).rejects.toBeInstanceOf(LibraryRevisionConflictError)
    expect([...other.named, ...stale.named]).toEqual([])
  })

  test('reports a file that is not what the workspace recorded as corrupt', async () => {
    const workspace = memoryWorkspace()
    const { catalog } = catalogFor(workspace, 'brand-document')
    await catalog.publishRevision({
      libraryId: 'design-system',
      name: 'Design system',
      graph: sourceGraph()
    })
    const [key] = workspace.objects.keys()
    workspace.objects.set(key, new TextEncoder().encode('{}'))

    await expect(catalog.getRevision('design-system')).rejects.toBeInstanceOf(
      LibraryRevisionIntegrityError
    )
  })
})

/** The library service publishing to the workspace from `documentId`, with a cache of its own. */
function serviceFor(workspace: ReturnType<typeof memoryWorkspace>, documentId: string) {
  const { catalog } = catalogFor(workspace, documentId)
  const service = new LibraryService(undefined, isolatedLibraryCache())
  service.places.useWorkspaces(() => ({
    catalog,
    location: { kind: 'cloud', origin: 'https://cloud.example.com', workspaceId: 'workspace' }
  }))
  return { service, catalog }
}

const library = { libraryId: 'design-system', name: 'Design system' }
const everything = { ...library, selectedAssetKeys: new Set(['button']) }

describe('publishing from a Cloud document', () => {
  test('follows a revision whose publish answered nothing, so the next one is not refused', async () => {
    const workspace = memoryWorkspace()
    const { service, catalog } = serviceFor(workspace, 'brand-document')
    const editor = createEditorStore(sourceGraph())
    const first = await service.publishSelected(editor, everything)
    // The workspace took this one, but the editor never heard back.
    const landed = await catalog.publishRevision({
      ...library,
      graph: sourceGraph(),
      previousRevisionId: first.manifest.revisionId
    })

    const button = [...editor.graph.getAllNodes()].find((node) => node.componentKey === 'button')
    if (!button) throw new Error('The source has no button')
    editor.graph.updateNode(button.id, { width: 200 })
    const next = await service.publishSelected(editor, everything)
    expect(next.manifest.previousRevisionId).toBe(landed.manifest.revisionId)
    expect(workspace.published.map((item) => item.revisionId)).toEqual([
      first.manifest.revisionId,
      landed.manifest.revisionId,
      next.manifest.revisionId
    ])
  })

  test('publishes a copy of a library’s file as a library of its own', async () => {
    const workspace = memoryWorkspace()
    const original = createEditorStore(sourceGraph())
    await serviceFor(workspace, 'brand-document').service.publishSelected(original, everything)
    // A duplicate carries the original's record of what it publishes.
    const copy = createEditorStore(sourceGraph())
    const recorded = readSourceLibraryPublication(original.graph)
    if (!recorded) throw new Error('The original recorded no publication')
    writeSourceLibraryPublication(copy.graph, recorded)
    const { service } = serviceFor(workspace, 'copy-of-brand')

    expect(await service.reconcilePublication(copy)).toBeNull()
    const published = await service.publishSelected(copy, {
      ...everything,
      libraryId: 'design-system-copy'
    })
    expect(published.manifest.previousRevisionId).toBeNull()
    expect(workspace.published.map((item) => [item.libraryId, item.documentId])).toEqual([
      ['design-system', 'brand-document'],
      ['design-system-copy', 'copy-of-brand']
    ])
  })

  test('knows a copy’s ID is held while the original is in Trash', async () => {
    const workspace = memoryWorkspace()
    const original = createEditorStore(sourceGraph())
    await serviceFor(workspace, 'brand-document').service.publishSelected(original, everything)
    workspace.trash('brand-document')
    const copy = createEditorStore(sourceGraph())
    const recorded = readSourceLibraryPublication(original.graph)
    if (!recorded) throw new Error('The original recorded no publication')
    writeSourceLibraryPublication(copy.graph, recorded)

    const { service } = serviceFor(workspace, 'copy-of-brand')
    expect(await service.reconcilePublication(copy)).toBeNull()
    // Browsing never offers it to enable.
    expect(await catalogFor(workspace, 'copy-of-brand').catalog.listLibraries()).toEqual([])
  })

  test('publishes nothing when the workspace cannot say whose the library is', async () => {
    const workspace = memoryWorkspace()
    const { service } = serviceFor(workspace, 'brand-document')
    const editor = createEditorStore(sourceGraph())
    await service.publishSelected(editor, everything)
    workspace.goOffline()
    await expect(service.publishSelected(editor, everything)).rejects.toThrow('offline')
    expect(workspace.published).toHaveLength(1)
  })

  test('keeps the recorded publication where libraries are not kept per document', async () => {
    const editor = createEditorStore(sourceGraph())
    const service = new LibraryService(undefined, isolatedLibraryCache())
    const published = await service.publishSelected(editor, everything)
    expect((await service.reconcilePublication(editor))?.revisionId).toBe(
      published.manifest.revisionId
    )
    // The document itself holds the version it published.
    expect((await readPublishedLibraryRevision(editor.graph))?.manifest).toEqual(published.manifest)
  })
})
