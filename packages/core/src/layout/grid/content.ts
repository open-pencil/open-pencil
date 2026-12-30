import { once } from 'es-toolkit/function'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { inLayoutFlow, layoutSizingInParent } from '@open-pencil/scene-graph/layout'
import { computeLayout, type LayoutNode } from '@open-pencil/taffy'

import { layoutPadding } from '#core/layout/node'
import { measureTextForLayout } from '#core/layout/text/measurement'
import { turnOf } from '#core/layout/turn/kind'

import { gridCells, SPAN, tracksAround, type GridAxis } from './cells'

/** Builds the layout tree of an auto layout frame, with each layer in it as `shown` gives it. */
export type StackTree = (stack: SceneNode, shown: (child: SceneNode) => SceneNode) => LayoutNode

const SIZE = { column: 'width', row: 'height' } as const
const SIZING = { column: 'HORIZONTAL', row: 'VERTICAL' } as const
const LEAST = { column: 'minWidth', row: 'minHeight' } as const

/**
 * What a layer filling its cell needs of it along `axis`, given the cell's width once it has one:
 * a text its own size, an auto layout its padding and the layers in it that do not fill, and any
 * other layer nothing (Figma desktop 126, live). An auto layout with a layer that fills along it
 * needs its padding alone, and so does a grid.
 */
function contentSize(
  graph: SceneGraph,
  child: SceneNode,
  axis: GridAxis,
  width: number | undefined,
  stackTree: StackTree
): number {
  // A quarter or oblique turn lays the layer out by its box.
  const turn = turnOf(child)
  if (turn === 'quarter' || turn === 'oblique') return 0
  if (child.type === 'TEXT') return textSize(child, width)[SIZE[axis]]
  if (child.layoutMode === 'NONE') return 0

  const padding = layoutPadding(child)
  const padded = axis === 'column' ? padding.left + padding.right : padding.top + padding.bottom
  if (child.layoutMode === 'GRID') return padded
  const flow = graph.getChildren(child.id).filter(inLayoutFlow)
  const fills = (inner: SceneNode) => layoutSizingInParent(child, inner, SIZING[axis]) === 'FILL'
  if (flow.length === 0 || (child.layoutMode === SIZING[axis] && flow.some(fills))) return padded

  const hugging: SceneNode = {
    ...child,
    width: width ?? child.width,
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG'
  }
  if (width !== undefined)
    hugging[child.layoutMode === 'HORIZONTAL' ? 'primaryAxisSizing' : 'counterAxisSizing'] = 'FIXED'
  const root = stackTree(hugging, (inner) =>
    inner.parentId === child.id && fills(inner) ? leastOf(inner, axis) : inner
  )
  root.style.width = width ?? 'auto'
  root.style.height = 'auto'
  computeLayout(root)
  return root.layout[SIZE[axis]]
}

function textSize(text: SceneNode, width: number | undefined) {
  if (width === undefined) {
    return measureTextForLayout({ ...text, textAutoResize: 'WIDTH_AND_HEIGHT', maxWidth: null })
  }
  if (width === text.width && text.derivedTextGlyphs?.length) return text
  return measureTextForLayout({ ...text, textAutoResize: 'HEIGHT' }, width)
}

/** A layer that fills `axis` as it counts there: with its minimum alone. */
function leastOf(inner: SceneNode, axis: GridAxis): SceneNode {
  return {
    ...inner,
    type: 'RECTANGLE',
    layoutMode: 'NONE',
    layoutAlignSelf: 'MIN',
    [SIZE[axis]]: inner[LEAST[axis]] ?? 0
  }
}

interface FittedRow {
  item: LayoutNode
  child: SceneNode
  height: number
}

/** What layers that fill the cells of a grid need of the tracks there that fit their content. */
export class CellContent {
  private readonly sizes = new Map<string, number>()
  private readonly rows: FittedRow[] = []
  private readonly reachesFitting: (child: SceneNode, axis: GridAxis) => boolean

  constructor(
    private readonly graph: SceneGraph,
    private readonly frame: SceneNode,
    private readonly stackTree: StackTree
  ) {
    const cells = once(() => gridCells(graph, frame))
    const tracks = {
      column: once(() => tracksAround(frame, 'column', cells())),
      row: once(() => tracksAround(frame, 'row', cells()))
    }
    this.reachesFitting = (child, axis) => {
      const cell = cells().get(child.id)
      if (!cell) return false
      const first = cell[axis] - 1
      const reached = tracks[axis]().slice(first, first + cell[SPAN[axis]])
      return reached.some(({ sizing }) => sizing === 'AUTO')
    }
  }

  private size(child: SceneNode, axis: GridAxis, width?: number): number {
    const key = `${child.id}|${axis}|${width}`
    let size = this.sizes.get(key)
    if (size === undefined) {
      size = contentSize(this.graph, child, axis, width, this.stackTree)
      this.sizes.set(key, size)
    }
    return size
  }

  private fits(child: SceneNode, axis: GridAxis): boolean {
    return (
      layoutSizingInParent(this.frame, child, SIZING[axis]) === 'FILL' &&
      this.reachesFitting(child, axis)
    )
  }

  /** Whether a layer filling `axis` still gives the tracks it sits in a size to fit. */
  needsRoom(child: SceneNode, axis: GridAxis): boolean {
    if ((child[LEAST[axis]] ?? 0) > 0) return true
    return this.size(child, axis, axis === 'row' ? child.width : undefined) > 0
  }

  /** Gives the item of a layer that fills its cell the size it needs, for tracks that fit it. */
  measure(item: LayoutNode, child: SceneNode): void {
    const width = this.fits(child, 'column') ? this.size(child, 'column') : 0
    const row: FittedRow = { item, child, height: 0 }
    const fitsRow = this.fits(child, 'row')
    if (fitsRow) {
      row.height = this.size(child, 'row', child.width)
      this.rows.push(row)
    }
    // A row with no height yet can get one once its columns are settled.
    if (width === 0 && !fitsRow) return
    item.measure = (known) => ({ width: known.width ?? width, height: known.height ?? row.height })
  }

  /** Takes the heights again at the widths the columns of `root` give, which content wraps to. */
  settleRows(root: LayoutNode): void {
    if (this.rows.length === 0) return
    computeLayout(root)
    for (const row of this.rows) {
      row.height = this.size(row.child, 'row', row.item.layout.width)
    }
  }
}
