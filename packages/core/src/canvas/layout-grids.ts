import type { Canvas, Shader } from '@open-pencil/canvaskit'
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

function drawColumnGrid(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  grid: GridGeometry
): void {
  for (const section of layoutGuideSections(node, grid)) {
    canvas.drawRect(r.ck.LTRBRect(section.start, 0, section.end, node.height), r.auxFill)
  }
}

function drawRowGrid(r: SkiaRenderer, canvas: Canvas, node: SceneNode, grid: GridGeometry): void {
  for (const section of layoutGuideSections(node, grid)) {
    canvas.drawRect(r.ck.LTRBRect(0, section.start, node.width, section.end), r.auxFill)
  }
}

function drawSquareGrid(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  grid: GridGeometry
): void {
  for (const { axis, position } of layoutGuideLines(node, grid)) {
    if (position >= (axis === 'x' ? node.width : node.height)) continue
    const line =
      axis === 'x'
        ? r.ck.LTRBRect(position, 0, position + 1, node.height)
        : r.ck.LTRBRect(0, position, node.width, position + 1)
    canvas.drawRect(line, r.auxFill)
  }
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

export function drawLayoutGrids(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  coverage?: Shader
): void {
  // Only containers carry grids; every other layer skips the raw field read.
  if (!GRID_CONTAINER_TYPES.has(node.type)) return
  if (coverage) {
    r.auxFill.setAlphaf(1)
    r.auxFill.setShader(coverage)
  }
  try {
    for (const rawGrid of rawLayoutGrids(node)) {
      const grid = gridGeometry(rawGrid)
      if (!grid) continue
      const { r: red, g, b, a } = r.renderColor(grid.color)
      if (coverage) {
        const tint = r.ck.ColorFilter.MakeBlend(r.ck.Color4f(red, g, b, a), r.ck.BlendMode.SrcIn)
        r.auxFill.setColorFilter(tint)
        tint.delete()
      } else r.auxFill.setColorComponents(red, g, b, a)
      if (grid.pattern === 'GRID') drawSquareGrid(r, canvas, node, grid)
      else if (grid.pattern === 'ROWS') drawRowGrid(r, canvas, node, grid)
      else drawColumnGrid(r, canvas, node, grid)
    }
  } finally {
    if (coverage) {
      r.auxFill.setShader(null)
      r.auxFill.setColorFilter(null)
    }
  }
}
