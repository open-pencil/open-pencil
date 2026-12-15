import type { SceneGraph } from '@open-pencil/scene-graph'

/**
 * The page a canvas draws, as it stands: the document, the page, the version of what the canvas
 * draws, and the position preview. A cache built from the page keeps the key it was built for and
 * rebuilds once the renderer's `pageKey` is another object.
 */
export interface PageKey {
  readonly graph: SceneGraph
  readonly pageId: string | null
  readonly sceneVersion: number
  readonly positionPreviewVersion: number
}

/** `previous` itself while it names this page as it stands, otherwise a new key for it. */
export function pageKeyFor(
  previous: PageKey | null,
  graph: SceneGraph,
  pageId: string | null,
  sceneVersion: number,
  positionPreviewVersion = graph.positionPreviewVersion
): PageKey {
  if (
    previous?.graph === graph &&
    previous.pageId === pageId &&
    previous.sceneVersion === sceneVersion &&
    previous.positionPreviewVersion === positionPreviewVersion
  ) {
    return previous
  }
  return { graph, pageId, sceneVersion, positionPreviewVersion }
}

/** Whether two keys name the same version of the same page, whatever either previews. */
export function samePageVersion(a: PageKey, b: PageKey): boolean {
  return a.graph === b.graph && a.pageId === b.pageId && a.sceneVersion === b.sceneVersion
}
