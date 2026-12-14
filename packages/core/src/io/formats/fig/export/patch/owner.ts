import { generatedFrameCodec } from '@open-pencil/fig/node-change'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isGeneratedFrame } from '@open-pencil/scene-graph/generated'
import { ownsSlotContent } from '@open-pencil/scene-graph/slots'

/**
 * The layer whose record holds a layer: itself, or the outermost instance or generated frame with
 * a codec it sits in, as both write their contents on their own record. An instance's slot
 * content and a spec's blocks (a plain frame's children) are records of their own.
 */
export function recordOwner(graph: SceneGraph, id: string): string | null {
  const start = graph.getNode(id)
  if (!start) return null
  let owner: SceneNode = start
  let found: string | null = null
  // `closest` walks the ancestors and stops on a parent cycle in bad data.
  graph.closest(id, (node) => {
    if (ownsSlotContent(graph, node)) found = node === start ? start.id : owner.id
    else if (node.type === 'INSTANCE' || (isGeneratedFrame(node) && generatedFrameCodec(node.type)))
      owner = node
    if (found === null && node.type === 'CANVAS') found = owner.id
    return found !== null
  })
  return found
}

/** A cell outside the template names a new track stored on its parent. */
export function implicitTrackParent(graph: SceneGraph, id: string): SceneNode | undefined {
  const child = graph.getNode(id)
  if (!child?.gridPosition || !child.parentId || child.layoutPositioning === 'ABSOLUTE')
    return undefined
  const parent = graph.getNode(child.parentId)
  if (parent?.layoutMode !== 'GRID') return undefined
  const { column, row } = child.gridPosition
  return column > parent.gridTemplateColumns.length || row > parent.gridTemplateRows.length
    ? parent
    : undefined
}
