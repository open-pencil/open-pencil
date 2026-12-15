import { isEqual } from 'es-toolkit'

import type { SceneNode } from '@open-pencil/scene-graph'
import { DECK_TYPES } from '@open-pencil/scene-graph/generated'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { randomHex } from '@open-pencil/std/random'

import { recordFieldEdits, recordLayerStates } from './history/edit'
import { fitEnclosingGroupsWithUndo } from './structure/group/bounds'
import type { EditorContext } from './types'

/** How long the arrow keys may pause and still move the selection in the same undo step. */
const NUDGE_RUN_PAUSE = 300

/** The step from `position` to the next multiple of `grid` in `direction` (1 or -1). */
function toNextGridLine(position: number, direction: number, grid: number): number {
  if (direction === 0) return 0
  const next =
    direction > 0
      ? (Math.floor(position / grid + 1e-9) + 1) * grid
      : (Math.ceil(position / grid - 1e-9) - 1) * grid
  return next - position
}

/**
 * How far Shift+arrow moves a selection on a board: its top-left corner to the next line of the
 * board grid that way, as FigJam does, rather than Figma Design's 10 units.
 */
export function gridNudge(origin: Vector, direction: Vector, grid: number): Vector {
  return {
    x: toNextGridLine(origin.x, direction.x, grid),
    y: toNextGridLine(origin.y, direction.y, grid)
  }
}

/** The flow an arrow key moves a layer along: its row or column, or none. */
function flowParent(ctx: EditorContext, node: SceneNode): SceneNode | null {
  if (node.layoutPositioning === 'ABSOLUTE' || !node.parentId) return null
  const parent = ctx.graph.getNode(node.parentId)
  return parent?.layoutMode === 'HORIZONTAL' || parent?.layoutMode === 'VERTICAL' ? parent : null
}

/**
 * One slot along the flow for an arrow key, as Figma reorders auto layout children: Right and
 * Left in a row (mirrored when it runs right to left), Down and Up in a column, and nothing for
 * the arrows across it. Shift moves one slot too.
 */
function flowStep(parent: SceneNode, dx: number, dy: number): -1 | 0 | 1 {
  const along = parent.layoutMode === 'HORIZONTAL' ? dx : dy
  const visual =
    parent.layoutMode === 'HORIZONTAL' && parent.layoutDirection === 'RTL' ? -along : along
  if (visual === 0) return 0
  return visual > 0 ? 1 : -1
}

/**
 * The flow with each selected layer moved one slot by `step`; one already at the end of the
 * flow, or behind another selected layer that is, stays put.
 */
