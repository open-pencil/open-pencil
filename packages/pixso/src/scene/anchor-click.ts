// A deleted action can refer to an object that no longer exists. Preserve the historic
// address, but only on the already-deleted record, never in the placement event list.
import { isEqual } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'

import { hover, type Context } from './fixed-control'
import { record, list, guid, type PixsoLayer as L } from './wire'
const sentinel = { sessionID: 4294967295, localID: 4294967295 },
  zero = { sessionID: 0, localID: 0 }
function identity(v: V | undefined) {
  const key = guid(v)
  if (!key) return
  const [sessionID, localID] = key.split(':').map(Number)
  if (
    !Number.isSafeInteger(sessionID) ||
    !Number.isSafeInteger(localID) ||
    sessionID <= 0 ||
    localID <= 0 ||
    sessionID >= 4294967295 ||
    localID >= 4294967295 ||
    !isEqual(v, { sessionID, localID })
  )
    return
  return { sessionID, localID }
}
function inCanvas(ctx: Context, l: L) {
  const seen = new Set<string>()
  let p: L | undefined = l
  while (p && p.kind !== 'CANVAS') {
    if (
      seen.has(p.id) ||
      p.kind === 'SYMBOL' ||
      (p.kind === 'INSTANCE' && p !== l) ||
      p.raw.isSoftDeleted ||
      p.raw.phase === 'REMOVED'
    )
      return
    seen.add(p.id)
    p = ctx.layers.get(p.parent ?? '')
  }
  return p?.id
}
export function clickArchive(ctx: Context, master: L, m: N, layer: L, root: R) {
  const events = hover(ctx, master),
    v = record(list(master.raw.prototypeInteractions)[0]),
    a = record(list(v?.actions)[0]),
    e = events?.[0],
    items = list(root.prototypeInteractions),
    dense = !!a?.transitionType
  if (
    !events ||
    !e ||
    !a ||
    !v ||
    items.length !== 4 ||
    !isEqual(
      list(layer.raw.prototypeInteractions),
      items.filter((x) => record(x)?.isDeleted === false)
    )
  )
    return
  const seen = new Set<string>(),
    prototypeInteractions: R[] = []
  for (const [j, row] of items.entries()) {
    const r = record(row),
      id = identity(r?.id),
      key = guid(id),
      del = r?.isDeleted
    if (!id || !r || !key || seen.has(key) || typeof del !== 'boolean' || (j !== 3 && !del)) return
    seen.add(key)
    if (j === 1) {
      const empty = { id, isDeleted: true }
      if (
        !isEqual(id, e.id) ||
        !isEqual(
          r,
          dense
            ? { ...empty, event: { ...record(v.event), interactionType: 'NONE' }, actions: [] }
            : empty
        )
      )
        return
      prototypeInteractions.push(empty)
      continue
    }
    const action = record(list(r.actions)[0]),
      address = action?.transitionNodeID,
      event = { interactionType: 'ON_CLICK' },
      base = {
        connectionType: 'INTERNAL_NODE',
        navigationType: 'NAVIGATE',
        transitionType: 'INSTANT_TRANSITION',
        transitionResetVideoPosition: false
      }
    if (!action || !address || isEqual(id, e.id)) return
    const scroll: R = {}
    if (dense) scroll.transitionResetScrollPosition = false
    else if (j !== 3) scroll.transitionResetScrollPosition = true
    if (
      !isEqual(r, {
        id,
        isDeleted: del,
        event: dense ? { ...record(v.event), ...event } : event,
        actions: [{ ...(dense ? a : {}), ...base, ...scroll, transitionNodeID: address }]
      })
    )
      return
    let dest
    if (j !== 3 && isEqual(address, dense ? zero : sentinel)) dest = sentinel
    else if (j === 2) {
      const old = identity(address),
        prior = guid(old)
      if (
        !old ||
        !prior ||
        ctx.layers.has(prior) ||
        ctx.nodeIds.has(prior) ||
        ctx.graph.getNode(prior) ||
        old.sessionID === Number(m.id.split(':')[0])
      )
        return
      dest = old
    } else if (j === 3) {
      const target = ctx.layers.get(guid(address) ?? ''),
        node = target && ctx.graph.getNode(ctx.nodeIds.get(target.id) ?? ''),
        canvas = target && inCanvas(ctx, target)
      if (
        !target ||
        target.kind !== 'FRAME' ||
        !node ||
        node.type !== 'FRAME' ||
        !canvas ||
        canvas !== inCanvas(ctx, layer) ||
        !isEqual(target.raw.guid, address) ||
        !/^\d+:\d+$/.test(node.id)
      )
        return
      let p: L | undefined = layer
      while (p) {
        if (p.id === target.id) return
        p = ctx.layers.get(p.parent ?? '')
      }
      const [sessionID, localID] = node.id.split(':').map(Number)
      dest = { sessionID, localID }
    } else return
    prototypeInteractions.push({
      id,
      isDeleted: del,
      event,
      actions: [{ ...base, ...scroll, transitionNodeID: dest }]
    })
  }
  const [sessionID, localID] = m.id.split(':').map(Number),
    live = prototypeInteractions.filter((x) => !x.isDeleted)
  return {
    events,
    live,
    override: { guidPath: { guids: [{ sessionID, localID }] }, prototypeInteractions }
  }
}
