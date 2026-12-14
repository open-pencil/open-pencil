import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import type { PixsoVariables } from '../variables'
import type { PixsoLayer as Layer } from '../wire'

type Definition = SceneNode['componentPropertyDefinitions'][number]
export type Edits = Map<string, Partial<SceneNode>>
export type Ref = SceneNode['componentPropertyReferences']
export type Scope = {
  aliases: ReadonlyMap<string, Definition>
  wrappers: Layer[]
  items: Layer[]
  leading?: boolean
}
export type Group = { edits: Edits; variants: Map<string, Scope>; restoredProperties?: string[] }
export interface Context {
  pendingProperties: Set<string>
  variables: PixsoVariables
  graph: SceneGraph
  nodeIds: ReadonlyMap<string, string>
  layers: ReadonlyMap<string, Layer>
  children: ReadonlyMap<string, Layer[]>
  blobs: readonly RuntimeValue[]
  replacedPaints: ReadonlySet<string>
}
export const actual = (ctx: Context, l: Layer) => ctx.graph.getNode(ctx.nodeIds.get(l.id) ?? '')
export const only = (v: RuntimeMessage, keys: string[]) =>
  Object.keys(v).every((k) => keys.includes(k))
export const noExtra = (l: Layer) =>
  !l.raw.componentPropAssignments &&
  !l.raw.componentPropAssignment &&
  !l.raw.componentPropDef &&
  !l.raw.overriddenSymbolID