function steppedFlow(
  flow: readonly string[],
  selected: ReadonlySet<string>,
  step: 1 | -1
): string[] {
  const order = [...flow]
  const indices = step > 0 ? order.map((_, i) => order.length - 1 - i) : order.map((_, i) => i)
  for (const i of indices) {
    const j = i + step
    if (!selected.has(order[i]) || j < 0 || j >= order.length || selected.has(order[j])) continue
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return order
}

export function createNudgeActions(ctx: EditorContext) {
  /**
   * The undo key of the run of arrow keys in progress, which joins each key's step to the one
   * before, until the keys pause. Each key records its step as it is pressed, so a step recorded
   * meanwhile, such as Group, stays after the nudge it follows and undo takes them back in order.
   * Each run has a key of its own, so it never joins a step of a history loaded from elsewhere.
   */
  let runKey: string | null = null
  let runEndTimer: ReturnType<typeof setTimeout> | null = null

  function applyOrder(parentId: string, order: readonly string[]) {
    order.forEach((id, index) => ctx.graph.insertChildAt(id, parentId, index))
    ctx.runLayoutForParents([parentId])
  }

  /** The parents as they were, holding the orders `orders` gives them. */
  function parentsWithOrders(orders: ReadonlyMap<string, readonly string[]>) {
    const parents = new Map<string, SceneNode>()
    for (const [id, childIds] of orders) {
      const parent = ctx.graph.getNode(id)
      if (parent) parents.set(id, { ...parent, childIds: [...childIds] })
    }
    return parents
  }

  /** Moves the selected layers in auto layout flows one slot; returns the layers it handled. */
  function reorderInFlows(
    movable: readonly string[],
    dx: number,
    dy: number,
    originals: Map<string, string[]>
  ): Set<string> {
    const byParent = new Map<string, Set<string>>()
    for (const id of movable) {
      const node = ctx.graph.getNode(id)
      const parent = node && flowParent(ctx, node)
      if (!parent) continue
      const selected = byParent.get(parent.id) ?? new Set<string>()
      selected.add(id)
      byParent.set(parent.id, selected)
    }
    const handled = new Set<string>()
    for (const [parentId, selected] of byParent) {
      for (const id of selected) handled.add(id)
      const parent = ctx.graph.getNode(parentId)
      const step = parent ? flowStep(parent, dx, dy) : 0
      if (!parent || step === 0) continue
      const children = ctx.graph.getChildren(parentId)
      const flowIds = children
        .filter((child) => child.layoutPositioning !== 'ABSOLUTE')
        .map((c) => c.id)
      const moved = steppedFlow(flowIds, selected, step)
      if (isEqual(moved, flowIds)) continue
      originals.set(parentId, [...parent.childIds])
      // Layers that ignore the layout keep their places in the stack.
      let next = 0
      const order = children.map((child) =>
        child.layoutPositioning === 'ABSOLUTE' ? child.id : moved[next++]
      )
      applyOrder(parentId, order)
    }
    return handled
  }

  /**
   * What the nudged layers hold before a key moves them: their places, and a connector's ends,
   * which routing carries along with it, so the step puts both back.
   */
  function positionsOf(ids: readonly string[]) {
    return ids.flatMap((id) => {
      const node = ctx.graph.getNode(id)
      if (!node) return []
      const { x, y, connectorStart, connectorEnd } = structuredClone(node)
      const before: Partial<SceneNode> =
        node.type === 'CONNECTOR' ? { x, y, connectorStart, connectorEnd } : { x, y }
      return [{ id, before }]
    })
  }

  function nudgeSelected(dx: number, dy: number) {
    const ids = [...ctx.state.selectedIds]
    if (ids.length === 0) return

    const movable: string[] = []
    for (const id of ids) {
      const node = ctx.graph.getNode(id)
      // A deck lays its slides out; they move through its own commands.
      if (node && !node.locked && !DECK_TYPES.has(node.type)) movable.push(id)
    }
    if (movable.length === 0) return

    const coalesceKey = (runKey ??= `nudge:${randomHex(8)}`)
    const close = ctx.undo.openEdit()
    const before = ctx.undo.peekUndo()
    try {
      const orders = new Map<string, string[]>()
      const reordered = reorderInFlows(movable, dx, dy, orders)
      if (orders.size > 0) {
        recordLayerStates(ctx, { label: 'Reorder', coalesceKey }, parentsWithOrders(orders))
      }
      const nudged = movable.filter((id) => !reordered.has(id))
      if (nudged.length > 0) {
        const edits = positionsOf(nudged)
        for (const id of nudged) {
          const node = ctx.graph.getNode(id)
          if (!node) continue
          ctx.graph.updateNode(id, ctx.constrainMove(node, { x: node.x + dx, y: node.y + dy }))
          ctx.runLayoutForNode(id)
        }
        const parentIds = nudged.flatMap((id) => ctx.graph.getNode(id)?.parentId ?? [])
        // Groups and booleans fit their nudged children, in the same undo step.
        ctx.undo.runBatch(
          'Nudge',
          () => {
            recordFieldEdits(ctx, { label: 'Nudge' }, edits)
            fitEnclosingGroupsWithUndo(ctx, parentIds)
          },
          coalesceKey
        )
      }
    } finally {
      close()
      if (ctx.undo.peekUndo() === before) ctx.undo.discardEdit()
    }

    if (runEndTimer) clearTimeout(runEndTimer)
    runEndTimer = setTimeout(endRun, NUDGE_RUN_PAUSE)
    ctx.requestRender()
  }

  function endRun() {
    if (runEndTimer) clearTimeout(runEndTimer)
    runEndTimer = null
    runKey = null
  }

  /** Ends the run of arrow keys, so the next key records a step of its own. */
  function flushNudge() {
    endRun()
  }

  return { nudgeSelected, flushNudge }
}
