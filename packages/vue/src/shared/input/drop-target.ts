import { canvasRootId, stagedSlide, type Editor } from '@open-pencil/core'
import type { NodeType, SceneNode } from '@open-pencil/scene-graph'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import {
  cycleSafeParent,
  layerSafeParent,
  type CurrentId
} from '@open-pencil/scene-graph/instances'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'

/** Parents a layer stays in while dragged until it lands on another frame. */
const ENCLOSING_TYPES = new Set<NodeType>(['GROUP', 'BOOLEAN_OPERATION'])
/** Containers that never take a drawn layer. */
const NOT_DRAWN_INTO = new Set<NodeType>(['GROUP', 'BOOLEAN_OPERATION', 'COMPONENT_SET'])

function acceptingTarget(target: SceneNode | null, editor: Editor): SceneNode | null {
  if (!target) return null
  // Only an instance's slots take layers; anywhere else in it drops into its parent.
  const accepting = editor.graph.getNode(editor.acceptingParent(target.id))
  if (!accepting || accepting.type === 'CANVAS' || !editor.acceptsChildren(accepting.id))
    return null
  return accepting
}

/** The frame under the cursor that takes layers; null is the page. */
function findDropTarget(
  cx: number,
  cy: number,
  editor: Editor,
  excludeIds: ReadonlySet<string>
): SceneNode | null {
  const moving = [...excludeIds].map((id) => editor.graph.getNode(id))
  const components = moving.length > 0 && moving.every((node) => node?.type === 'COMPONENT')
  const componentSetIds = components
    ? new Set(moving.flatMap((node) => (node?.parentId ? [node.parentId] : [])))
    : undefined
  let dropTarget = editor.graph.hitTestDropTarget(
    cx,
    cy,
    excludeIds,
    canvasRootId(editor.graph, editor.state),
    { componentSetIds }
  )
  // Beside the stage a drop stays on the slide it shows.
  dropTarget ??= stagedSlide(editor.graph, editor.state)
  const movingSection = moving.some((node) => node?.type === 'SECTION')
  if (movingSection && dropTarget && dropTarget.type !== 'SECTION') {
    dropTarget = null
  }
  return acceptingTarget(dropTarget, editor)
}

function onCanvas(parentId: string, editor: Editor): SceneNode | null {
  const parent = editor.graph.getNode(parentId)
  return parent && parent.type !== 'CANVAS' ? parent : null
}

/**
 * The frame a dragged layer lands in under the cursor, or its nearest ancestor that can hold the
 * layer: a main component stays out of itself and out of instances. Null is the page.
 */
export function findMoveDropTarget(
  cx: number,
  cy: number,
  editor: Editor,
  movingIds: ReadonlySet<string> = editor.state.selectedIds
): SceneNode | null {
  const target = findDropTarget(cx, cy, editor, movingIds)
  return target && onCanvas(layerSafeParent(editor.graph, target.id, [...movingIds]), editor)
}

/**
 * The frame a new instance of a component lands in under the cursor, or its nearest ancestor that
 * can hold it without a component containing itself; null is the page.
 */
export function findInstanceDropTarget(
  cx: number,
  cy: number,
  editor: Editor,
  componentId: string
): SceneNode | null {
  const target = findDropTarget(cx, cy, editor, new Set([componentId]))
  return target && onCanvas(cycleSafeParent(editor.graph, target.id, [componentId]), editor)
}

function takesDrawnLayer(target: SceneNode, type: NodeType) {
  if (NOT_DRAWN_INTO.has(target.type)) return false
  // Sections only go into pages and other sections.
  return type !== 'SECTION' || target.type === 'SECTION'
}

/** The parent a new layer drawn from this point goes into. */
export function findDrawParent(cx: number, cy: number, type: NodeType, editor: Editor): string {
  let target = editor.graph.hitTestDropTarget(
    cx,
    cy,
    new Set(),
    canvasRootId(editor.graph, editor.state)
  )
  while (target && target.type !== 'CANVAS' && !takesDrawnLayer(target, type)) {
    target = target.parentId ? (editor.graph.getNode(target.parentId) ?? null) : null
  }
  return acceptingTarget(target, editor)?.id ?? canvasRootId(editor.graph, editor.state)
}

/** Whether every canvas point lies inside the container's own box, rotated or flipped with it. */
function holdsPoints(target: SceneNode, points: readonly Vector[], editor: Editor): boolean {
  const toLocal = Matrix.invert(getWorldMatrix(target, editor.graph))
  if (!toLocal) return false
  const local = Matrix.mapPoints(
    toLocal,
    points.flatMap((point) => [point.x, point.y])
  )
  for (let i = 0; i < local.length; i += 2) {
    const [x, y] = [local[i], local[i + 1]]
    if (x < 0 || y < 0 || x > target.width || y > target.height) return false
  }
  return true
}

/**
 * The parent a layer drawn through `points` goes into: the one it would go into from the first
 * point, or the nearest container above that holds all of them, as Figma places a pencil stroke.
 */
export function findEnclosingDrawParent(
  points: readonly Vector[],
  type: NodeType,
  editor: Editor
): string {
  const pageId = canvasRootId(editor.graph, editor.state)
  const start = points.at(0)
  if (!start) return pageId
  let target = editor.graph.getNode(findDrawParent(start.x, start.y, type, editor))
  while (target && target.type !== 'CANVAS') {
    if (holdsPoints(target, points, editor)) return target.id
    // The slide on the stage is as far up as a stroke on it goes: its row and grid are the deck's.
    if (target.id === pageId) return pageId
    let parent = target.parentId ? editor.graph.getNode(target.parentId) : undefined
    while (parent && parent.type !== 'CANVAS' && !takesDrawnLayer(parent, type)) {
      parent = parent.parentId ? editor.graph.getNode(parent.parentId) : undefined
    }
    target = acceptingTarget(parent ?? null, editor) ?? undefined
  }
  return pageId
}

/** The frame or page that holds a layer, looking past the groups it sits in. */
function enclosingContainer(id: string, editor: Editor): string {
  let parent = editor.graph.getNode(editor.graph.getNode(id)?.parentId ?? '')
  while (parent?.parentId && ENCLOSING_TYPES.has(parent.type)) {
    parent = editor.graph.getNode(parent.parentId)
  }
  return parent?.id ?? editor.state.currentPageId
}

/**
 * The layers a drop moves into the frame under the cursor, or onto the page. A layer that lands
 * in the frame already holding it keeps its group.
 */
function enteringNodes(editor: Editor, ids: readonly string[], target: string): string[] {
  return ids.filter((id) => enclosingContainer(id, editor) !== target)
}

/** Moves dropped layers into the frame under the cursor, or onto the page. */
export function reparentDroppedNodes(editor: Editor, ids: string[], targetId: string | null) {
  const target = targetId ?? editor.state.currentPageId
  const moving = enteringNodes(editor, ids, target)
  if (moving.length > 0) editor.reparentNodes(moving, target)
}

/** Readies `reparentDroppedNodes`, giving the ids the layers have for it (`prepareReparent`). */
export function prepareDrop(
  editor: Editor,
  ids: readonly string[],
  targetId: string | null
): CurrentId | null {
  const target = targetId ?? editor.state.currentPageId
  return editor.prepareReparent(enteringNodes(editor, ids, target), target)
}
