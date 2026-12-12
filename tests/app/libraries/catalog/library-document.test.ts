import { describe, expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { createLibraryRevision, writePublishedLibraryRevision } from '@open-pencil/core/library'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

import {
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
    const made: string[] = []
    const catalogs = new LibraryDocumentCatalogs()
    const read = (key: string) =>
      catalogs
        .get(key, () => {
          made.push(key)
          return fileSource(bytes).source
        })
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
    expect(made.filter((key) => key === 'first')).toEqual(['first'])
    expect(made.filter((key) => key === 'other-0')).toEqual(['other-0', 'other-0'])
  })
})
