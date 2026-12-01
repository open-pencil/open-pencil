import { describe, expect, test } from 'bun:test'

import 'fake-indexeddb/auto'
import { noop, uniq } from 'es-toolkit'

import { cloudChecksum } from '@open-pencil/cloud/client'
import type { CommunityLibrary } from '@open-pencil/cloud/contract'
import { createLibraryRevision, type ComponentLibraryRevision } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'

import { createEditorStore } from '@/app/editor/session'
import { CommunityLibraryCatalog } from '@/app/libraries/catalog/community'
import { encodeLibraryRevisionFile } from '@/app/libraries/catalog/file'
import { RoutedLibraryCatalog } from '@/app/libraries/catalog/routed'
import { LibraryService } from '@/app/libraries/service'

import { isolatedLibraryCache } from '#tests/helpers/libraries/cache'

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

/** The library catalog as the app composes it: this browser's libraries, and the gallery's. */
function catalogsWith(gallery: ReturnType<typeof memoryGallery>) {
  const routed = new RoutedLibraryCatalog(isolatedLibraryCache())
  routed.useCommunity(gallery.catalog)
  return routed
}

describe('community libraries', () => {
  test('are listed after the chosen source’s, which keeps an ID both publish', async () => {
    const gallery = memoryGallery()
    await gallery.publish(kitGraph())
    const routed = catalogsWith(gallery)
    await routed.publishRevision({ libraryId: 'brand', name: 'Brand', graph: kitGraph() })

    expect(await routed.listLibraries()).toMatchObject([
      { libraryId: 'brand' },
      // The gallery's license comes with it, for the manager to show.
      { libraryId: 'shadcn-ui', name: 'shadcn/ui', assetCount: 1, license: 'MIT' }
    ])
    expect([...routed.communityLibraryIds]).toEqual(['shadcn-ui'])

    await routed.publishRevision({ libraryId: 'shadcn-ui', name: 'Mine', graph: kitGraph() })
    expect(await routed.listLibraries()).toMatchObject([
      { libraryId: 'brand' },
      { libraryId: 'shadcn-ui', name: 'Mine' }
    ])
    expect(routed.communityLibraryIds.size).toBe(0)
  })

  test('are used read-only, through the gallery’s route, and offer the next revision', async () => {
    const gallery = memoryGallery()
    const first = await gallery.publish(kitGraph())
    const service = new LibraryService(catalogsWith(gallery))
    const editor = createEditorStore(new SceneGraph())
    await service.refresh(editor)
    await service.enable(editor, 'shadcn-ui')

    expect(editor.graph.enabledLibraries.get('shadcn-ui')).toMatchObject({
      revisionId: first.manifest.revisionId,
      enabled: true
    })
    expect(service.enabledAssets.value.map((asset) => asset.asset.name)).toEqual(['Button'])
    // Reading a gallery library leaves it the gallery's, not one of this browser's own.
    expect([...service.communityLibraryIds.value]).toEqual(['shadcn-ui'])
    expect(
      gallery.reads.every((url) => url.startsWith(`${API}/community/${GALLERY_DOCUMENT}/objects?`))
    ).toBe(true)

    await gallery.publish(kitGraph(120), first)
    await service.refresh(editor)
    expect(service.updates.value).toMatchObject([{ libraryId: 'shadcn-ui' }])
  })

  test('read from the gallery after a newer listing, though an older one fails last', async () => {
    const gallery = memoryGallery()
    await gallery.publish(kitGraph())
    let release: () => void = noop
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let listings = 0
    const routed = new RoutedLibraryCatalog(isolatedLibraryCache())
    routed.useCommunity({
      async listLibraries() {
        if (++listings > 1) return gallery.catalog.listLibraries()
        await held
        throw new Error('offline')
      },
      getRevision: (libraryId, revisionId) => gallery.catalog.getRevision(libraryId, revisionId),
      publishRevision: (input) => gallery.catalog.publishRevision(input)
    })

    const older = routed.listLibraries()
    await routed.listLibraries()
    release()
    await older
    expect([...routed.communityLibraryIds]).toEqual(['shadcn-ui'])
  })

  test('a document uses stay readable from the cache while the gallery is unreachable', async () => {
    const gallery = memoryGallery()
    const first = await gallery.publish(kitGraph())
    const routed = catalogsWith(gallery)
    await routed.publishRevision({ libraryId: 'brand', name: 'Brand', graph: kitGraph() })
    const service = new LibraryService(routed)
    const editor = createEditorStore(new SceneGraph())
    await service.refresh(editor)
    await service.enable(editor, 'shadcn-ui')

    gallery.goOffline()
    // A later session, with nothing of the gallery's in memory.
    const offline = new LibraryService(routed)
    await offline.refresh(editor)
    expect(offline.summaries.value.map((library) => library.libraryId)).toEqual(['brand'])
    expect(offline.enabledAssets.value).toMatchObject([
      { libraryId: 'shadcn-ui', revisionId: first.manifest.revisionId }
    ])
  })
})
