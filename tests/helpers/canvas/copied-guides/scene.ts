import type { SceneGraph } from '@open-pencil/scene-graph'
import { newGuideId } from '@open-pencil/scene-graph/guides'

import { solid } from '../paints'

export function frame(graph: SceneGraph, pageId: string) {
  return graph.createNode('FRAME', pageId, {
    x: 120,
    y: 80,
    width: 300,
    height: 480,
    fills: [solid(1, 1, 1)],
    clipsContent: true
  }).id
}

/** Imported guides can also belong to owners that the editor cannot move guides on. */
export function mixedOwners(graph: SceneGraph, pageId: string) {
  for (const type of ['COMPONENT', 'INSTANCE', 'COMPONENT_SET'] as const) {
    graph.createNode(type, pageId, {
      name: type,
      guides: [{ id: newGuideId(), axis: 'x', position: 40 }]
    })
  }
}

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
