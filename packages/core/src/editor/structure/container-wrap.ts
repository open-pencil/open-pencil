import { groupBy } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getAxisAlignedBoundsInParent } from '@open-pencil/scene-graph/coordinate'
import { groupBounds } from '@open-pencil/scene-graph/group-bounds'
import { maxOf } from '@open-pencil/std/arrays'

import { acceptsChildren, prepareSlotEdits } from '#core/editor/components/slots'
import { recordEdit } from '#core/editor/history/edit'
import { nextNumberedName } from '#core/editor/structure/rename'
import type { EditorContext } from '#core/editor/types'

export type WrapContainerType =
  | 'GROUP'
  | 'FRAME'
  | 'COMPONENT'
  | 'COMPONENT_SET'
  | 'BOOLEAN_OPERATION'
  | 'SECTION'

const CONTAINER_NAMES: Record<WrapContainerType, string> = {
  BOOLEAN_OPERATION: 'Boolean',
  COMPONENT_SET: 'Component Set',
  COMPONENT: 'Component',
  GROUP: 'Group',
  FRAME: 'Frame',
  SECTION: 'Section'
}

const NUMBERED_WHEN_WRAPPED: ReadonlySet<WrapContainerType> = new Set([
  'GROUP',
  'FRAME',
  'COMPONENT',
  'SECTION'
])

/** The room FigJam leaves around layers it wraps in a new section, in canvas units. */
const SECTION_WRAP_PADDING = 48
const INDEXED_SELECTION_SIZE = 16

/** The parent these layers share, or null when they are not siblings; it changes nothing. */
export function sharedParentId(ctx: EditorContext, nodes: readonly SceneNode[]): string | null {
  const first = nodes.at(0)
  if (!first) return null
  const parentId = first.parentId ?? ctx.state.currentPageId
  return nodes.every((node) => (node.parentId ?? ctx.state.currentPageId) === parentId)
    ? parentId
    : null
}

/**
 * The parent these layers share when a new container may go there, or null when they are not
 * siblings or sit in the locked part of an instance; an instance slot there is claimed for edits.
 */
export function wrapParentId(ctx: EditorContext, nodes: readonly SceneNode[]): string | null {
  const parentId = sharedParentId(ctx, nodes)
  return parentId && prepareSlotEdits(ctx, [parentId]) ? parentId : null
}

/**
 * Wraps sibling layers in a new container that spans them, keeping them where they are on the
 * canvas. The container goes to `index` among the parent's remaining children, or on top when
 * `index` is omitted. The editor's wrap commands and the plugin API's `group`, boolean
 * operations, and `createComponentFromNode` all wrap through here; `props` gives the look.
 */
export function wrapNodes(
  graph: SceneGraph,
  type: WrapContainerType,
  nodes: readonly SceneNode[],
  parentId: string,
  index: number | undefined,
  props: Partial<SceneNode> = {}
): SceneNode {
  const ordered = inStackOrder(graph, nodes, parentId)
  // A group spans only the layers it shows, as Figma's does; other containers span them all, and
  // a section leaves FigJam's room around them.
  const spanned =
    type === 'GROUP'
      ? groupBounds(graph, ordered, parentId, { x: 0, y: 0 })
      : getAxisAlignedBoundsInParent(nodes, parentId, graph)
  const pad = type === 'SECTION' ? SECTION_WRAP_PADDING : 0
  const bounds = {
    x: spanned.x - pad,
    y: spanned.y - pad,
    width: spanned.width + pad * 2,
    height: spanned.height + pad * 2
  }
  const container = graph.createNode(type, parentId, {
    name: CONTAINER_NAMES[type],
    ...bounds,
    fills: [],
    ...props
  })
  for (const node of ordered) {
    graph.reparentNode(node.id, container.id)
  }
  if (index !== undefined) graph.insertChildAt(container.id, parentId, index)
  return container
}

function stackIndex(childIds: readonly string[], selectionSize: number) {
  // Avoid indexing a wide parent when only a few layers are selected.
  if (selectionSize < INDEXED_SELECTION_SIZE) return (id: string) => childIds.indexOf(id)

  const positions = new Map<string, number>()
  for (const [index, id] of childIds.entries()) {
    if (!positions.has(id)) positions.set(id, index)
  }
  return (id: string) => positions.get(id) ?? -1
}

/** Sibling layers bottom to top, whatever order they were selected in. */
export function inStackOrder(
  graph: SceneGraph,
  nodes: readonly SceneNode[],
  parentId: string
): SceneNode[] {
  const indexOf = stackIndex(graph.getNode(parentId)?.childIds ?? [], nodes.length)
  return nodes.toSorted((a, b) => indexOf(a.id) - indexOf(b.id))
}

