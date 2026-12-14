import { expect, test } from 'bun:test'

import { lowerSlotContent } from '#pixso/forward/fig/slot/lower.mjs'

const guid = (localID) => ({ sessionID: 31, localID })
const layer = (localID, type, parent) => ({
  guid: guid(localID),
  type,
  parentIndex: { guid: guid(parent), position: '!' }
})

test('forwards inherited false visibility without consuming the literal or changing path provenance', () => {
  const parentDef = { id: guid(21), type: 'BOOL' }
  const childDef = {
    id: guid(22),
    parentPropDefId: parentDef.id,
    initialValue: { boolValue: false },
    varValue: { dataType: 'BOOLEAN', value: { boolValue: true } }
  }
  const master = {
    ...layer(2, 'SYMBOL', 1),
    componentPropDefs: [{ id: guid(20), type: 'SLOT' }, parentDef, childDef]
  }
  const slot = {
    ...layer(3, 'FRAME', 2),
    componentPropRefs: [{ defID: guid(20), componentPropNodeField: 'SLOT_CONTENT_ID' }]
  }
  const reference = { defID: childDef.id, componentPropNodeField: 'VISIBLE' }
  const text = {
    ...layer(4, 'TEXT', 3),
    overrideKey: guid(40),
    componentPropRefs: [reference]
  }
  const cache = { guidPath: { guids: [text.overrideKey] }, size: { x: 70, y: 30 } }
  const instance = {
    ...layer(5, 'INSTANCE', 1),
    symbolData: { symbolID: master.guid },
    derivedSymbolData: [cache]
  }
  const message = { nodeChanges: [layer(1, 'CANVAS', 0), master, slot, text, instance] }
  const before = structuredClone(message)
  expect(() => lowerSlotContent(message)).toThrow(
    'default-descendant-property-reference-needs-forwarding'
  )
  expect(message).toEqual(before)

  childDef.varValue.value.boolValue = false
  const originalDefinition = structuredClone(childDef)
  const report = lowerSlotContent(message)
  expect(text.componentPropRefs).toBeUndefined()
  expect(slot.symbolData.symbolOverrides).toEqual([
    { guidPath: { guids: [text.guid] }, componentPropRefs: [reference] }
  ])
  expect(childDef).toEqual(originalDefinition)
  expect(cache.guidPath.guids).toEqual([slot.guid, text.guid])
  expect(report.changes[0]).toMatchObject({
    kind: 'forward-slot-descendant-property-reference',
    fieldPath: 'Message.nodeChanges[3].componentPropRefs[0]'
  })
})
