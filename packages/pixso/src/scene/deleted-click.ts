import { isEqual } from 'es-toolkit'

import type { RuntimeMessage as R } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'

import type { Context } from './fixed-control'
import { fieldValue, guid, list, record, type PixsoLayer as L } from './wire'
const zero = { sessionID: 0, localID: 0 },
  none = { sessionID: 4294967295, localID: 4294967295 }
const event = { interactionType: 'ON_CLICK' },
  action = {
    transitionType: 'INSTANT_TRANSITION',
    connectionType: 'INTERNAL_NODE',
    navigationType: 'NAVIGATE'
  }
const denseEvent = {
  ...event,
  interactionMaintained: false,
  interactionDuration: 0,
  keyTrigger: {},
  voiceEventPhrase: '',
  transitionTimeout: 0,
  delayMs: 0
}
const denseAction = {
  ...action,
  transitionNodeID: zero,
  transitionDuration: 300,
  easingType: 'LINEAR',
  transitionShouldSmartAnimate: false,
  connectionURL: '',
  overlayRelativePosition: { x: 0, y: 0 },
  transitionPreserveScroll: false,
  easingFunction: [0, 0, 1, 1],
  overflowType: 'NONE',
  extraScrollOffset: { x: 0, y: 0 },
  targetVariable: {
    id: { guid: zero },
    nodeFieldAlias: { stablePathToNode: { guids: [] }, nodeField: 'MISSING', indexOrKey: '' }
  },
  targetVariableSetID: { guid: zero },
  targetVariableModeID: zero,
  conditionalActions: [],
  transitionResetVideoPosition: false,
  transitionResetScrollPosition: false,
  transitionResetInteractiveComponents: false,
  mediaSkipToTime: 0,
  mediaSkipByAmount: 3,
  mediaAction: 'TOGGLE_PLAY_PAUSE'
}
function exactFillStyle(ctx: Context, master: L, m: N, r: R, n: N, root: R) {
  const fill = guid(root.inheritFillStyleID),
    style = fill && ctx.layers.get(fill),
    definition = style && ctx.graph.getNode(ctx.nodeIds.get(style.id) ?? '')
  if (
    !style ||
    !definition ||
    definition.sharedStyleType !== 'FILL' ||
    !definition.source.id ||
    style.raw.isSoftDeleted ||
    style.raw.variableConsumptionMap ||
    ctx.replacedPaints.has(style.id) ||
    definition.source.id !== n.fillStyleId ||
    m.fillStyleId !== n.fillStyleId ||
    !isEqual(style.raw.guid, r.inheritFillStyleID) ||
    !isEqual(master.raw.inheritFillStyleID, root.inheritFillStyleID) ||
    !isEqual(r.fillPaints, style.raw.fillPaints) ||
    !isEqual(n.fills, definition.fills) ||
    !isEqual(n.boundVariables, definition.boundVariables) ||
    n.fills.length !== 1 ||
    !n.boundVariables['fills/0/color']
  )
    return undefined
  return style
}

// A deleted action belongs only to the root override. Never synthesize a live action
// or use a dead external target as an address in the newly numbered document.
export function deletedClicks(ctx: Context, master: L, m: N, r: R, n: N, root: R) {
  const style = exactFillStyle(ctx, master, m, r, n, root)
  if (!style) return undefined
  const compact = fieldValue(root, 'variableConsumptionMap') !== undefined,
    rows = list(root.prototypeInteractions)
  if (
    rows.length !== 2 ||
    n.height !== m.height ||
    r.stackCounterSizing !== 'RESIZE_TO_FIT' ||
    n.source.fig.symbolOverrides.length ||
    r.prototypeInteractions ||
    !isEqual(root, {
      guidPath: { guids: [master.raw.guid] },
      name: n.name,
      size: { x: n.width, y: n.height },
      fillPaints: [],
      inheritFillStyleID: style.raw.guid,
      prototypeInteractions: rows,
      ...(compact ? { variableConsumptionMap: { entries: [] } } : {})
    })
  )
    return undefined
  const prototypeInteractions = deletedInteractionRows(rows, compact)
  if (!prototypeInteractions || !/^\d+:\d+$/.test(m.id)) return undefined
  const [sessionID, localID] = m.id.split(':').map(Number)
  return { guidPath: { guids: [{ sessionID, localID }] }, prototypeInteractions }
}

function deletedInteractionRows(rows: ReturnType<typeof list>, compact: boolean) {
  const seen = new Set<string>(),
    prototypeInteractions = []
  for (const [j, z] of rows.entries()) {
    const entry = record(z),
      key = guid(entry?.id),
      id = record(entry?.id)
    if (
      !id ||
      !key ||
      seen.has(key) ||
      key === '0:0' ||
      key === '4294967295:4294967295' ||
      !/^\d+:\d+$/.test(key)
    )
      return undefined
    const [sessionID, localID] = key.split(':').map(Number)
    if (!isEqual(id, { sessionID, localID }) || sessionID >= 4294967295 || localID >= 4294967295)
      return undefined
    seen.add(key)
    const compactFlags =
      j === 0 ? { transitionResetScrollPosition: true } : { transitionResetVideoPosition: false }
    const flags = compact
      ? compactFlags
      : { transitionResetVideoPosition: false, transitionResetScrollPosition: false }
    const saved = { ...action, transitionNodeID: none, ...flags }
    if (
      !isEqual(entry, {
        id,
        event: compact ? event : denseEvent,
        actions: [compact ? saved : denseAction],
        isDeleted: true
      })
    )
      return undefined
    prototypeInteractions.push({
      id: { sessionID, localID },
      event: { ...event },
      actions: [saved],
      isDeleted: true
    })
  }
  return prototypeInteractions
}
