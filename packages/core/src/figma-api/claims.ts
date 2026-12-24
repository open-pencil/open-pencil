import type { SceneGraph } from '@open-pencil/scene-graph'
import { followRenames, trackRenames } from '@open-pencil/scene-graph/instances'
import { claimSlotContent, claimTurnsLayers, type SlotScope } from '@open-pencil/scene-graph/slots'

import { graphOf } from './graph'

/** What an API object follows: the ids it gave out by now, and what to do when more change. */
interface FollowedIds {
  readonly current: Map<string, string>
  readonly renamed: (renames: ReadonlyMap<string, string>) => void
}

/**
 * Kept off `figma` and its nodes as their graph is (`graphOf`), since Figma's API has no such
 * member: a layer never changes its id there.
 */
const followedIds = new WeakMap<object, FollowedIds>()

/** Has `renamed` told of the ids a claim made through `api` or its nodes changes. */
export function followClaims(api: object, renamed: FollowedIds['renamed']): void {
  followedIds.set(api, { current: new Map(), renamed })
}

/** Makes claims through `node` ones of the API that wraps it. */
export function followClaimsOf(node: object, api: object): void {
  const followed = followedIds.get(api)
  if (followed) followedIds.set(node, followed)
}

/** The id a layer has now, given one `owner`, an API object or a node of it, gave out before. */
export function currentIdOf(owner: object, id: string): string {
  return followedIds.get(owner)?.current.get(id) ?? id
}

/** An edit that may only change properties reached a slot whose claim turns layers into others. */
export class SlotClaimError extends Error {
  constructor() {
    super('The first edit of this slot turns the components it shows into instances')
    this.name = 'SlotClaimError'
  }
}

const propertyEdits = new WeakSet<SceneGraph>()

/**
 * Runs an edit that may only change properties. It fails with a `SlotClaimError` before it claims
 * a slot in a way that changes more than that.
 */
export function runPropertyEdit<T>(graph: SceneGraph, edit: () => T): T {
  propertyEdits.add(graph)
  try {
    return edit()
  } finally {
    propertyEdits.delete(graph)
  }
}

/**
 * Makes a slot's content its instance's own for an edit through `owner`, an API object or a node
 * of it. That can give layers new ids, which the nodes and ids a script holds follow.
 */
export function claimSlot(owner: object, scope: Extract<SlotScope, { kind: 'slot' }>): void {
  const graph = graphOf(owner)
  if (propertyEdits.has(graph) && claimTurnsLayers(graph, scope)) {
    throw new SlotClaimError()
  }
  const { renames } = trackRenames(graph, () => claimSlotContent(graph, scope))
  const followed = followedIds.get(owner)
  if (!followed || renames.size === 0) return
  followRenames(followed.current, renames)
  followed.renamed(renames)
}
