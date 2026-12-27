import { afterEach, describe, expect, test } from 'bun:test'

import 'fake-indexeddb/auto'
import { noop, uniq } from 'es-toolkit'

import { cloudChecksum } from '@open-pencil/cloud/client'
import type { CommunityLibrary } from '@open-pencil/cloud/contract'
import {
  createLibraryRevision,
  MemoryLibraryCatalog,
  type ComponentLibraryRevision
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'

import { createEditorStore, type EditorStore } from '@/app/editor/session'
import { CommunityLibraryCatalog } from '@/app/libraries/catalog/community'
import { encodeLibraryRevisionFile } from '@/app/libraries/catalog/file'
import { LibraryService } from '@/app/libraries/service'

import { closeLibraryCaches, isolatedLibraryCache } from '#tests/helpers/libraries/cache'

const editors: EditorStore[] = []

/** `editor`, disposed after the test. */
function keep(editor: EditorStore): EditorStore {
  editors.push(editor)
  return editor
}

afterEach(async () => {
  for (const editor of editors.splice(0)) editor.dispose()
  await closeLibraryCaches()
})

const API = 'https://cloud.example.com/api'
const GALLERY_DOCUMENT = '6f1c2e0a-4b7d-4e8a-9c3f-2d1b0a9e8f7c'
const PUBLISHED_AT = '2026-12-01T00:00:00.000Z'

function kitGraph(width = 80) {
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Button',
    componentKey: 'button',
    width
  })
  return graph
}

/**
 * A Cloud server's gallery as its community routes answer: libraries its documents publish, and
 * their files behind the gallery's objects route, by version and checksum.
 */
function memoryGallery() {
  const published: (CommunityLibrary & { checksum: string; byteSize: number })[] = []
  const files = new Map<string, Uint8Array>()
  /** The addresses files were read from. */
  const reads: string[] = []
  let reachable = true
  const newest = (libraryId: string) =>
    published.findLast((library) => library.libraryId === libraryId)
  const catalog = new CommunityLibraryCatalog({
    async connect() {
      if (!reachable) throw new Error('offline')
      return {
        apiURL: API,
        client: {
          async listCommunityLibraries() {
            if (!reachable) throw new Error('offline')
            return uniq(published.map((library) => library.libraryId)).flatMap(
              (id) => newest(id) ?? []
            )
          },
          async getCommunityLibrary(libraryId, revisionId) {
            const library = revisionId
              ? published.find((item) => item.revisionId === revisionId)
              : newest(libraryId)
            if (!library) throw new Error('not found')
            return {
              library,
              checksum: library.checksum,
              byteSize: library.byteSize,
              // The storage link answers only the deployment's own pages.
              download: {
                url: 'https://storage.example.com/private',
                method: 'GET',
                headers: { authorization: 'storage' },
                expiresAt: PUBLISHED_AT
              }
            }
          }
        }
      }
    },
    async objectFetch(url) {
      reads.push(url)
      const address = new URL(url)
      const key = `${address.pathname}?${address.searchParams.get('version')}:${address.searchParams.get('checksum')}`
      const bytes = files.get(key)
      return bytes ? new Response(bytes.slice()) : new Response(null, { status: 404 })
    }
  })
  async function publish(
    graph: SceneGraph,
    previous: ComponentLibraryRevision | null = null
  ): Promise<ComponentLibraryRevision> {
    const revision = await createLibraryRevision({
      libraryId: 'shadcn-ui',
      name: 'shadcn/ui',
      graph,
      previousRevisionId: previous?.manifest.revisionId ?? null
    })
    const bytes = encodeLibraryRevisionFile(revision)
    const checksum = await cloudChecksum(bytes)
    const versionId = crypto.randomUUID()
    files.set(`/api/community/${GALLERY_DOCUMENT}/objects?${versionId}:${checksum}`, bytes)
    const { manifest } = revision
    published.push({
      libraryId: manifest.libraryId,
      revisionId: manifest.revisionId,
      name: manifest.name,
      assetCount: manifest.assets.length,
      publishedAt: PUBLISHED_AT,
      documentId: GALLERY_DOCUMENT,
      versionId,
      available: true,
      license: 'MIT',
      checksum,
      byteSize: bytes.byteLength
    })
    return revision
  }
  return {
    catalog,
    publish,
    reads,
    goOffline() {
      reachable = false
    }
  }
}

const WORKSPACE = { kind: 'cloud', origin: 'https://cloud.example.com', workspaceId: 'ws' } as const

/**
 * The libraries as the app composes them for a document of a Cloud workspace: the workspace's,
 * and the gallery's.
 */
function servicesWith(gallery: ReturnType<typeof memoryGallery>, cache = isolatedLibraryCache()) {
  const workspace = new MemoryLibraryCatalog()
  const service = new LibraryService(undefined, cache)
  service.places.useWorkspaces(() => ({ catalog: workspace, location: WORKSPACE }))
  service.places.useCommunity(gallery.catalog)
  return { service, workspace, cache }
}

