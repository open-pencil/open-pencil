import type { RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode as N } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { headingSceneProof } from './heading-divider/preview'
import { headingWireProof } from './heading-divider/wire'
import type { PixsoVariables } from './variables'
import type { PixsoLayer as L } from './wire'

export type HeadingDividerContext = {
  graph: SceneGraph
  nodeIds: ReadonlyMap<string, string>
  layers: ReadonlyMap<string, L>
  children: ReadonlyMap<string, L[]>
  blobs: readonly V[]
  replacedPaints: ReadonlySet<string>
  variables: PixsoVariables
  badgeSourceBindings: Map<string, () => void>
}
/** Promote only the proved shape; all GUID comparisons are relationships within this archive. */
export function linkHeadingDivider(ctx: HeadingDividerContext, l: L, n: N): string {
  const wire = headingWireProof(ctx, l, n)
  if (typeof wire === 'string') return wire
  const scene = headingSceneProof(ctx, n, wire)
  if (typeof scene === 'string') return scene
  const { master, rs, ds, ts, hs, ks, rn, dn, tn, hn, kn } = scene.nodes
  const { rowBinding, badgeBindings, radii } = scene
  const { shown } = wire
  const g = ctx.graph

  g.updateNode(rn.id, { componentId: rs.id, ...rowBinding })
  g.updateNode(dn.id, { componentId: ds.id, fillGeometry: [] })
  g.updateNode(tn.id, { componentId: ts.id })
  const badgeEdit: Partial<N> = { componentId: hs.id, ...badgeBindings }
  if (radii) {
    badgeEdit.derivedLayout = null
    badgeEdit.boundVariables = { ...radii.copy.boundVariables, ...badgeBindings.boundVariables }
    badgeEdit.variableBindingScales = {
      ...radii.copy.variableBindingScales,
      ...badgeBindings.variableBindingScales
    }
  }
  g.updateNode(hn.id, badgeEdit)
  // Defer the single shared master's new bindings until all previews have
  // compared against the old state, including existing hidden variants.
  if (radii) ctx.badgeSourceBindings.set(wire.children.badge.id, radii.source)
  g.updateNode(kn.id, { componentId: ks.id })
  g.updateNode(n.id, { type: 'INSTANCE', componentId: master.id })
  recordInstanceOverride(g, n.id, ['width', 'height'])
  recordInstanceOverride(g, tn.id, ['text'])
  if (shown) recordInstanceOverride(g, hn.id, ['visible'])
  return 'linked'
}
