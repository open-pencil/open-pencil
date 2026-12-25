import { compact, groupBy, pull } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isInstanceLayerId } from '@open-pencil/scene-graph/instances'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'

import type { StoredLayer } from './document-change'

const LOOKS = ['type', 'name', 'x', 'y', 'width', 'height'] as const

function looksAsStored(live: SceneNode, stored: StoredLayer): boolean {
  const defaults = createDefaultNode(() => stored.id, stored.type)
  return LOOKS.every((field) => live[field] === (stored[field] ?? defaults[field]))
}

/**
 * The layers inside made instances detached since that came from the instance. Detaching gives them
 * new ids, which the other people's steps do not know, so each is found by its look when made, one
 * for one. A layer without a match is someone else's, or moved since, and stays in the document.
 */
export function contentsOfDetached(
  graph: SceneGraph,
  removed: readonly StoredLayer[]
): SceneNode[] {
  const storedByParent = groupBy(removed, ({ parentId }) => parentId ?? '')
  const found: SceneNode[] = []
  const match = (parentId: string, storedParentId: string): void => {
    const unmatched = [...(storedByParent[storedParentId] ?? [])]
    for (const child of graph.getChildren(parentId)) {
      const stored = unmatched.find((layer) => looksAsStored(child, layer))
      if (!stored && !isInstanceLayerId(child.id)) {
        continue
      }
      found.push(child)
      pull(unmatched, compact([stored]))
      match(child.id, stored?.id ?? child.id)
    }
  }
  for (const { id, type } of removed) {
    if (type === 'INSTANCE' && graph.getNode(id)?.type === 'FRAME') {
      match(id, id)
    }
  }
  return found
}
