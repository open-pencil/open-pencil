import type {
  GridTrackReorderEntry,
  GridTrackReorderOptions,
  GridTrackSize
} from '@figma/plugin-typings/plugin-api-standalone'
import { once } from 'es-toolkit/function'
import { isEqual } from 'es-toolkit/predicate'
import * as v from 'valibot'

import type { GridTrack, NodeType, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { GroupFitOptions } from '@open-pencil/scene-graph/group-bounds'
import { trackRenames } from '@open-pencil/scene-graph/instances'
import { inLayoutFlow, MAX_GRID_TRACKS } from '@open-pencil/scene-graph/layout'
import { slotScope } from '@open-pencil/scene-graph/slots'

import {
  applyLayerChanges,
  assertProxyEditable,
  fieldAccessor,
  followedFieldScope,
  hostFitOptions,
  prepareFollowedFieldEdit,
  raw,
  updateNode,
  type NodeProxyInternals,
  type ProxyThis
} from '#core/figma-api/accessors/utils'
import { claimSlot } from '#core/figma-api/claims'
import { graphOf } from '#core/figma-api/graph'
import { flushPendingLayout } from '#core/figma-api/pending-layout'
import type { FigmaNodeProxy } from '#core/figma-api/proxy'
import { atLeast } from '#core/figma-api/schema'
import { parseFigma } from '#core/figma-api/validation'
import { cellContent } from '#core/layout'
import {
  gridCells,
  gridTracks,
  rememberedCells,
  TEMPLATE,
  type GridAxis
} from '#core/layout/grid/cells'
import {
  gridCellProblem,
  placeInGrid,
  reorderGridTracks,
  resizeGrid,
  showInGrid,
  type GridEdit
} from '#core/layout/grid/edit'
import { gridTrackSizes } from '#core/layout/grid/tree'

// Grid members of Figma's `GridLayoutMixin` and `GridChildrenMixin`, as Figma desktop answers
// them. Figma counts rows and columns from 0; the document counts them from 1, as CSS does.

/** The layers Figma gives a grid's own members, which are those with auto layout. */
const CONTAINER_TYPES: ReadonlySet<NodeType> = new Set([
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'SLIDE'
])

/** The layers Figma gives no cell members, which its grids do not place. */
const UNPLACED_TYPES: ReadonlySet<NodeType> = new Set([
  'CANVAS',
  'SECTION',
  'CONNECTOR',
  'STICKY',
  'SHAPE_WITH_TEXT',
  'SLIDE_ROW',
  'SLIDE_GRID',
  'SPEC',
  'CODE_COMPONENT'
])

const TRACK_TYPES = { FR: 'FLEX', FIXED: 'FIXED', AUTO: 'HUG' } as const
const SIZINGS = { FLEX: 'FR', FIXED: 'FIXED', HUG: 'AUTO' } as const

const SIZES = { row: 'gridRowSizes', column: 'gridColumnSizes' } as const

const countSchema = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_GRID_TRACKS))
const trackTypeSchema = v.picklist(['FLEX', 'FIXED', 'HUG'])
const trackSizeSchema = v.object({ type: trackTypeSchema, value: v.optional(atLeast(0)) })
const reorderSchema = v.object({
  fromIndices: v.array(v.pipe(v.number(), v.integer())),
  insertionIndex: v.pipe(v.number(), v.integer())
})

function isGrid(node: SceneNode | undefined): node is SceneNode {
  return node?.layoutMode === 'GRID'
}

/** The grid that places the layer, or null. */
function gridOf(target: ProxyThis, internals: NodeProxyInternals): SceneNode | null {
  const node = raw(target, internals)
  const parent = node.parentId ? graphOf(target).getNode(node.parentId) : undefined
  return isGrid(parent) ? parent : null
}

/** Writes a grid's new tracks and cells, leaving alone the layers whose cell stays. */
function writeGridEdit(
  graph: SceneGraph,
  frame: SceneNode,
  { frame: tracks, cells }: GridEdit,
  options: GroupFitOptions
): void {
  for (const [id, gridPosition] of cells)
    if (!isEqual(graph.getNode(id)?.gridPosition, gridPosition))
      applyLayerChanges(graph, id, { gridPosition }, options)
  applyLayerChanges(graph, frame.id, tracks, options)
}

