import RBush from 'rbush'

import type { Canvas, Shader } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { VisualBounds } from '@open-pencil/scene-graph/geometry'
import { paintOrder } from '@open-pencil/scene-graph/layout'
import { isVisibleMask, maskRuns } from '@open-pencil/scene-graph/masks'
import Matrix from '@open-pencil/scene-graph/matrix'
import { clipsChildren } from '@open-pencil/scene-graph/node-defaults'

import { ResourceCache } from '#core/cache/resource'
import {
  deleteLayoutGridPaths,
  drawLayoutGrids,
  layoutGridOwners,
  layoutGridPaths,
  type LayoutGridPaths
} from '#core/canvas/layout-grids'
import { clipAncestor } from '#core/canvas/renderer/chunks/record'
import { type PageKey, samePageVersion } from '#core/canvas/renderer/page-key'
import { resetEffectLayerPaint } from '#core/canvas/renderer/paints'
import { recordPicture, withWorldViewport } from '#core/canvas/renderer/picture'
import type { RenderOverlays, SkiaRenderer } from '#core/canvas/renderer/skia'
import { mapLayerBounds } from '#core/canvas/renderer/visual-bounds'
import { renderChildIds } from '#core/canvas/scene'

interface Siblings {
  parent: SceneNode
  masks: readonly string[]
  children: string[]
}

interface PlacedGrid extends VisualBounds {
  owner: SceneNode
  order: number
  opacity: number
  clips: SceneNode[]
  maskedBy: Siblings[]
  foreground: Siblings[]
}

const unmasked: readonly string[] = []

function childMasks(graph: SceneGraph, parent: SceneNode, ids: readonly string[]) {
  const masksByIndex = new Map<number, readonly string[]>()
  // Page children draw directly; frames and groups composite runs of masks.
  if (parent.type === 'CANVAS') return masksByIndex
  for (const run of maskRuns(ids, (id) => {
    const node = graph.getNode(id)
    return !!node && isVisibleMask(node)
  })) {
    const masks = ids.slice(run.start, run.maskedStart)
    for (let i = run.maskedStart; i < run.end; i++) masksByIndex.set(i, masks)
  }
  return masksByIndex
}

/** Only later siblings and the owner's own children can cover a grid. Keep whole foreground
 * subtrees: their actual ink, not their bounding boxes, hides the guide. */
function placeGrids(
  r: SkiaRenderer,
  graph: SceneGraph,
  owners: SceneNode[],
  overlays: RenderOverlays
) {
  const geometry = r.sceneGeometry(graph, overlays.rotationPreview)
  const ownerSet = new Set(owners)
  const branches = new Set<string>()
  for (let node of owners) {
    while (!branches.has(node.id)) {
      branches.add(node.id)
      const parent = node.parentId && graph.getNode(node.parentId)
      if (!parent) break
      node = parent
    }
  }
  let order = 0
  function visit(
    parent: SceneNode,
    clips: SceneNode[],
    maskedBy: Siblings[],
    opacity: number
  ): PlacedGrid[] {
    const behind = new RBush<PlacedGrid>()
    let hasGrids = ownerSet.has(parent)
    if (hasGrids) {
      const { x, y, width, height } = geometry.bounds(parent)
      behind.insert({
        minX: x,
        minY: y,
        maxX: x + width,
        maxY: y + height,
        owner: parent,
        order: order++,
        clips,
        maskedBy,
        opacity,
        foreground: []
      })
    }
    const ids = paintOrder(parent)
    const masksByIndex = childMasks(graph, parent, ids)
    const childClips = clipsChildren(parent) ? [...clips, parent] : clips
    for (const [i, id] of ids.entries()) {
      const child = graph.getNode(id)
      if (!child?.visible || child.internalOnly || child.isMask || child.opacity <= 0) continue
      const masks = masksByIndex.get(i) ?? unmasked
      if (hasGrids) {
        const bounds = mapLayerBounds(
          geometry.worldMatrix(child),
          r.renderedBounds.ownAxes(graph, child, overlays.rotationPreview)
        )
        for (const grid of behind.search(bounds)) {
          const last = grid.foreground.at(-1)
          if (last?.parent === parent && last.masks === masks) last.children.push(id)
          else grid.foreground.push({ parent, masks, children: [id] })
        }
      }
      if (!branches.has(id) || child.type === 'BOOLEAN_OPERATION') continue
      const scopes = masks.length ? [...maskedBy, { parent, masks, children: [id] }] : maskedBy
      const nested = visit(child, childClips, scopes, opacity * child.opacity)
      if (nested.length) {
        behind.load(nested)
        hasGrids = true
      }
    }
    return behind.all()
  }
  const page = graph.getNode(r.pageId ?? graph.rootId)
  return new RBush<PlacedGrid>().load(page ? visit(page, [], [], 1) : [])
}

interface GridStage {
  page: PageKey
  preview: RenderOverlays['rotationPreview']
  motion: SkiaRenderer['chromeMotion']
  grids: RBush<PlacedGrid>
}

/** White where a guide can show. A picture shader lets Skia reuse the foreground's alpha while
 * panning instead of painting, for instance, a blurred photograph on every pointer move. Only
 * the mask is sampled; the grid itself stays sharp at the current zoom. */
