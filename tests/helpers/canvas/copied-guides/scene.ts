import type { SceneGraph } from '@open-pencil/scene-graph'
import { newGuideId } from '@open-pencil/scene-graph/guides'

/** A cloned frame keeps its name, axis, position and the guide's local id. */
export function twins(graph: SceneGraph, pageId: string) {
  const first = graph.createNode('FRAME', pageId, {
    name: 'Card',
    x: 80,
    y: 70,
    width: 160,
    height: 180,
    guides: [{ id: newGuideId(), axis: 'x', position: 80 }]
  })
  const second = graph.cloneTree(first.id, pageId, { x: 300 })
  if (!second || first.guides[0].id !== second.guides[0].id)
    throw new Error('Expected a copy of the guide')
  const other = graph.addPage('Next')
  graph.updateNode(other.id, { guides: [{ id: newGuideId(), axis: 'y', position: 60 }] })
  return { first: first.id, second: second.id, other: other.id }
}
