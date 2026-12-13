import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { createLibraryRevision, writePublishedLibraryRevision } from '@open-pencil/core/library'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

/** What a published library file holds: its library, and the width of its one component. */
export interface PublishedFileOptions {
  libraryId?: string
  name?: string
  width: number
  /** The version this one follows; none for the library's first. */
  previousRevisionId?: string | null
}

/**
 * A library file's bytes, saved after publishing one Button component into itself, and the
 * revision it published.
 */
export async function publishedLibraryFile({
  libraryId = 'design-system',
  name = 'Design system',
  width,
  previousRevisionId = null
}: PublishedFileOptions) {
  await initCodec()
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Button',
    componentKey: 'button',
    width
  })
  const revision = await createLibraryRevision({
    libraryId,
    name,
    graph,
    previousRevisionId,
    publishedAt: '2026-01-01T00:00:00.000Z'
  })
  writePublishedLibraryRevision(graph, revision)
  return { bytes: await exportFigFile(graph), revision }
}
