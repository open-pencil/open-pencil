import type { Canvas, Path, Shader } from '@open-pencil/canvaskit'
import { readEffectiveFigmaRawField } from '@open-pencil/fig'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  hasLayoutGridAlignment,
  layoutGridAlignment,
  layoutGridColor,
  layoutGridCount,
  layoutGridPattern,
  layoutGuideLines,
  layoutGuideSections
} from '@open-pencil/scene-graph/layout'
import type { Color } from '@open-pencil/scene-graph/primitives'

import type { SkiaRenderer } from './renderer/skia'

type RawLayoutGrid = SceneNode['layoutGrids'][number] & {
  visible?: boolean
  color?: Color
  pattern?: string
  axis?: string
  type?: string
  alignment?: string
  numSections?: number
  count?: number | null
  offset?: number
  sectionSize?: number
  gutterSize?: number
}

interface GridGeometry {
  pattern: 'COLUMNS' | 'ROWS' | 'GRID'
  alignment: 'MIN' | 'CENTER' | 'MAX' | 'STRETCH'
  count: number
  offset: number
  sectionSize: number
  gutterSize: number
  color: Color
}

function rawLayoutGrids(node: SceneNode): RawLayoutGrid[] {
  const modeledGrids = (node as Partial<SceneNode>).layoutGrids ?? []
  if (modeledGrids.length > 0) return modeledGrids
  const source = (node as Partial<SceneNode>).source
  const grids = source ? readEffectiveFigmaRawField(node, 'layoutGrids') : undefined
  if (!Array.isArray(grids)) return []
  // The raw records still hold what the import dropped; they follow the import's rule.
  return grids.filter(
    (grid): grid is RawLayoutGrid =>
      grid !== null && typeof grid === 'object' && hasLayoutGridAlignment(grid)
  )
}

function gridGeometry(grid: RawLayoutGrid): GridGeometry | null {
  if (grid.visible === false) return null
  // An Auto count stays as it is: the sections drawn are as many as fit.
  const count = layoutGridCount(grid)
  const sectionSize = grid.sectionSize ?? 0
  const alignment = layoutGridAlignment(grid)
  if (count <= 0) return null
  if (layoutGridPattern(grid) === 'GRID' && sectionSize <= 0) return null
  if (alignment !== 'STRETCH' && sectionSize <= 0) return null
  return {
    pattern: layoutGridPattern(grid),
    alignment,
    count,
    offset: grid.offset ?? 0,
    sectionSize,
    gutterSize: grid.gutterSize ?? 0,
    color: layoutGridColor(grid)
  }
}

type GridRect = [left: number, top: number, right: number, bottom: number]

/** One colour of a frame's layout grids: the rectangles it fills, in the frame's space. */
export interface LayoutGridShape {
  color: Color
  rects: GridRect[]
}

function columnRects(node: SceneNode, grid: GridGeometry): GridRect[] {
  return layoutGuideSections(node, grid).map(({ start, end }) => [start, 0, end, node.height])
}

function rowRects(node: SceneNode, grid: GridGeometry): GridRect[] {
  return layoutGuideSections(node, grid).map(({ start, end }) => [0, start, node.width, end])
}

/** A square grid's lines, one shape per direction, so its crossings overlap as two lines do. */
function squareGridShapes(node: SceneNode, grid: GridGeometry): LayoutGridShape[] {
  const across: GridRect[] = []
  const down: GridRect[] = []
  for (const { axis, position } of layoutGuideLines(node, grid)) {
    if (axis === 'x' && position < node.width) across.push([position, 0, position + 1, node.height])
    if (axis === 'y' && position < node.height) down.push([0, position, node.width, position + 1])
  }
  return [
    { color: grid.color, rects: across },
    { color: grid.color, rects: down }
  ]
}

const GRID_CONTAINER_TYPES = new Set([
  'FRAME',
  'COMPONENT',
  'INSTANCE',
  'COMPONENT_SET',
  'SECTION',
  'SLIDE'
])

export function hasVisibleLayoutGrid(node: SceneNode): boolean {
  return (
    GRID_CONTAINER_TYPES.has(node.type) &&
    rawLayoutGrids(node).some((grid) => gridGeometry(grid) !== null)
  )
}

/** The visible layers of a page that show a layout grid. */
export function layoutGridOwners(graph: SceneGraph, pageId: string | null): SceneNode[] {
  const owners: SceneNode[] = []
  const visit = (parent: SceneNode) => {
    for (const id of parent.childIds) {
      const child = graph.getNode(id)
      if (!child?.visible) continue
      if (hasVisibleLayoutGrid(child)) owners.push(child)
      if (child.childIds.length > 0) visit(child)
    }
  }
  const page = graph.getNode(pageId ?? graph.rootId)
  if (page) visit(page)
  return owners
}

/** What a frame's visible layout grids fill, in the frame's space. */
export function layoutGridShapes(node: SceneNode): LayoutGridShape[] {
  // Only containers carry grids; every other layer skips the raw field read.
  if (!GRID_CONTAINER_TYPES.has(node.type)) return []
  return rawLayoutGrids(node).flatMap((rawGrid): LayoutGridShape[] => {
    const grid = gridGeometry(rawGrid)
    if (!grid) return []
    if (grid.pattern === 'GRID') return squareGridShapes(node, grid)
    const rects = grid.pattern === 'ROWS' ? rowRects(node, grid) : columnRects(node, grid)
    return [{ color: grid.color, rects }]
  })
}

/** A frame's layout grids as paths, good while the frame keeps its size and its grids. */
export interface LayoutGridPaths {
  readonly width: number
  readonly height: number
  readonly shapes: ReadonlyArray<{ color: Color; path: Path }>
}

export function layoutGridPaths(r: SkiaRenderer, node: SceneNode): LayoutGridPaths {
  const shapes = layoutGridShapes(node).map(({ color, rects }) => {
    const builder = new r.ck.PathBuilder()
    for (const [left, top, right, bottom] of rects) {
      builder.addRect(r.ck.LTRBRect(left, top, right, bottom))
    }
    return { color, path: builder.detachAndDelete() }
  })
  return { width: node.width, height: node.height, shapes }
}

export function deleteLayoutGridPaths(paths: LayoutGridPaths): void {
  for (const { path } of paths.shapes) path.delete()
}

/** Draws a frame's grids in its space, only where `coverage` is white when it is given. */
export function drawLayoutGrids(
  r: SkiaRenderer,
  canvas: Canvas,
  paths: LayoutGridPaths,
  coverage?: Shader
): void {
  if (coverage) {
    r.auxFill.setAlphaf(1)
    r.auxFill.setShader(coverage)
  }
  try {
    for (const { color, path } of paths.shapes) {
      const { r: red, g, b, a } = r.renderColor(color)
      if (coverage) {
        const tint = r.ck.ColorFilter.MakeBlend(r.ck.Color4f(red, g, b, a), r.ck.BlendMode.SrcIn)
        r.auxFill.setColorFilter(tint)
        tint.delete()
      } else r.auxFill.setColorComponents(red, g, b, a)
      canvas.drawPath(path, r.auxFill)
    }
  } finally {
    if (coverage) {
      r.auxFill.setShader(null)
      r.auxFill.setColorFilter(null)
    }
  }
}