function applyGridEdit(
  target: ProxyThis,
  internals: NodeProxyInternals,
  frame: SceneNode,
  edit: GridEdit
): void {
  const graph = graphOf(target)
  // An instance follows its component's tracks and cells: Figma takes these edits there without an
  // error and changes nothing. Slot content is the instance's own, claimed on its first edit.
  const scope = slotScope(graph, frame.id)
  if (scope.kind === 'locked') return
  if (scope.kind === 'slot') claimSlot(graph, scope)
  writeGridEdit(graph, frame, edit, hostFitOptions(target, internals))
}

/** Places a layer just moved into a grid in the grid's first free cell, as Figma does. */
export function placeNewGridChild(
  graph: SceneGraph,
  childId: string,
  options: GroupFitOptions
): void {
  const child = graph.getNode(childId)
  const frame = child?.parentId ? graph.getNode(child.parentId) : undefined
  if (!child || !isGrid(frame) || child.layoutPositioning === 'ABSOLUTE') return
  // A hidden layer takes no cell until it shows. A copy inside an instance flows to a free one, as
  // the instance's own layers keep the cells their component gives them.
  if (!inLayoutFlow(child) || slotScope(graph, frame.id).kind === 'locked') {
    applyLayerChanges(graph, childId, { gridPosition: null }, options)
    return
  }
  writeGridEdit(graph, frame, placeInGrid(graph, frame, childId), options)
}

/** Whether a layer shows. One that shows again in a grid takes its cell back, as in Figma. */
export function visibleAccessor(internals: NodeProxyInternals): PropertyDescriptor {
  const field = fieldAccessor(internals, 'visible', v.boolean())
  return {
    ...field,
    set(this: ProxyThis, value: unknown) {
      const graph = graphOf(this)
      const shown = value === true ? showInGrid(graph, raw(this, internals).id) : null
      field.set?.call(this, value)
      if (shown) writeGridEdit(graph, shown.frame, shown.edit, hostFitOptions(this, internals))
    }
  }
}

function storedTrack(
  { type, value }: v.InferOutput<typeof trackSizeSchema>,
  currentSize: () => number
): GridTrack {
  if (type === 'HUG') return { sizing: 'AUTO', value: 0 }
  // A fixed track given no size, or 0, keeps the one it has; a share given none, or 0, is one share.
  if (type === 'FIXED') return { sizing: 'FIXED', value: value || currentSize() }
  return { sizing: SIZINGS[type], value: value || 1 }
}

/** A track as Figma reads it: an object whose `type` and `value` change the grid when set. */
function trackSize(
  target: ProxyThis,
  internals: NodeProxyInternals,
  axis: GridAxis,
  index: number
): GridTrackSize {
  const method = `set_${SIZES[axis]}`
  const track = () => gridTracks(graphOf(target), raw(target, internals), axis).at(index)
  const write = (size: v.InferOutput<typeof trackSizeSchema>) => {
    flushPendingLayout(graphOf(target))
    const node = raw(target, internals)
    const tracks = gridTracks(graphOf(target), node, axis)
    if (index >= tracks.length) return
    tracks[index] = storedTrack(
      size,
      () => gridTrackSizes(graphOf(target), node, axis, cellContent(graphOf(target), node))[index]
    )
    updateNode(target, internals, { [TEMPLATE[axis]]: tracks })
  }
  return {
    get type() {
      return TRACK_TYPES[track()?.sizing ?? 'FR']
    },
    set type(value) {
      const type = parseFigma(trackTypeSchema, value, method, 'type')
      if (type !== this.type) write({ type })
    },
    get value() {
      const current = track()
      return !current || current.sizing === 'AUTO' ? 1 : current.value
    },
    set value(amount) {
      write({ type: this.type, value: parseFigma(atLeast(0), amount, method, 'value') })
    }
  }
}

function countAccessor(internals: NodeProxyInternals, axis: GridAxis): PropertyDescriptor {
  const property = axis === 'row' ? 'gridRowCount' : 'gridColumnCount'
  const refusal = `in set_${property}: Cannot set grid ${axis} count`
  return {
    get(this: ProxyThis): number {
      const node = raw(this, internals)
      return isGrid(node) ? gridTracks(graphOf(this), node, axis).length : 0
    },
    set(this: ProxyThis, value: unknown) {
      const count = parseFigma(countSchema, value, `set_${property}`, property)
      assertProxyEditable(this, internals)
      const node = raw(this, internals)
      if (axis === 'row' && node.gridAutoTracks === 'ROWS' && isGrid(node))
        throw new Error(
          `in set_${property}: cannot set grid row count manually while GridAutoTracks is set to ROWS`
        )
      if (!isGrid(node)) throw new Error(`${refusal}: No valid nodes to set track count for`)
      const edit = resizeGrid(graphOf(this), node, axis, count)
      if (!edit) throw new Error(`${refusal}: Cannot delete occupied row/column`)
      applyGridEdit(this, internals, node, edit)
    }
  }
}

