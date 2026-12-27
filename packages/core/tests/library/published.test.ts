import { describe, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import {
  createLibraryRevision,
  isLibraryRevisionIntegrityError,
  publishLibraryInDocument,
  readPublishedLibraryRevision,
  readSourceLibraryPublication,
  writePublishedLibraryRevision
} from '@open-pencil/core/library'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import { uint8ArrayToArrayBuffer } from '@open-pencil/test-support/paths'

const PICTURE = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
/** A name other than the picture's SHA-1, as images saved before they were named by it have. */
const STILL_NAME = 'ab'.repeat(20)

function libraryWithPicture(): SceneGraph {
  const graph = new SceneGraph()
  graph.images.set(STILL_NAME, PICTURE)
  const avatar = graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Avatar',
    componentKey: 'avatar'
  })
  graph.createNode('RECTANGLE', avatar.id, {
    fills: [
      {
        type: 'IMAGE',
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        imageHash: STILL_NAME,
        imageScaleMode: 'FILL'
      }
    ]
  })
  return graph
}

async function published(graph: SceneGraph) {
  const revision = await createLibraryRevision({
    libraryId: 'design-system',
    name: 'Design system',
    graph,
    publishedAt: '2026-01-01T00:00:00.000Z'
  })
  writePublishedLibraryRevision(graph, revision)
  return revision
}

describe('the version a library file published', () => {
  test('comes back from the saved file with its images', async () => {
    await initCodec()
    const graph = libraryWithPicture()
    const revision = await published(graph)
    const reopened = await parseFigFile(uint8ArrayToArrayBuffer(await exportFigFile(graph)))
    const read = await readPublishedLibraryRevision(reopened)
    expect(read?.manifest).toEqual(revision.manifest)
    expect([...(read?.graph.images ?? [])]).toEqual([[STILL_NAME, PICTURE]])
    // The file holds the picture once, under the name a .fig stores images by.
    expect(reopened.images.get(computeImageHash(PICTURE))).toEqual(PICTURE)
  })

  test('is missing from a file that never published', async () => {
    expect(await readPublishedLibraryRevision(libraryWithPicture())).toBeNull()
  })

  test('is refused when the file lost one of its images', async () => {
    const graph = libraryWithPicture()
    await published(graph)
    graph.images.clear()
    const read = readPublishedLibraryRevision(graph)
    expect(await read.catch((error: unknown) => isLibraryRevisionIntegrityError(error))).toBe(true)
  })

  test('a document publishes into itself, each version following the last of the same library', async () => {
    const graph = new SceneGraph()
    graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Primary Button' })

    const first = await publishLibraryInDocument(graph, { libraryId: 'ds', name: 'DS' })
    expect(first.manifest.previousRevisionId).toBeNull()
    expect(first.manifest.assets.map((asset) => asset.key)).toEqual(['primary-button'])
    expect((await readPublishedLibraryRevision(graph))?.manifest.revisionId).toBe(
      first.manifest.revisionId
    )
    expect(readSourceLibraryPublication(graph)).toEqual({
      libraryId: 'ds',
      revisionId: first.manifest.revisionId,
      name: 'DS'
    })

    const second = await publishLibraryInDocument(graph, { libraryId: 'ds', name: 'DS' })
    expect(second.manifest.previousRevisionId).toBe(first.manifest.revisionId)
    // Published under another ID, as a copy of a library's file is, the document starts anew.
    const copy = await publishLibraryInDocument(graph, { libraryId: 'copy', name: 'Copy' })
    expect(copy.manifest.previousRevisionId).toBeNull()
  })
})
