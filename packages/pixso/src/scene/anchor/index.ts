// HUG link, two optional icon wrappers and a direct text child. Validate the entire
// set before installing any definition. Swaps stay static, never inferred from names.
import type { SceneNode as N } from '@open-pencil/scene-graph'

import type { Context } from '../fixed-control'
import type { PixsoLayer as L } from '../wire'
import { declarations } from './declarations'
import { provePlacement } from './placement'

export function anchorLinks(ctx: Context) {
  const groups = new Map<string, ReturnType<typeof declarations>>(),
    installed = new Set<string>()
  return (set: L, master: L, layer: L, node: N) => {
    if (!groups.has(set.id)) groups.set(set.id, declarations(ctx, set))
    const group = groups.get(set.id)
    if (!group) return false
    const apply = provePlacement(ctx, group, master, layer, node)
    if (!apply) return false
    if (!installed.has(set.id)) {
      for (const [id, edit] of group.edits) ctx.graph.updateNode(id, edit)
      installed.add(set.id)
    }
    apply()
    return true
  }
}