function sizesAccessor(internals: NodeProxyInternals, axis: GridAxis): PropertyDescriptor {
  const property = SIZES[axis]
  return {
    get(this: ProxyThis): GridTrackSize[] {
      const node = raw(this, internals)
      if (!isGrid(node)) return []
      return gridTracks(graphOf(this), node, axis).map((_, index) =>
        trackSize(this, internals, axis, index)
      )
    },
    set(this: ProxyThis, value: unknown) {
      const method = `set_${property}`
      const sizes = parseFigma(v.array(trackSizeSchema), value, method, property)
      flushPendingLayout(graphOf(this))
      const node = raw(this, internals)
      const graph = graphOf(this)
      const count = isGrid(node) ? gridTracks(graph, node, axis).length : 0
      if (sizes.length !== count)
        throw new Error(
          `in ${method}: Grid track sizes must be the same length as the grid ${axis} count`
        )
      if (count === 0) return
      const current = once(() => gridTrackSizes(graph, node, axis, cellContent(graph, node)))
      const tracks = sizes.map((size, index) => storedTrack(size, () => current()[index]))
      updateNode(this, internals, { [TEMPLATE[axis]]: tracks })
    }
  }
}

function reorderMethod(internals: NodeProxyInternals, axis: GridAxis): PropertyDescriptor {
  const method = axis === 'row' ? 'reorderRows' : 'reorderColumns'
  return {
    value(this: ProxyThis, value: GridTrackReorderOptions): readonly GridTrackReorderEntry[] {
      const options = parseFigma(reorderSchema, value, method, 'options')
      assertProxyEditable(this, internals)
      const node = raw(this, internals)
      if (!isGrid(node)) throw new Error(`in ${method}: ${method} requires layoutMode === 'GRID'`)
      const graph = graphOf(this)
      const count = gridTracks(graph, node, axis).length
      const outside = options.fromIndices.find((index) => index < 0 || index >= count)
      if (outside !== undefined)
        throw new Error(
          `in ${method}: fromIndices contains ${outside} which is out of range; must be in [0, ${count})`
        )
      if (options.insertionIndex < 0 || options.insertionIndex > count)
        throw new Error(
          `in ${method}: insertionIndex ${options.insertionIndex} is out of range; must be in [0, ${count}]`
        )
      const { fromIndices, insertionIndex } = options
      const { moves, ...edit } = reorderGridTracks(graph, node, axis, fromIndices, insertionIndex)
      applyGridEdit(this, internals, node, edit)
      return moves
    }
  }
}

function anchorAccessor(internals: NodeProxyInternals, axis: GridAxis): PropertyDescriptor {
  return {
    get(this: ProxyThis): number {
      const frame = gridOf(this, internals)
      if (!frame) return -1
      const node = raw(this, internals)
      const graph = graphOf(this)
      const cell = gridCells(graph, frame).get(node.id)
      if (cell) return cell[axis] - 1
      // A layer out of the flow remembers the cell it was in, while the grid has it.
      const remembered = node.gridPosition?.[axis]
      if (remembered === undefined) return -1
      if (node.layoutPositioning === 'ABSOLUTE') return remembered - 1
      if (frame.gridItemsPositioning === 'ROW_AUTO_FLOW') return -1
      return remembered > gridTracks(graph, frame, axis).length ? -1 : remembered - 1
    }
  }
}

function spanAccessor(internals: NodeProxyInternals, axis: GridAxis): PropertyDescriptor {
  const property = axis === 'row' ? 'gridRowSpan' : 'gridColumnSpan'
  const field = axis === 'row' ? 'rowSpan' : 'columnSpan'
  return {
    get(this: ProxyThis): number {
      return raw(this, internals).gridPosition?.[field] ?? 1
    },
    set(this: ProxyThis, value: unknown) {
      const span = parseFigma(countSchema, value, `set_${property}`, property)
      const node = raw(this, internals)
      followedFieldScope(graphOf(this), node, property, `grid-${axis}-span`)
      const graph = graphOf(this)
      const frame = gridOf(this, internals)
      const cells = frame && gridCells(graph, frame)
      const cell = cells?.get(node.id) ?? (frame && rememberedCells(graph, frame).get(node.id))
      if (!frame || !cells || !cell)
        throw new Error(`in set_${property}: Node must be a grid child to set ${axis} span`)
      const spanned = { ...cell, [field]: span }
      if (cell[axis] + span - 1 > gridTracks(graph, frame, axis).length)
        throw new Error(
          `in set_${property}: ${axis === 'row' ? 'Row' : 'Column'} span exceeds grid ${axis} count`
        )
      if (gridCellProblem(graph, frame, node.id, spanned))
        throw new Error(
          `in set_${property}: Cannot set child to specified ${axis} span due to existing children in adjacent ${axis}s`
        )
      applyGridEdit(this, internals, frame, { frame: {}, cells: cells.set(node.id, spanned) })
    }
  }
}