describe('community libraries', () => {
  test('are listed after the document’s own place’s, which keeps an ID both publish', async () => {
    const gallery = memoryGallery()
    await gallery.publish(kitGraph())
    const { service, workspace } = servicesWith(gallery)
    await workspace.publishRevision({ libraryId: 'brand', name: 'Brand', graph: kitGraph() })
    const editor = keep(createEditorStore(new SceneGraph()))
    await service.refresh(editor)

    expect(service.summaries.value).toMatchObject([
      { libraryId: 'brand' },
      // The gallery's license comes with it, for the manager to show.
      { libraryId: 'shadcn-ui', name: 'shadcn/ui', assetCount: 1, license: 'MIT' }
    ])
    expect([...service.communityLibraryIds.value]).toEqual(['shadcn-ui'])

    await workspace.publishRevision({ libraryId: 'shadcn-ui', name: 'Mine', graph: kitGraph() })
    await service.refresh(editor)
    expect(service.summaries.value).toMatchObject([
      { libraryId: 'brand' },
      { libraryId: 'shadcn-ui', name: 'Mine' }
    ])
    expect(service.communityLibraryIds.value.size).toBe(0)
  })

  test('are used read-only, through the gallery’s route, and offer the next revision', async () => {
    const gallery = memoryGallery()
    const first = await gallery.publish(kitGraph())
    const { service } = servicesWith(gallery)
    const editor = keep(createEditorStore(new SceneGraph()))
    await service.refresh(editor)
    await service.enable(editor, 'shadcn-ui')

    expect(editor.graph.enabledLibraries.get('shadcn-ui')).toMatchObject({
      revisionId: first.manifest.revisionId,
      enabled: true,
      // The document keeps that the library is the gallery's, on any machine.
      location: { kind: 'community' }
    })
    expect(service.enabledAssets.value.map((asset) => asset.asset.name)).toEqual(['Button'])
    expect([...service.communityLibraryIds.value]).toEqual(['shadcn-ui'])
    expect(
      gallery.reads.every((url) => url.startsWith(`${API}/community/${GALLERY_DOCUMENT}/objects?`))
    ).toBe(true)

    await gallery.publish(kitGraph(120), first)
    await service.refresh(editor)
    expect(service.updates.value).toMatchObject([{ libraryId: 'shadcn-ui' }])
  })

  test('are listed as the newest read finds them, though an older read fails last', async () => {
    const gallery = memoryGallery()
    await gallery.publish(kitGraph())
    let release: () => void = noop
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let listings = 0
    const service = new LibraryService(undefined, isolatedLibraryCache())
    service.places.useCommunity({
      async listLibraries() {
        if (++listings > 1) return gallery.catalog.listLibraries()
        await held
        throw new Error('offline')
      },
      getRevision: (libraryId, revisionId) => gallery.catalog.getRevision(libraryId, revisionId),
      publishRevision: (input) => gallery.catalog.publishRevision(input)
    })
    const editor = keep(createEditorStore(new SceneGraph()))

    const older = service.refresh(editor)
    await service.refresh(editor)
    release()
    expect(await older).toBe(false)
    expect([...service.communityLibraryIds.value]).toEqual(['shadcn-ui'])
    // The library listed can be turned on, with nothing of it kept yet.
    await service.enable(editor, 'shadcn-ui')
    expect(editor.graph.enabledLibraries.get('shadcn-ui')?.location).toEqual({ kind: 'community' })
  })

  test('a document uses stay readable from the cache while the gallery is unreachable', async () => {
    const gallery = memoryGallery()
    const first = await gallery.publish(kitGraph())
    const { service, workspace, cache } = servicesWith(gallery)
    await workspace.publishRevision({ libraryId: 'brand', name: 'Brand', graph: kitGraph() })
    const editor = keep(createEditorStore(new SceneGraph()))
    await service.refresh(editor)
    await service.enable(editor, 'shadcn-ui')

    gallery.goOffline()
    // A later session, with nothing of the gallery's in memory but the cache.
    const offline = new LibraryService(undefined, cache)
    offline.places.useWorkspaces(() => ({ catalog: workspace, location: WORKSPACE }))
    offline.places.useCommunity(gallery.catalog)
    await offline.refresh(editor)
    // The library is still listed, as the document remembers it, and said to be out of reach.
    expect(offline.summaries.value.map((library) => library.libraryId)).toEqual([
      'brand',
      'shadcn-ui'
    ])
    expect([...offline.unreachableLibraries.value.problems]).toEqual([['shadcn-ui', 'unavailable']])
    expect(offline.enabledAssets.value).toMatchObject([
      { libraryId: 'shadcn-ui', revisionId: first.manifest.revisionId }
    ])
  })
})
