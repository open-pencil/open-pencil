import { isEqual } from 'es-toolkit'

import type { SceneNode } from '@open-pencil/scene-graph'
import { DECK_TYPES } from '@open-pencil/scene-graph/generated'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { recordFieldEdits, recordLayerStates } from './history/edit'
import { fitEnclosingGroupsWithUndo } from './structure/group/bounds'
import type { EditorContext } from './types'

const NUDGE_COMMIT_DELAY = 300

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
   * What the nudged layers held before the run: their places, and a connector's ends, which
   * routing carries along with it, so the run's step puts both back.
   */
  let nudgeOriginals: Map<string, Partial<SceneNode>> | null = null
  let reorderOriginals: Map<string, string[]> | null = null
  let nudgeCommitTimer: ReturnType<typeof setTimeout> | null = null
  /** Open from the first key press until the nudge records its step, which waits for a pause. */
  let closeNudgeEdit: (() => void) | null = null

  function applyOrder(parentId: string, order: readonly string[]) {
    order.forEach((id, index) => ctx.graph.insertChildAt(id, parentId, index))
    ctx.runLayoutForParents([parentId])
  }

  function commitReorder() {
    if (!reorderOriginals) return
    const originals = reorderOriginals
    reorderOriginals = null
    const finals = new Map(
      [...originals.keys()].map((id) => [id, [...(ctx.graph.getNode(id)?.childIds ?? [])]])
    )
    if ([...originals].every(([id, order]) => isEqual(order, finals.get(id)))) return
    recordLayerStates(ctx, { label: 'Reorder' }, parentsWithOrders(originals))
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

  function commitNudge() {
    nudgeCommitTimer = null
    const before = ctx.undo.peekUndo()
    try {
      commitReorder()
      commitMove()
    } finally {
      closeNudgeEdit?.()
      closeNudgeEdit = null
      if (ctx.undo.peekUndo() === before) ctx.undo.discardEdit()
    }
  }

  function commitMove() {
    if (!nudgeOriginals) return
    const originals = nudgeOriginals
    nudgeOriginals = null

    const parentIds = [...originals.keys()].flatMap((id) => ctx.graph.getNode(id)?.parentId ?? [])
    // Groups and booleans fit their nudged children, in the same undo step.
    ctx.undo.runBatch('Nudge', () => {
      recordFieldEdits(
        ctx,
        { label: 'Nudge' },
        [...originals].map(([id, before]) => ({ id, before }))
      )
      fitEnclosingGroupsWithUndo(ctx, parentIds)
    })
    ctx.requestRender()
  }

  /** Moves the selected layers in auto layout flows one slot; returns the layers it handled. */
  function reorderInFlows(movable: readonly string[], dx: number, dy: number): Set<string> {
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
      reorderOriginals ??= new Map()
      if (!reorderOriginals.has(parentId)) reorderOriginals.set(parentId, [...parent.childIds])
      // Layers that ignore the layout keep their places in the stack.
      let next = 0
      const order = children.map((child) =>
        child.layoutPositioning === 'ABSOLUTE' ? child.id : moved[next++]
      )
      applyOrder(parentId, order)
    }
    return handled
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

    closeNudgeEdit ??= ctx.undo.openEdit()
    const reordered = reorderInFlows(movable, dx, dy)
    const nudged = movable.filter((id) => !reordered.has(id))

    if (nudged.length > 0 && !nudgeOriginals) {
      nudgeOriginals = new Map()
      for (const id of nudged) {
        const node = ctx.graph.getNode(id)
        if (!node) continue
        const { x, y, connectorStart, connectorEnd } = structuredClone(node)
        nudgeOriginals.set(
          id,
          node.type === 'CONNECTOR' ? { x, y, connectorStart, connectorEnd } : { x, y }
        )
      }
    }

    for (const id of nudged) {
      const node = ctx.graph.getNode(id)
      if (!node) continue
      ctx.graph.updateNode(id, ctx.constrainMove(node, { x: node.x + dx, y: node.y + dy }))
      ctx.runLayoutForNode(id)
    }

    if (nudgeCommitTimer) clearTimeout(nudgeCommitTimer)
    nudgeCommitTimer = setTimeout(commitNudge, NUDGE_COMMIT_DELAY)

    ctx.requestRender()
  }

  function flushNudge() {
    if (nudgeCommitTimer) {
      clearTimeout(nudgeCommitTimer)
      commitNudge()
    }
  }

  return { nudgeSelected, flushNudge }
}
