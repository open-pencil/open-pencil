import type { SceneGraph } from '@open-pencil/scene-graph'

import { acceptsChildren } from '#core/editor/components/slots'
import type { EditorContext } from '#core/editor/types'
import { canvasRootId } from '#core/editor/views/stage'

import { resolvePasteTarget } from './target'

/** The document and canvas that own a placement while a file is being prepared. */
export interface PlacementDestination {
  readonly graph: SceneGraph
  readonly pageId: string
  readonly rootId: string
  readonly parentId: string
  readonly selection: ReadonlySet<string>
}

type PlacementContext = Pick<EditorContext, 'graph' | 'state'>

export class PlacementDestinationError extends Error {
  override name = 'PlacementDestinationError'

  constructor() {
    super('The placement destination no longer exists.')
  }
}

export function capturePlacementDestination(
  ctx: PlacementContext,
  parentId = resolvePasteTarget(ctx)
): PlacementDestination {
  return {
    graph: ctx.graph,
    parentId,
    pageId: ctx.state.currentPageId,
    rootId: canvasRootId(ctx.graph, ctx.state),
    selection: new Set(ctx.state.selectedIds)
  }
}

export function assertPlacementDestination(
  ctx: PlacementContext,
  { graph, pageId, rootId, parentId }: PlacementDestination
): void {
  if (
    ctx.graph !== graph ||
    graph.pageOf(parentId) !== pageId ||
    // An explicit page-level placement stays on the page when a slide is on the stage.
    (parentId !== pageId && !insidePlacementRoot(graph, parentId, rootId)) ||
    !acceptsChildren(ctx, parentId)
  ) {
    throw new PlacementDestinationError()
  }
}

function insidePlacementRoot(graph: SceneGraph, parentId: string, rootId: string): boolean {
  return parentId === rootId || graph.isDescendant(parentId, rootId)
}

export function showsPlacementDestination(
  ctx: PlacementContext,
  { rootId, parentId }: PlacementDestination
): boolean {
  return (
    canvasRootId(ctx.graph, ctx.state) === rootId &&
    insidePlacementRoot(ctx.graph, parentId, rootId)
  )
}
