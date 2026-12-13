import { describe, expect, test, vi } from 'bun:test'

import * as tauriFs from '@tauri-apps/plugin-fs'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { createLibraryRevision, writePublishedLibraryRevision } from '@open-pencil/core/library'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { asDouble } from '@open-pencil/test-support/doubles'

import type { StorageAdapter } from '@/app/integrations/storage/types'
import {
  bucketLibraryDocument,
  desktopLibraryFile,
  LibraryDocumentCatalog,
  LibraryDocumentCatalogs,
  LibraryNotPublishedError,
  type LibraryDocumentSource
} from '@/app/libraries/catalog/library-document'

function libraryGraph(width: number): SceneGraph {
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Button',
    componentKey: 'button',
    width
  })
  return graph
}

/** A library file's bytes, saved after publishing, and the revision it published. */
async function publishedFile(width: number, previousRevisionId: string | null = null) {
  await initCodec()
  const graph = libraryGraph(width)
  const revision = await createLibraryRevision({
    libraryId: 'design-system',
    name: 'Design system',
    graph,
    previousRevisionId,
    publishedAt: '2026-01-01T00:00:00.000Z'
  })
  writePublishedLibraryRevision(graph, revision)
  return { bytes: await exportFigFile(graph), revision }
}

/** A file whose bytes and version a test changes, counting how often it was read whole. */
function fileSource(bytes: Uint8Array, version = 'v1') {
  const file = { bytes, version, reads: 0 }
  const source: LibraryDocumentSource = {
    version: async () => file.version,
    read: async () => {
      file.reads++
      return file.bytes
    }
  }
  return { file, source }
}

describe('a library its own file holds', () => {
  test('is the version the file published', async () => {
    const { bytes, revision } = await publishedFile(80)
    const catalog = new LibraryDocumentCatalog(fileSource(bytes).source)
    expect(await catalog.listLibraries()).toMatchObject([
      { libraryId: 'design-system', latestRevisionId: revision.manifest.revisionId }
    ])
    expect((await catalog.getRevision('design-system')).manifest).toEqual(revision.manifest)
  })

  test('is read again only once the file changed', async () => {
    const first = await publishedFile(80)
    const { file, source } = fileSource(first.bytes)
    const catalog = new LibraryDocumentCatalog(source)
    await catalog.getRevision('design-system')
    await catalog.getRevision('design-system')
    expect(file.reads).toBe(1)

    const next = await publishedFile(120, first.revision.manifest.revisionId)
    file.bytes = next.bytes
    file.version = 'v2'
    expect((await catalog.getRevision('design-system')).manifest.revisionId).toBe(
      next.revision.manifest.revisionId
    )
    expect(file.reads).toBe(2)
    // The file serves only its latest version; a document keeps what it needs of older ones.
    await expect(
      catalog.getRevision('design-system', first.revision.manifest.revisionId)
    ).rejects.toThrow('not found')
  })

  test('is missing from a file that never published', async () => {
    await initCodec()
    const catalog = new LibraryDocumentCatalog(
      fileSource(await exportFigFile(libraryGraph(80))).source
    )
    await expect(catalog.listLibraries()).rejects.toBeInstanceOf(LibraryNotPublishedError)
  })

  test('is refused under the ID of another library', async () => {
    const { bytes } = await publishedFile(80)
    const catalog = new LibraryDocumentCatalog(fileSource(bytes).source)
    await expect(catalog.getRevision('brand')).rejects.toThrow('another library')
  })
})

describe('the library documents kept read', () => {
  test('let the least recently used go, and read it again when asked', async () => {
    const { bytes } = await publishedFile(80)
    const reads = new Map<string, number>()
    const catalogs = new LibraryDocumentCatalogs()
    const read = (key: string) =>
      catalogs
        .get(key, () => ({
          version: async () => 'v1',
          read: async () => {
            reads.set(key, (reads.get(key) ?? 0) + 1)
            return bytes
          }
        }))
        .getRevision('design-system')

    await read('first')
    for (let index = 0; index < 16; index++) {
      await read(`other-${index}`)
      // Used again, the first stays among the most recent.
      if (index === 7) await read('first')
    }
    await read('first')
    await read('other-0')
    // Sixteen are kept: the oldest other went, and only it is read anew.
    expect(reads.get('first')).toBe(1)
    expect(reads.get('other-0')).toBe(2)
  })

  test('read through the source given last, as a bucket’s settings are now', async () => {
    const first = await publishedFile(80)
    const next = await publishedFile(120, first.revision.manifest.revisionId)
    const catalogs = new LibraryDocumentCatalogs()
    await catalogs.get('kit', () => fileSource(first.bytes).source).getRevision('design-system')

    const revision = await catalogs
      .get('kit', () => fileSource(next.bytes, 'v2').source)
      .getRevision('design-system')
    expect(revision.manifest.revisionId).toBe(next.revision.manifest.revisionId)
  })
})

