import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'

import type { Context } from '../fixed-control'
import type { PixsoLayer } from '../wire'

export const actual = (ctx: Context, layer: PixsoLayer) =>
  ctx.graph.getNode(ctx.nodeIds.get(layer.id) ?? '')
export const only = (row: RuntimeMessage, ...keys: string[]) =>
  Object.keys(row).every((key) => keys.includes(key))
