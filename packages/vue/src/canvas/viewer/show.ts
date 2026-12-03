import type { Editor } from '@open-pencil/core'
import { readFigFile } from '@open-pencil/core/io/formats/fig'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getAxisAlignedWorldBounds } from '@open-pencil/scene-graph/coordinate'

import { nextShownFrame } from '#vue/shared/frame'

export interface ShowDocumentOptions {
  /** The document's name, as the editor shows it; the file's own by default. */
  name?: string
  /** A layer to frame, by its name or ID: the first page holding it is shown. */
  node?: string
  signal?: AbortSignal
}

/** The first layer of a page named `name`, or with that ID, outermost first. */
function layerOnPage(graph: SceneGraph, pageId: string, name: string): SceneNode | undefined {
  const queue = [...graph.getChildren(pageId)]
  for (const layer of queue) {
    if (layer.name === name || layer.id === name) return layer
    for (const child of graph.getChildren(layer.id)) queue.push(child)
  }
  return undefined
}

/**
 * Opens a `.fig` file in `editor` in place of what it showed, and frames `node` on the first page
 * that holds it, or fits the first page. Resolves to whether the layer asked for was found.
 */
export async function showDocument(
  editor: Editor,
  file: File,
  options: ShowDocumentOptions = {}
): Promise<boolean> {
  const { signal } = options
  const graph = await readFigFile(file, { populate: 'none', signal })
  if (signal?.aborted) {
    // A graph nobody adopted still holds its population worker.
    editor.releaseGraphResources(graph)
    signal.throwIfAborted()
  }
  const outgoing = editor.graph
  editor.replaceGraph(graph)
  editor.releaseGraphResources(outgoing)
  editor.state.documentName = options.name ?? file.name.replace(/\.fig$/i, '')
  const pages = graph.getPages()
  if (options.node) {
    for (const page of pages) {
      // Loaded to be searched, without its fonts, layout, or a switch to it.
      await editor.loadPageNodes(page.id)
      signal?.throwIfAborted()
      const layer = layerOnPage(graph, page.id, options.node)
      if (!layer) continue
      await editor.switchPage(page.id, { signal })
      await nextShownFrame({ signal })
      const bounds = getAxisAlignedWorldBounds(layer, graph)
      editor.zoomToBounds(bounds.x, bounds.y, bounds.x + bounds.width, bounds.y + bounds.height)
      return true
    }
  }
  await editor.switchPage(pages[0]?.id ?? graph.rootId, { signal })
  await nextShownFrame({ signal })
  editor.zoomToFit()
  return !options.node
}