describe('a library a bucket document holds', () => {
  test('is gone once the document is, though its metadata is left', async () => {
    const { bytes } = await publishedFile(80)
    const stored = { bytes: bytes as Uint8Array | null }
    const adapter = asDouble<StorageAdapter>({
      getDocumentMetadata: async () => ({ name: 'Kit', updatedAt: '2026-01-01T00:00:00.000Z' }),
      getDocumentRevision: async () => (stored.bytes ? '"etag-1"' : null),
      getDocument: async () => {
        if (!stored.bytes) throw new Error('Document not found')
        return { bytes: stored.bytes, metadata: { name: 'Kit', updatedAt: '' } }
      }
    })
    const catalog = new LibraryDocumentCatalog(bucketLibraryDocument(adapter, 'kit-document'))
    await catalog.getRevision('design-system')

    stored.bytes = null
    await expect(catalog.getRevision('design-system')).rejects.toThrow('Document not found')
  })

  test('keeps what it read under the version read with it', async () => {
    const first = await publishedFile(80)
    const next = await publishedFile(120, first.revision.manifest.revisionId)
    // The document is replaced between asking its version and downloading it, then put back.
    const object = { bytes: next.bytes, etag: '"next"' }
    const adapter = asDouble<StorageAdapter>({
      getDocumentRevision: async () => '"first"',
      getDocumentObject: async () => object
    })
    const catalog = new LibraryDocumentCatalog(bucketLibraryDocument(adapter, 'kit-document'))
    await catalog.getRevision('design-system')

    object.bytes = first.bytes
    object.etag = '"first"'
    expect((await catalog.getRevision('design-system')).manifest.revisionId).toBe(
      first.revision.manifest.revisionId
    )
  })
})

describe('a library file on the desktop', () => {
  test('keeps no read of a file that changed while it was read', async () => {
    const first = await publishedFile(80)
    const next = await publishedFile(120, first.revision.manifest.revisionId)
    const file = { bytes: first.bytes, mtime: 1 }
    let reads = 0
    vi.spyOn(tauriFs, 'stat').mockImplementation(async () =>
      asDouble<Awaited<ReturnType<typeof tauriFs.stat>>>({
        mtime: new Date(file.mtime),
        size: 100
      })
    )
    vi.spyOn(tauriFs, 'readFile').mockImplementation(async () => {
      reads++
      // Written over while it is read, and put back with its time afterwards.
      const bytes = new Uint8Array(file.bytes)
      file.mtime = reads === 1 ? 2 : file.mtime
      return bytes
    })
    try {
      const catalog = new LibraryDocumentCatalog(desktopLibraryFile('/work/kit.fig'))
      await catalog.getRevision('design-system')
      file.bytes = next.bytes
      file.mtime = 1

      expect((await catalog.getRevision('design-system')).manifest.revisionId).toBe(
        next.revision.manifest.revisionId
      )
    } finally {
      vi.restoreAllMocks()
    }
  })

  test('lets go of an earlier read once a read finds the file changing', async () => {
    const first = await publishedFile(80)
    const next = await publishedFile(120, first.revision.manifest.revisionId)
    const file = { bytes: first.bytes, mtime: 1, changing: false }
    vi.spyOn(tauriFs, 'stat').mockImplementation(async () =>
      asDouble<Awaited<ReturnType<typeof tauriFs.stat>>>({ mtime: new Date(file.mtime), size: 100 })
    )
    vi.spyOn(tauriFs, 'readFile').mockImplementation(async () => {
      const bytes = new Uint8Array(file.bytes)
      if (file.changing) file.mtime++
      return bytes
    })
    try {
      const catalog = new LibraryDocumentCatalog(desktopLibraryFile('/work/kit.fig'))
      // Read once and kept, then replaced while it is read.
      await catalog.getRevision('design-system')
      Object.assign(file, { bytes: next.bytes, mtime: 2, changing: true })
      await catalog.getRevision('design-system')
      // The replacement keeps the first file's time and size.
      Object.assign(file, { mtime: 1, changing: false })

      expect((await catalog.getRevision('design-system')).manifest.revisionId).toBe(
        next.revision.manifest.revisionId
      )
    } finally {
      vi.restoreAllMocks()
    }
  })
})
