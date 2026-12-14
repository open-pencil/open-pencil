import * as slots from '#pixso/forward/fig/slot/lower.mjs'

import { completeSlotInstanceCaches } from './layout.fixture.mjs'

const { lowerSlotContent } = slots

export const g = (localID, sessionID = 7) => ({ sessionID, localID })
export const id = (value) => `${value.sessionID}:${value.localID}`
const samePath = (left, right) =>
  left.length === right.length && left.every((value, index) => id(value) === id(right[index]))
export const transform = (x = 0, y = 0) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })
export const node = (localID, type, parent, fields = {}) => ({
  guid: g(localID),
  type,
  parentIndex: { guid: parent, position: String(localID).padStart(4, '0') },
  size: { x: 100, y: 50 },
  transform: transform(),
  ...fields
})
export const slotDef = (property) => ({
  id: property,
  type: 'SLOT',
  varValue: {
    dataType: 'SLOT_CONTENT_ID',
    resolvedDataType: 'SLOT_CONTENT_ID',
    value: { slotContentIdValue: { guid: g(0xffffffff, 0xffffffff) } }
  }
})
export const slotNode = (localID, parent, property, fields = {}) =>
  node(localID, 'FRAME', parent, {
    componentPropRefs: [{ defID: property, componentPropNodeField: 'SLOT_CONTENT_ID' }],
    ...fields
  })
export const cache = (owner, path) =>
  owner.derivedSymbolData?.find((entry) => samePath(entry.guidPath.guids, path))
export function fixture() {
  const document = { guid: g(0, 0), type: 'DOCUMENT' }
  const canvas = node(1, 'CANVAS', document.guid)
  const master = node(2, 'SYMBOL', canvas.guid, { componentPropDefs: [slotDef(g(100))] })
  const slot = slotNode(3, master.guid, g(100), {
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE'
  })
  const frame = node(4, 'FRAME', slot.guid, {
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE'
  })
  const group = node(5, 'GROUP', frame.guid, {
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE'
  })
  const leaf = node(6, 'LINE', group.guid, {
    size: { x: 30, y: 0 },
    transform: transform(5, 10),
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE'
  })
  const owner = node(7, 'INSTANCE', canvas.guid, {
    size: { x: 200, y: 100 },
    symbolData: { symbolID: master.guid, symbolOverrides: [] }
  })
  return {
    message: { nodeChanges: [document, canvas, master, slot, frame, group, leaf, owner] },
    document,
    canvas,
    master,
    slot,
    frame,
    group,
    leaf,
    owner
  }
}

export async function complete(f) {
  const slotReport = lowerSlotContent(f.message)
  return completeSlotInstanceCaches(f.message, slotReport)
}

export function sourceWithoutCaches(message) {
  return {
    ...message,
    nodeChanges: message.nodeChanges.map(
      ({ derivedSymbolData: _derivedSymbolData, ...rest }) => rest
    )
  }
}
