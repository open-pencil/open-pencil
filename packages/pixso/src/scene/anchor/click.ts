// A deleted action can refer to an object that no longer exists. Preserve the historic
// address, but only on the already-deleted record, never in the placement event list.
import { isEqual } from 'es-toolkit'

import { UNSET_GUID, stringToGuid } from '@open-pencil/kiwi/fig/guid'
import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'

import { hover, type Context } from '../fixed-control'
import { record, list, guid, type PixsoLayer } from '../wire'

const zero = { sessionID: 0, localID: 0 }
const click = { interactionType: 'ON_CLICK' }
const navigation = {
  connectionType: 'INTERNAL_NODE',
  navigationType: 'NAVIGATE',
  transitionType: 'INSTANT_TRANSITION',
  transitionResetVideoPosition: false
}

function identity(value: RuntimeValue | undefined) {
  const key = guid(value)
  if (!key) return undefined
  const { sessionID, localID } = stringToGuid(key)
  if (
    !Number.isSafeInteger(sessionID) ||
    !Number.isSafeInteger(localID) ||
    sessionID <= 0 ||
    localID <= 0 ||
    sessionID >= UNSET_GUID.sessionID ||
    localID >= UNSET_GUID.localID ||
    !isEqual(value, { sessionID, localID })
  )
    return undefined
  return { sessionID, localID }
}

function canvasTrail(ctx: Context, layer: PixsoLayer) {
  const ancestors = new Set<string>()
  let current: PixsoLayer | undefined = layer
  while (current && current.kind !== 'CANVAS') {
    if (
      ancestors.has(current.id) ||
      current.kind === 'SYMBOL' ||
      (current.kind === 'INSTANCE' && current !== layer) ||
      current.raw.isSoftDeleted ||
      current.raw.phase === 'REMOVED'
    )
      return undefined
    ancestors.add(current.id)
    current = ctx.layers.get(current.parent ?? '')
  }
  return current ? { canvas: current.id, ancestors } : undefined
}

function historicalDestination(ctx: Context, layer: PixsoLayer, address: RuntimeValue) {
  const old = identity(address)
  const prior = guid(old)
  const source = record(layer.raw.guid)
  if (
    !old ||
    !prior ||
    !source ||
    old.sessionID === source.sessionID ||
    ctx.layers.has(prior) ||
    ctx.nodeIds.has(prior) ||
    ctx.graph.getNode(prior)
  )
    return undefined
  return old
}

function liveDestination(ctx: Context, layer: PixsoLayer, address: RuntimeValue) {
  const target = ctx.layers.get(guid(address) ?? '')
  if (target?.kind !== 'FRAME' || !isEqual(target.raw.guid, address)) return undefined
  const node = ctx.graph.getNode(ctx.nodeIds.get(target.id) ?? '')
  if (node?.type !== 'FRAME' || !/^\d+:\d+$/.test(node.id)) return undefined
  const trail = canvasTrail(ctx, layer)
  if (!trail || trail.ancestors.has(target.id) || trail.canvas !== canvasTrail(ctx, target)?.canvas)
    return undefined
  return stringToGuid(node.id)
}

function clickDestination(
  ctx: Context,
  layer: PixsoLayer,
  address: RuntimeValue,
  index: number,
  dense: boolean
) {
  if (index === 3) return liveDestination(ctx, layer, address)
  if (isEqual(address, dense ? zero : UNSET_GUID)) return UNSET_GUID
  if (index === 2) return historicalDestination(ctx, layer, address)
  return undefined
}

function readClickRow(
  row: RuntimeMessage,
  id: NonNullable<ReturnType<typeof identity>>,
  index: number,
  originalId: RuntimeValue,
  masterEvent: RuntimeMessage | undefined,
  masterAction: RuntimeMessage,
  dense: boolean
) {
  const isDeleted = row.isDeleted
  if (typeof isDeleted !== 'boolean' || (index !== 3 && !isDeleted)) return undefined
  if (index === 1) {
    const empty = { id, isDeleted: true }
    const removed = dense
      ? { ...empty, event: { ...masterEvent, interactionType: 'NONE' }, actions: [] }
      : empty
    return isEqual(id, originalId) && isEqual(row, removed) ? { empty } : undefined
  }
  const address = record(list(row.actions)[0])?.transitionNodeID
  if (!address || isEqual(id, originalId)) return undefined
  const scroll: RuntimeMessage = {}
  if (dense) scroll.transitionResetScrollPosition = false
  else if (index !== 3) scroll.transitionResetScrollPosition = true
  const expected = {
    id,
    isDeleted,
    event: dense ? { ...masterEvent, ...click } : click,
    actions: [
      { ...(dense ? masterAction : {}), ...navigation, ...scroll, transitionNodeID: address }
    ]
  }
  if (!isEqual(row, expected)) return undefined
  return { address, scroll, isDeleted }
}

export function clickArchive(
  ctx: Context,
  master: PixsoLayer,
  node: SceneNode,
  layer: PixsoLayer,
  root: RuntimeMessage
) {
  const events = hover(ctx, master)
  const original = events?.[0]
  const wireEvent = record(list(master.raw.prototypeInteractions)[0])
  const masterAction = record(list(wireEvent?.actions)[0])
  const items = list(root.prototypeInteractions)
  if (!events || !original || !masterAction || items.length !== 4) return undefined
  if (
    !isEqual(
      list(layer.raw.prototypeInteractions),
      items.filter((item) => record(item)?.isDeleted === false)
    )
  )
    return undefined
  const prototypeInteractions: RuntimeMessage[] = []
  const seen = new Set<string>()
  const masterEvent = record(wireEvent?.event)
  const dense = Boolean(masterAction.transitionType)
  for (const [index, item] of items.entries()) {
    const row = record(item)
    const id = identity(row?.id)
    const key = guid(id)
    if (!row || !id || !key || seen.has(key)) return undefined
    seen.add(key)
    const entry = readClickRow(row, id, index, original.id, masterEvent, masterAction, dense)
    if (!entry) return undefined
    if (entry.empty) {
      prototypeInteractions.push(entry.empty)
      continue
    }
    const dest = clickDestination(ctx, layer, entry.address, index, dense)
    if (!dest) return undefined
    prototypeInteractions.push({
      id,
      isDeleted: entry.isDeleted,
      event: { ...click },
      actions: [{ ...navigation, ...entry.scroll, transitionNodeID: dest }]
    })
  }
  return {
    events,
    live: prototypeInteractions.filter((entry) => !entry.isDeleted),
    override: { guidPath: { guids: [stringToGuid(node.id)] }, prototypeInteractions }
  }
}
