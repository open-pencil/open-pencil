import * as v from 'valibot'

import { nodeId, type NodeProxyInternals, type ProxyThis } from '#core/figma-api/accessors/utils'
import { graphOf } from '#core/figma-api/graph'
import { holdId, type HeldId } from '#core/figma-api/held-ids'
import type { FigmaNodeProxy, NodeProxyHost } from '#core/figma-api/proxy'
import { parseFigma } from '#core/figma-api/validation'

/** Each API's selection on every page a script set one on. */
const selections = new WeakMap<NodeProxyHost, Map<string, HeldId[]>>()

function hostOf(target: ProxyThis, internals: NodeProxyInternals): NodeProxyHost {
  return target[internals.api] as NodeProxyHost
}

/**
 * Installs a page's `selection`, which each page keeps for itself. As in Figma, it reads frozen,
 * without layers removed or moved to another page since, and takes only layers of its page.
 */
export function installPageSelection(target: object, internals: NodeProxyInternals): void {
  const onPage = (page: ProxyThis, id: string): boolean =>
    id !== nodeId(page, internals) &&
    graphOf(page).closest(id, (node) => node.type === 'CANVAS')?.id === nodeId(page, internals)
  Object.defineProperty(target, 'selection', {
    enumerable: true,
    get(this: ProxyThis): readonly FigmaNodeProxy[] {
      const host = hostOf(this, internals)
      const held = selections.get(host)?.get(nodeId(this, internals)) ?? []
      const ids = held.map(({ current }) => current)
      return Object.freeze(ids.filter((id) => onPage(this, id)).map((id) => host.wrapNode(id)))
    },
    set(this: ProxyThis, value: unknown) {
      const schema = v.array(v.looseObject({ id: v.string() }))
      const ids = parseFigma(schema, value, 'set_selection', 'selection').map(({ id }) => id)
      if (!ids.every((id) => onPage(this, id)))
        throw new Error(
          'in set_selection: The selection of a page can only include nodes in that page'
        )
      const host = hostOf(this, internals)
      const pages = selections.get(host) ?? new Map<string, HeldId[]>()
      const held = ids.map((id) => holdId(graphOf(this), id))
      selections.set(host, pages.set(nodeId(this, internals), held))
    }
  })
}