/**
 * Where Figma's canvas commands put a container made from `nodes`: in the topmost one's place,
 * counted among the children left once they move into it.
 */
export function canvasWrapIndex(parent: SceneNode, nodes: readonly SceneNode[]): number {
  const indexOf = stackIndex(parent.childIds, nodes.length)
  return maxOf(nodes.map((node) => indexOf(node.id))) - (nodes.length - 1)
}

export function wrapSelectionInContainer(
  ctx: EditorContext,
  containerType: WrapContainerType,
  selectedNodes: SceneNode[],
  extraProps?: Partial<SceneNode>
) {
  const parentId = wrapParentId(ctx, selectedNodes)
  const parent = parentId ? ctx.graph.getNode(parentId) : undefined
  if (!parentId || !parent) return null

  const prevSelection = new Set(ctx.state.selectedIds)
  const indexOf = stackIndex(parent.childIds, selectedNodes.length)
  const origPositions = selectedNodes
    .map((n) => ({ id: n.id, x: n.x, y: n.y, index: indexOf(n.id) }))
    .toSorted((a, b) => a.index - b.index)
  const index = (origPositions.at(-1)?.index ?? -Infinity) - (selectedNodes.length - 1)

  // Figma numbers a group, frame, or component the canvas wraps layers in, as "Group 1".
  const name = NUMBERED_WHEN_WRAPPED.has(containerType)
    ? nextNumberedName(ctx.graph, parentId, CONTAINER_NAMES[containerType])
    : undefined
  const containerNode = wrapNodes(ctx.graph, containerType, selectedNodes, parentId, index, {
    ...(name ? { name } : {}),
    ...extraProps
  })
  const containerId = containerNode.id
  ctx.setSelectedIds(new Set([containerId]))

  ctx.undo.push({
    label: `Create ${containerType.toLowerCase().replace('_', ' ')}`,
    forward: () => {
      const nodes = origPositions.flatMap((n) => ctx.graph.getNode(n.id) ?? [])
      wrapNodes(ctx.graph, containerType, nodes, parentId, index, {
        ...containerNode,
        childIds: [],
        id: containerId
      })
      ctx.setSelectedIds(new Set([containerId]))
    },
    inverse: () => {
      for (const orig of origPositions) {
        ctx.graph.reparentNode(orig.id, parentId)
        ctx.graph.updateNode(orig.id, { x: orig.x, y: orig.y })
      }
      ctx.graph.deleteNode(containerId)
      // Back to their own places in the stack, lowest first so each index is still free.
      for (const orig of origPositions) ctx.graph.insertChildAt(orig.id, parentId, orig.index)
      ctx.setSelectedIds(prevSelection)
    }
  })

  return containerId
}

/**
 * Wraps the selected layers in a new group or frame in each parent they sit in, as Figma's Group
 * and Frame selection do: one layer is enough, a layer inside another selected one goes with it,
 * and parents in the locked part of an instance are left alone. One undo step; selects the new
 * containers and returns their ids.
 */
export function wrapEachParent(
  ctx: EditorContext,
  containerType: 'GROUP' | 'FRAME',
  selectedNodes: SceneNode[]
): string[] {
  const selected = new Set(selectedNodes.map((node) => node.id))
  const outermost = selectedNodes.filter(
    (node) => !node.parentId || !ctx.graph.closest(node.parentId, (n) => selected.has(n.id))
  )
  const byParent = groupBy(outermost, (node) => node.parentId ?? ctx.state.currentPageId)
  const parentIds = Object.keys(byParent).filter((id) => acceptsChildren(ctx, id))
  if (parentIds.length === 0) return []

  // Named before any is made, so each parent's new container is "Group 1" there, as in Figma.
  const names = new Map(
    parentIds.map((id) => [id, nextNumberedName(ctx.graph, id, CONTAINER_NAMES[containerType])])
  )
  const label = `Create ${containerType.toLowerCase()}`
  // Claiming an instance slot's content is part of the same undo step.
  return ctx.undo.runBatch(label, () => {
    if (!prepareSlotEdits(ctx, parentIds)) return []
    return recordEdit(ctx, { label, restoresSelection: true }, () => {
      const ids = parentIds.flatMap((parentId) => {
        const parent = ctx.graph.getNode(parentId)
        const nodes = byParent[parentId]
        if (!parent) return []
        const name = names.get(parentId) ?? CONTAINER_NAMES[containerType]
        const index = canvasWrapIndex(parent, nodes)
        const id = wrapNodes(ctx.graph, containerType, nodes, parentId, index, { name }).id
        // An auto layout places the new container among the layers left beside it.
        ctx.runLayoutForParents([parentId])
        return [id]
      })
      ctx.setSelectedIds(new Set(ids))
      return ids
    })
  })
}
