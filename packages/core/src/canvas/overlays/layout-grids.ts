import RBush from 'rbush'

import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { VisualBounds } from '@open-pencil/scene-graph/geometry'
import { paintOrder } from '@open-pencil/scene-graph/layout'
import { clipsChildren } from '@open-pencil/scene-graph/node-defaults'

import {
  deleteLayoutGridPaths,
  drawLayoutGrids,
  hasVisibleLayoutGrid,
  layoutGridPaths,
  type LayoutGridPaths
} from '#core/canvas/layout-grids'
import { clipAncestor } from '#core/canvas/renderer/chunks/record'
import { type PageKey, samePageVersion } from '#core/canvas/renderer/page-key'
import type { RenderOverlays, SkiaRenderer } from '#core/canvas/renderer/skia'

/** A layer that shows a layout grid, with the ancestors that clip it. */
interface GridOwner {
  node: SceneNode
  clips: SceneNode[]
}

interface PlacedGrid extends VisualBounds {
  owner: GridOwner
  order: number
}

/** The visible layers of a page that show a layout grid, in the order the page paints them. */
function gridOwners(graph: SceneGraph, pageId: string | null): GridOwner[] {
  const owners: GridOwner[] = []
  const visit = (parent: SceneNode, clips: SceneNode[]) => {
    const childClips = clipsChildren(parent) ? [...clips, parent] : clips
    for (const id of paintOrder(parent)) {
      const child = graph.getNode(id)
      if (!child?.visible || child.internalOnly) continue
      if (hasVisibleLayoutGrid(child)) owners.push({ node: child, clips: childClips })
      // A boolean operation draws its result, not its operands.
      if (child.childIds.length > 0 && child.type !== 'BOOLEAN_OPERATION') visit(child, childClips)
    }
  }
  const page = graph.getNode(pageId ?? graph.rootId)
  if (page) visit(page, [])
  return owners
}

/**
 * The page's layout grids. As in Figma they draw over everything on the canvas, clipped only by
 * their frame and the ancestors that clip it, whatever covers them or however opaque the frame
 * is. They are drawn only in the editor, never into the scene's pictures, tiles, or exports.
 *
 * Which layers show grids lasts until the page's version changes or a layer draws differently,
 * and each grid's paths until its layer draws differently or is resized, so a drag that only
 * moves layers places the grids again and nothing more.
 */
export class LayoutGridOverlay {
  private owners: { page: PageKey; list: GridOwner[] } | null = null
  private stage: {
    page: PageKey
    preview: RenderOverlays['rotationPreview']
    motion: SkiaRenderer['chromeMotion']
    grids: RBush<PlacedGrid>
  } | null = null
  private readonly paths = new Map<string, LayoutGridPaths>()
  /** The document the paths were built from, whose layer ids they are keyed by. */
  private pathsGraph: SceneGraph | null = null

  /** Lets go of the paths, as when the renderer is destroyed. */
  release(): void {
    this.owners = null
    this.stage = null
    for (const paths of this.paths.values()) deleteLayoutGridPaths(paths)
    this.paths.clear()
  }

  /** The layer draws differently, as when its grids change in a preview: find them again. */
  forget(nodeId: string): void {
    this.owners = null
    this.stage = null
    this.deletePaths(nodeId)
  }

  draw(r: SkiaRenderer, canvas: Canvas, page: PageKey, overlays: RenderOverlays): void {
    const { x, y, w, h } = r.worldViewport
    const visible = this.placed(r, page, overlays)
      .search({ minX: x, minY: y, maxX: x + w, maxY: y + h })
      .sort((a, b) => a.order - b.order)
    if (!visible.length) return
    const geometry = r.sceneGeometry(page.graph, overlays.rotationPreview)
    canvas.save()
    canvas.translate(r.panX, r.panY)
    canvas.scale(r.zoom, r.zoom)
    for (const { owner } of visible) {
      const saves = canvas.save()
      for (const layer of [...owner.clips, owner.node]) {
        clipAncestor(r, canvas, geometry.node(layer), geometry.worldMatrix(layer))
      }
      canvas.concat(geometry.worldMatrix(owner.node))
      drawLayoutGrids(r, canvas, this.pathsOf(r, owner.node, geometry.node(owner.node)))
      canvas.restoreToCount(saves)
    }
    canvas.restore()
  }

  private placed(r: SkiaRenderer, page: PageKey, overlays: RenderOverlays): RBush<PlacedGrid> {
    const stage = this.stage
    if (
      stage?.page === page &&
      stage.preview === overlays.rotationPreview &&
      stage.motion === r.chromeMotion
    ) {
      return stage.grids
    }
    const geometry = r.sceneGeometry(page.graph, overlays.rotationPreview)
    const placed = this.ownersOn(page).map((owner, order): PlacedGrid => {
      const { x, y, width, height } = geometry.bounds(owner.node)
      return { minX: x, minY: y, maxX: x + width, maxY: y + height, owner, order }
    })
    const grids = new RBush<PlacedGrid>().load(placed)
    this.stage = { page, preview: overlays.rotationPreview, motion: r.chromeMotion, grids }
    return grids
  }

  private ownersOn(page: PageKey): GridOwner[] {
    if (this.owners && samePageVersion(this.owners.page, page)) return this.owners.list
    const list = gridOwners(page.graph, page.pageId)
    this.owners = { page, list }
    // Another document may reuse a layer's id for another grid.
    const shown = page.graph === this.pathsGraph ? new Set(list.map((o) => o.node.id)) : null
    for (const id of this.paths.keys()) if (!shown?.has(id)) this.deletePaths(id)
    this.pathsGraph = page.graph
    return list
  }

  /** The paths of `source`'s grids at the size `drawn` has, built again only once it is resized. */
  private pathsOf(r: SkiaRenderer, source: SceneNode, drawn: SceneNode): LayoutGridPaths {
    const cached = this.paths.get(source.id)
    if (cached?.width === drawn.width && cached.height === drawn.height) return cached
    this.deletePaths(source.id)
    const paths = layoutGridPaths(r, drawn)
    this.paths.set(source.id, paths)
    return paths
  }

  private deletePaths(nodeId: string): void {
    const paths = this.paths.get(nodeId)
    if (!paths) return
    deleteLayoutGridPaths(paths)
    this.paths.delete(nodeId)
  }
}
