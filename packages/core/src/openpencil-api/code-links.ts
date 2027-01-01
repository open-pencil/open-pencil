import * as v from 'valibot'

import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  codeLinkOwner,
  codeLinkSchema,
  readCodeLink,
  withCodeLink,
  type CodeLink
} from '@open-pencil/scene-graph/code-components'

import { nodeOf, type NodeRef } from './behaviours'

/** Where a node's main component says its code is, or null; a variant reads its set's. */
export function getCodeLink(graph: SceneGraph, ref: NodeRef): CodeLink | null {
  const owner = codeLinkOwner(graph, nodeOf(graph, ref))
  return owner ? readCodeLink(owner) : null
}

/** Say where a main component's or component set's code is, or take that off with null. */
export function setCodeLink(graph: SceneGraph, ref: NodeRef, link: CodeLink | null): void {
  const node = nodeOf(graph, ref)
  const owner = codeLinkOwner(graph, node)
  if (!owner) throw new Error(`${node.name} is not a main component or component set`)
  const checked = link === null ? null : v.parse(codeLinkSchema, link)
  graph.updateNode(owner.id, { pluginData: withCodeLink(owner, checked) })
}
