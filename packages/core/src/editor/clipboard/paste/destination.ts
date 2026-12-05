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
    super('The location where the files were placed is gone')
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
  destination: PlacementDestination
): void {
  if (
    ctx.graph !== destination.graph ||
    ctx.graph.pageOf(destination.parentId) !== destination.pageId ||
    !acceptsChildren(ctx, destination.parentId)
  ) {
    throw new PlacementDestinationError()
  }
}

export function showsPlacementDestination(
  ctx: PlacementContext,
  { rootId, parentId }: PlacementDestination
): boolean {
  return (
    canvasRootId(ctx.graph, ctx.state) === rootId &&
    (parentId === rootId || ctx.graph.isDescendant(parentId, rootId))
  )
}