function coverage(
  r: SkiaRenderer,
  graph: SceneGraph,
  grid: PlacedGrid,
  overlays: RenderOverlays
): Shader {
  const geometry = r.sceneGeometry(graph, overlays.rotationPreview)
  const tile = r.ck.LTRBRect(0, 0, grid.owner.width, grid.owner.height)
  const local = Matrix.invert(geometry.worldMatrix(grid.owner))
  const picture = withWorldViewport(r, grid, () =>
    recordPicture(r, tile, (canvas) => {
      if (!local) return
      canvas.concat(local)
      const draw = (scope: Siblings, child?: (id: string) => void) => {
        const matrix = geometry.worldMatrix(scope.parent)
        canvas.save()
        canvas.concat(matrix)
        renderChildIds(
          r,
          canvas,
          graph,
          [...scope.masks, ...scope.children],
          overlays,
          0,
          0,
          matrix,
          child
        )
        canvas.restore()
      }
      canvas.drawColor(r.ck.WHITE)
      for (const scope of grid.maskedBy) {
        resetEffectLayerPaint(r)
        r.effectLayerPaint.setBlendMode(r.ck.BlendMode.DstIn)
        canvas.saveLayer(r.effectLayerPaint)
        draw(scope, () => canvas.drawColor(r.ck.WHITE))
        canvas.restore()
      }
      if (grid.foreground.length) {
        resetEffectLayerPaint(r)
        r.effectLayerPaint.setBlendMode(r.ck.BlendMode.DstOut)
        canvas.saveLayer(r.effectLayerPaint)
        for (const scope of grid.foreground) draw(scope)
        canvas.restore()
      }
    })
  )
  try {
    return picture.makeShader(
      r.ck.TileMode.Decal,
      r.ck.TileMode.Decal,
      r.ck.FilterMode.Linear,
      undefined,
      tile
    )
  } finally {
    picture.delete()
    resetEffectLayerPaint(r)
  }
}

/**
 * The page's layout grids, drawn over the scene in the editor and never recorded into its
 * pictures. They are placed once per change to the page, rotation preview, or motion playhead;
 * a pan only queries the visible ones. Each grid's coverage mask is recorded when first drawn.
 * Which frames show grids, and each one's paths, last until the page's version changes, so a
 * drag does not find or build them again on every frame.
 */
export class LayoutGridOverlay {
  private stage: GridStage | null = null
  private owners: { page: PageKey; nodes: SceneNode[] } | null = null
  private readonly paths = new Map<SceneNode, LayoutGridPaths>()
  private readonly masks = new ResourceCache<PlacedGrid, Shader>({
    maxEntries: 64,
    dispose: (mask) => mask.delete()
  })

  /** Lets go of everything, as when what covers the grids draws differently. */
  release(): void {
    this.stage = null
    this.owners = null
    this.releasePaths()
    this.masks.clear()
  }

  private releasePaths(): void {
    for (const paths of this.paths.values()) deleteLayoutGridPaths(paths)
    this.paths.clear()
  }

  draw(r: SkiaRenderer, canvas: Canvas, page: PageKey, overlays: RenderOverlays): void {
    const { graph } = page
    const grids = this.placed(r, page, overlays)
    const { x, y, w, h } = r.worldViewport
    const visible = grids
      .search({ minX: x, minY: y, maxX: x + w, maxY: y + h })
      .sort((a, b) => a.order - b.order)
    if (!visible.length) return
    const geometry = r.sceneGeometry(graph, overlays.rotationPreview)
    canvas.save()
    canvas.translate(r.panX, r.panY)
    canvas.scale(r.zoom, r.zoom)
    for (const grid of visible) {
      const saves = canvas.save()
      try {
        for (const clip of grid.clips) clipAncestor(r, canvas, clip, geometry.worldMatrix(clip))
        clipAncestor(r, canvas, grid.owner, geometry.worldMatrix(grid.owner))
        if (grid.opacity < 1) {
          resetEffectLayerPaint(r)
          r.effectLayerPaint.setAlphaf(grid.opacity)
          canvas.saveLayer(r.effectLayerPaint)
          r.effectLayerPaint.setAlphaf(1)
        }
        canvas.concat(geometry.worldMatrix(grid.owner))
        const paths = this.pathsOf(r, grid.owner)
        drawLayoutGrids(r, canvas, paths, this.mask(r, graph, grid, overlays))
      } finally {
        canvas.restoreToCount(saves)
        resetEffectLayerPaint(r)
      }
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
    this.stage = null
    this.masks.clear()
    const owners = this.ownersOn(page)
    const grids = owners.length
      ? placeGrids(r, page.graph, owners, overlays)
      : new RBush<PlacedGrid>()
    this.stage = { page, preview: overlays.rotationPreview, motion: r.chromeMotion, grids }
    return grids
  }

  private ownersOn(page: PageKey): SceneNode[] {
    if (this.owners && samePageVersion(this.owners.page, page)) return this.owners.nodes
    this.releasePaths()
    const nodes = layoutGridOwners(page.graph, page.pageId)
    this.owners = { page, nodes }
    return nodes
  }

  /** The owner's paths, built again only once it is resized. */
  private pathsOf(r: SkiaRenderer, owner: SceneNode): LayoutGridPaths {
    const cached = this.paths.get(owner)
    if (cached?.width === owner.width && cached.height === owner.height) return cached
    if (cached) deleteLayoutGridPaths(cached)
    const paths = layoutGridPaths(r, owner)
    this.paths.set(owner, paths)
    return paths
  }

  private mask(
    r: SkiaRenderer,
    graph: SceneGraph,
    grid: PlacedGrid,
    overlays: RenderOverlays
  ): Shader | undefined {
    if (!grid.foreground.length && !grid.maskedBy.length) return undefined
    let mask = this.masks.get(grid)
    if (!mask) {
      mask = coverage(r, graph, grid, overlays)
      this.masks.set(grid, mask)
    }
    return mask
  }
}