const alignSchema = v.picklist(['MIN', 'CENTER', 'MAX', 'AUTO'])

function alignAccessor(
  internals: NodeProxyInternals,
  property: 'gridChildHorizontalAlign' | 'gridChildVerticalAlign'
): PropertyDescriptor {
  return {
    get(this: ProxyThis): SceneNode['gridChildHorizontalAlign'] {
      return raw(this, internals)[property]
    },
    set(this: ProxyThis, value: unknown) {
      const align = parseFigma(alignSchema, value, `set_${property}`, property)
      const claim =
        property === 'gridChildHorizontalAlign'
          ? 'grid-child-horizontal-align'
          : 'grid-child-vertical-align'
      prepareFollowedFieldEdit(graphOf(this), raw(this, internals), property, claim)
      updateNode(this, internals, { [property]: align })
    }
  }
}

/** Refuses a change to how a grid flows on a layer that is no grid, or in an instance. */
function prepareFlowEdit(
  target: ProxyThis,
  internals: NodeProxyInternals,
  property: 'gridAutoTracks' | 'gridItemsPositioning'
): SceneNode {
  const node = raw(target, internals)
  const claim = property === 'gridAutoTracks' ? 'grid-auto-tracks' : 'grid-items-positioning'
  followedFieldScope(graphOf(target), node, property, claim)
  // An instance follows its component's flow on itself as well as inside it.
  if (node.type === 'INSTANCE')
    throw new Error(
      `in set_${property}: This property cannot be overridden in an instance: ${claim}`
    )
  if (!isGrid(node))
    throw new Error(`in set_${property}: ${property} requires layoutMode === 'GRID'`)
  prepareFollowedFieldEdit(graphOf(target), node, property, claim)
  return node
}

const OCCUPIED = "Can't place child at this position because it is occupied by another node"

/** The members of a grid itself, on the layers with auto layout. */
function containerMembers(internals: NodeProxyInternals): PropertyDescriptorMap {
  return {
    gridRowCount: countAccessor(internals, 'row'),
    gridColumnCount: countAccessor(internals, 'column'),
    gridRowGap: fieldAccessor(internals, 'gridRowGap', atLeast(0)),
    gridColumnGap: fieldAccessor(internals, 'gridColumnGap', atLeast(0)),
    gridRowSizes: sizesAccessor(internals, 'row'),
    gridColumnSizes: sizesAccessor(internals, 'column'),
    gridAutoTracks: {
      get(this: ProxyThis): SceneNode['gridAutoTracks'] {
        return raw(this, internals).gridAutoTracks
      },
      set(this: ProxyThis, value: unknown) {
        const schema = v.picklist(['NONE', 'ROWS'])
        const gridAutoTracks = parseFigma(schema, value, 'set_gridAutoTracks', 'gridAutoTracks')
        const node = prepareFlowEdit(this, internals, 'gridAutoTracks')
        // The rows it shows now are its own once it stops keeping them by itself.
        const gridTemplateRows = gridTracks(graphOf(this), node, 'row')
        updateNode(this, internals, { gridAutoTracks, gridTemplateRows })
      }
    },
    gridItemsPositioning: {
      get(this: ProxyThis): SceneNode['gridItemsPositioning'] {
        return raw(this, internals).gridItemsPositioning
      },
      set(this: ProxyThis, value: unknown) {
        const property = 'gridItemsPositioning'
        const schema = v.picklist(['MANUAL', 'ROW_AUTO_FLOW'])
        const gridItemsPositioning = parseFigma(schema, value, `set_${property}`, property)
        const node = prepareFlowEdit(this, internals, property)
        // Layers keep the cells they show when they stop flowing.
        const cells = gridCells(graphOf(this), node)
        applyGridEdit(this, internals, node, { frame: {}, cells })
        updateNode(this, internals, { gridItemsPositioning })
      }
    },
    reorderRows: reorderMethod(internals, 'row'),
    reorderColumns: reorderMethod(internals, 'column'),
    appendChildAt: {
      value(
        this: ProxyThis & FigmaNodeProxy,
        child: FigmaNodeProxy,
        rowIndex: number,
        columnIndex: number
      ): void {
        const row = parseFigma(v.number(), rowIndex, 'appendChildAt', 'rowIndex')
        const column = parseFigma(v.number(), columnIndex, 'appendChildAt', 'columnIndex')
        const whole = Number.isInteger(row) && Number.isInteger(column)
        if (!whole || row < 0 || column < 0)
          throw new Error(
            `in appendChildAt: Column index and row index must be non-negative integers, got ${column} and ${row}`
          )
        const graph = graphOf(this)
        const { gridRowCount: rows, gridColumnCount: columns } = this
        if (row >= rows || column >= columns)
          throw new Error(
            `in appendChildAt: Column index ${column} or row index ${row} out of bounds for grid with ${columns} columns and ${rows} rows`
          )
        const childId = child.id
        // A grid that flows its layers places this one by its order alone, as Figma does.
        if (raw(this, internals).gridItemsPositioning === 'ROW_AUTO_FLOW') {
          this.appendChild(child)
          return
        }
        const { rowSpan = 1, columnSpan = 1 } = graph.getNode(childId)?.gridPosition ?? {}
        const cell = { row: row + 1, column: column + 1, rowSpan, columnSpan }
        if (gridCellProblem(graph, raw(this, internals), childId, cell))
          throw new Error(
            `in appendChildAt: Cannot append child to grid at specified position: ${OCCUPIED}`
          )
        // The others stay where they show, though appending can reorder them.
        const cells = gridCells(graph, raw(this, internals)).set(childId, cell)
        const before = gridTracks(graph, raw(this, internals), 'row')
        const { currentId } = trackRenames(graph, () => this.appendChild(child))
        const currentCells = new Map([...cells].map(([id, place]) => [currentId(id), place]))
        const frame = raw(this, internals)
        // Appending may have added a row for the layer, which its own cell makes needless.
        applyGridEdit(this, internals, frame, {
          frame: { gridTemplateRows: before },
          cells: currentCells
        })
      }
    }
  }
}

