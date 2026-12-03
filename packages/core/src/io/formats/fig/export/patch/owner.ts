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
  for (let node: SceneNode | undefined = start; node;) {
    if (ownsSlotContent(graph, node)) return node === start ? start.id : owner.id
    if (node.type === 'INSTANCE' || (isGeneratedFrame(node) && generatedFrameCodec(node.type)))
      owner = node
    if (node.type === 'CANVAS') return owner.id
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  }
  return null
}