/** The members of a layer a grid places. */
function childMembers(internals: NodeProxyInternals): PropertyDescriptorMap {
  return {
    gridRowAnchorIndex: anchorAccessor(internals, 'row'),
    gridColumnAnchorIndex: anchorAccessor(internals, 'column'),
    gridRowSpan: spanAccessor(internals, 'row'),
    gridColumnSpan: spanAccessor(internals, 'column'),
    gridChildHorizontalAlign: alignAccessor(internals, 'gridChildHorizontalAlign'),
    gridChildVerticalAlign: alignAccessor(internals, 'gridChildVerticalAlign'),
    setGridChildPosition: {
      value(this: ProxyThis, rowIndex: number, columnIndex: number): void {
        const method = 'setGridChildPosition'
        const integer = v.pipe(v.number(), v.integer())
        const row = parseFigma(integer, rowIndex, method, 'rowIndex')
        const column = parseFigma(integer, columnIndex, method, 'columnIndex')
        assertProxyEditable(this, internals)
        const refusal = `in ${method}: Cannot set grid child position`
        const graph = graphOf(this)
        const { id } = raw(this, internals)
        const frame = gridOf(this, internals)
        const cells = frame && gridCells(graph, frame)
        const current = cells?.get(id) ?? (frame && rememberedCells(graph, frame).get(id))
        if (frame?.gridItemsPositioning === 'ROW_AUTO_FLOW')
          throw new Error(
            `in ${method}: cannot set grid child position directly inside of a grid with automatically positioned items, use parent.insertChild() instead to change the layer index.`
          )
        if (!frame || !cells || !current) throw new Error(`${refusal}: Node is not a grid child`)
        const cell = { ...current, row: row + 1, column: column + 1 }
        const problem = gridCellProblem(graph, frame, id, cell)
        if (problem === 'outside')
          throw new Error(
            `${refusal}: Cannot place child at this position because it is out of bounds of the grid`
          )
        if (problem === 'occupied') throw new Error(`${refusal}: ${OCCUPIED}`)
        applyGridEdit(this, internals, frame, { frame: {}, cells: cells.set(id, cell) })
      }
    }
  }
}

/** Installs the grid members on a proxy whose node type Figma gives them. */
export function installGridAccessors(
  target: object,
  internals: NodeProxyInternals,
  type: NodeType
): void {
  if (CONTAINER_TYPES.has(type)) Object.defineProperties(target, containerMembers(internals))
  if (!UNPLACED_TYPES.has(type)) Object.defineProperties(target, childMembers(internals))
}
