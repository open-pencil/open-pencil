import { expect, test } from 'bun:test'

import * as slots from '#pixso/forward/fig/slot/lower.mjs'

const { lowerSlotContent } = slots
const g = (id, sessionID = 1) => ({ sessionID, localID: id })
const p = (id) => g(id, 9)
const none = g(0xffffffff, 0xffffffff)
const swap = (guid) => ({
  dataType: 'SYMBOL_ID',
  resolvedDataType: 'SYMBOL_ID',
  value: { symbolIdValue: { guid } }
})
const slot = (id) => ({
  id,
  type: 'SLOT',
  initialValue: {},
  varValue: {
    dataType: 'SLOT_CONTENT_ID',
    resolvedDataType: 'SLOT_CONTENT_ID',
    value: { slotContentIdValue: { guid: none } }
  }
})
const node = (id, type, parent, extra = {}) => ({
  guid: g(id),
  type,
  parentIndex: { guid: parent, position: String(id) },
  ...extra
})
const slotFrame = (id, parent, def) =>
  node(id, 'FRAME', parent, {
    componentPropRefs: [{ defID: def, componentPropNodeField: 'SLOT_CONTENT_ID' }]
  })

function fixture() {
  const doc = { guid: g(0, 0), type: 'DOCUMENT' }
  const canvas = node(1, 'CANVAS', doc.guid)
  const outer = node(2, 'SYMBOL', canvas.guid, { componentPropDefs: [slot(p(1))] })
  const prefixSlot = slotFrame(3, outer.guid, p(1))
  const set = node(4, 'FRAME', canvas.guid, { isStateGroup: true })
  const active = node(5, 'SYMBOL', set.guid)
  const alternate = node(6, 'SYMBOL', set.guid, { componentPropDefs: [slot(p(2))] })
  const boundary = node(7, 'INSTANCE', prefixSlot.guid, {
    symbolData: { symbolID: active.guid, symbolOverrides: [] }
  })
  const ordinary = node(8, 'FRAME', alternate.guid)
  const inactiveSlot = slotFrame(9, ordinary.guid, p(2))
  const innerFrame = node(10, 'FRAME', inactiveSlot.guid)
  const innerContainer = node(11, 'FRAME', innerFrame.guid)
  const leaf = node(12, 'TEXT', innerContainer.guid, {
    overrideKey: g(12, 8),
    textData: { characters: 'cache leaf' }
  })
  const cache = {
    guidPath: { guids: [boundary.guid, leaf.guid], extra: 'path-metadata' },
    size: { x: 77, y: 19 },
    opacity: 0.4,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 } }],
    customPayload: { retained: [1, 'two', false] }
  }
  const owner = node(13, 'INSTANCE', canvas.guid, {
    symbolData: { symbolID: outer.guid, symbolOverrides: [] },
    derivedSymbolData: [cache]
  })
  const message = {
    nodeChanges: [
      doc,
      canvas,
      outer,
      prefixSlot,
      set,
      active,
      alternate,
      boundary,
      ordinary,
      inactiveSlot,
      innerFrame,
      innerContainer,
      leaf,
      owner
    ]
  }
  return {
    message,
    canvas,
    outer,
    prefixSlot,
    set,
    active,
    alternate,
    boundary,
    ordinary,
    inactiveSlot,
    innerFrame,
    innerContainer,
    leaf,
    cache,
    owner
  }
}

function refuse(f, reason = 'unresolved-slot-descendant-path') {
  const before = structuredClone(f.message)
  expect(() => lowerSlotContent(f.message)).toThrow(reason)
  expect(f.message).toEqual(before)
}

test('inserts prefix and inactive slot boundaries without changing cache payload or active selection', () => {
  const f = fixture()
  const payload = structuredClone(f.cache)
  const selection = structuredClone(f.boundary.symbolData)
  const report = lowerSlotContent(f.message)
  const after = [f.prefixSlot.guid, f.boundary.guid, f.inactiveSlot.guid, f.leaf.guid]
  expect(f.cache).toEqual({ ...payload, guidPath: { ...payload.guidPath, guids: after } })
  expect(f.boundary.symbolData).toEqual(selection)
  expect(f.owner.symbolData.symbolID).toEqual(f.outer.guid)
  expect(report.conditionalCachePaths).toEqual([
    {
      fieldPath: 'Message.nodeChanges[13].derivedSymbolData[0].guidPath.guids',
      resolution: 'conditional-inactive-variant-cache',
      branches: [
        {
          activeComponent: f.active.guid,
          cacheVariant: f.alternate.guid,
          componentSet: f.set.guid,
          boundaryInstance: f.boundary.guid,
          pathIndex: 1,
          exactGuid: f.leaf.guid
        }
      ],
      before: payload.guidPath.guids,
      after
    }
  ])
  expect(report.changes.some((change) => change.kind === 'rebase-conditional-cache-path')).toBe(
    true
  )
})

// The inactive variant's child consumes a swap property. The active variant
// deliberately defines the same ID differently, so reusing its context is wrong.
function propertyFixture() {
  const f = fixture()
  const wrong = node(20, 'SYMBOL', f.canvas.guid)
  const correct = node(21, 'SYMBOL', f.canvas.guid, { componentPropDefs: [slot(p(4))] })
  const correctSlot = slotFrame(22, correct.guid, p(4))
  const suffix = node(23, 'TEXT', correctSlot.guid)
  const child = node(24, 'INSTANCE', f.ordinary.guid, {
    symbolData: { symbolID: wrong.guid, symbolOverrides: [] },
    componentPropRefs: [{ defID: p(5), componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID' }]
  })
  f.active.componentPropDefs = [
    {
      id: p(5),
      type: 'INSTANCE_SWAP',
      initialValue: { guidValue: wrong.guid },
      varValue: swap(wrong.guid)
    }
  ]
  f.alternate.componentPropDefs.push({
    id: p(5),
    type: 'INSTANCE_SWAP',
    initialValue: { guidValue: correct.guid },
    varValue: swap(correct.guid)
  })
  f.cache.guidPath.guids = [f.boundary.guid, child.guid, suffix.guid]
  f.message.nodeChanges.push(wrong, correct, correctSlot, suffix, child)
  return { ...f, wrong, correct, correctSlot, suffix, child }
}
const propertyPath = (f) => [
  f.prefixSlot.guid,
  f.boundary.guid,
  f.child.guid,
  f.correctSlot.guid,
  f.suffix.guid
]

function replacedSlotFixture() {
  const f = fixture()
  const value = (guid) => ({
    dataType: 'SLOT_CONTENT_ID',
    resolvedDataType: 'SLOT_CONTENT_ID',
    value: { slotContentIdValue: { guid } }
  })
  f.boundary.symbolData.symbolID = f.alternate.guid
  const previous = node(60, 'FRAME', f.canvas.guid, { isSlotContent: true, overrideKey: none })
  const active = node(61, 'FRAME', f.canvas.guid, { isSlotContent: true, overrideKey: none })
  const previousLeaf = node(62, 'TEXT', previous.guid)
  const activeLeaf = node(63, 'TEXT', active.guid)
  f.boundary.componentPropAssignments = [{ defID: p(2), varValue: value(previous.guid) }]
  f.owner.symbolData.symbolOverrides.push({
    guidPath: { guids: [f.boundary.guid] },
    componentPropAssignments: [{ defID: p(2), varValue: value(active.guid) }]
  })
  f.cache.guidPath.guids = [f.boundary.guid, previousLeaf.guid]
  f.message.nodeChanges.push(previous, active, previousLeaf, activeLeaf)
  return { ...f, previous, active, previousLeaf, activeLeaf }
}

test('rebases cached exact content from a locally overridden slot without changing the active assignment', () => {
  const f = replacedSlotFixture()
  const before = structuredClone(f.cache)
  const report = lowerSlotContent(f.message)
  expect(f.cache).toEqual({
    ...before,
    guidPath: {
      ...before.guidPath,
      guids: [f.prefixSlot.guid, f.boundary.guid, f.inactiveSlot.guid, f.previousLeaf.guid]
    }
  })
  expect(f.boundary.componentPropAssignments[0].value.guidValue).toEqual(f.previous.guid)
  expect(f.owner.symbolData.symbolOverrides[0].componentPropAssignments[0].value.guidValue).toEqual(
    f.active.guid
  )
  expect(report.conditionalCachePaths[0].resolution).toBe('conditional-inactive-slot-cache')
})

test('does not rebase an authored override to inactive slot content', () => {
  const f = replacedSlotFixture()
  f.owner.symbolData.symbolOverrides.push(f.cache)
  delete f.owner.derivedSymbolData
  refuse(f)
})

test('keeps a cache for the previous literal component after a nested contextual swap', () => {
  const f = propertyFixture()
  const prior = node(80, 'TEXT', f.wrong.guid, { overrideKey: g(80, 8) })
  f.message.nodeChanges.push(prior)
  f.cache.guidPath.guids = [f.boundary.guid, f.child.guid, prior.overrideKey]
  const report = lowerSlotContent(f.message)
  expect(f.cache.guidPath.guids).toEqual([
    f.prefixSlot.guid,
    f.boundary.guid,
    f.child.guid,
    prior.guid
  ])
  expect(f.child.symbolData.symbolID).toEqual(f.wrong.guid)
  expect(report.conditionalCachePaths[0].resolution).toBe('conditional-inactive-component-cache')
})

test('refuses the same previous component for an authored override', () => {
  const f = propertyFixture()
  const prior = node(80, 'TEXT', f.wrong.guid, { overrideKey: g(80, 8) })
  f.message.nodeChanges.push(prior)
  f.cache.guidPath.guids = [f.boundary.guid, f.child.guid, prior.overrideKey]
  f.owner.symbolData.symbolOverrides.push(f.cache)
  delete f.owner.derivedSymbolData
  refuse(f)
})

test('reconstructs alternate definitions and defaults rather than active variant defaults', () => {
  const f = propertyFixture()
  lowerSlotContent(f.message)
  expect(f.cache.guidPath.guids).toEqual(propertyPath(f))
  expect(f.child.symbolData.symbolID).toEqual(f.wrong.guid)
  expect(f.boundary.symbolData.symbolID).toEqual(f.active.guid)
})

test('retains boundary instance assignments and enclosing override overlays with normal precedence', () => {
  const f = propertyFixture()
  f.alternate.componentPropDefs.at(-1).initialValue.guidValue = f.wrong.guid
  f.alternate.componentPropDefs.at(-1).varValue = swap(f.wrong.guid)
  f.boundary.componentPropAssignments = [{ defID: p(5), varValue: swap(f.wrong.guid) }]
  f.owner.symbolData.symbolOverrides.push({
    guidPath: { guids: [f.boundary.guid] },
    componentPropAssignments: [{ defID: p(5), varValue: swap(f.correct.guid) }]
  })
  lowerSlotContent(f.message)
  expect(f.cache.guidPath.guids).toEqual(propertyPath(f))
  expect(f.boundary.componentPropAssignments[0].varValue).toEqual(swap(f.wrong.guid))
})

test('uses boundary instance assignments in the alternate context without an overlay', () => {
  const f = propertyFixture()
  f.alternate.componentPropDefs.at(-1).initialValue.guidValue = f.wrong.guid
  f.alternate.componentPropDefs.at(-1).varValue = swap(f.wrong.guid)
  f.boundary.componentPropAssignments = [{ defID: p(5), varValue: swap(f.correct.guid) }]
  lowerSlotContent(f.message)
  expect(f.cache.guidPath.guids).toEqual(propertyPath(f))
})

for (const [name, mutate] of [
  [
    'cross-set exact GUID',
    (f) => {
      f.alternate.parentIndex.guid = f.canvas.guid
    }
  ],
  [
    'non-FRAME component set',
    (f) => {
      f.set.type = 'GROUP'
    }
  ],
  [
    'implicit set inferred from siblings',
    (f) => {
      delete f.set.isStateGroup
    }
  ],
  [
    'overrideKey-only inactive target outside variant set',
    (f) => {
      f.cache.guidPath.guids[1] = f.leaf.overrideKey
      f.alternate.parentIndex.guid = f.canvas.guid
    }
  ],
  [
    'ambiguous alternate alias',
    (f) => {
      f.innerFrame.overrideKey = f.leaf.guid
    }
  ],
  [
    'implicit INSTANCE crossing',
    (f) => {
      f.ordinary.type = 'INSTANCE'
      f.ordinary.symbolData = { symbolID: f.active.guid }
    }
  ],
  [
    'cyclic structural parent chain',
    (f) => {
      f.ordinary.parentIndex.guid = f.innerContainer.guid
    }
  ],
  [
    'unresolved continuation after valid conditional prefix',
    (f) => {
      f.cache.guidPath.guids.push(g(999))
    }
  ],
  [
    'authored path to inactive variant',
    (f) => {
      f.owner.symbolData.symbolOverrides.push(f.cache)
      delete f.owner.derivedSymbolData
    }
  ],
  [
    'narrowed ordinary FRAME cannot escape to a sibling variant',
    (f) => {
      const local = node(30, 'FRAME', f.active.guid)
      f.message.nodeChanges.push(local)
      f.cache.guidPath.guids.splice(1, 0, local.guid)
    }
  ],
  [
    'explicit component root cannot be reinterpreted as a peer variant',
    (f) => {
      f.cache.guidPath.guids.splice(1, 0, f.active.guid)
    }
  ]
])
  test(`atomically refuses ${name}`, () => {
    const f = fixture()
    mutate(f)
    refuse(f)
  })

for (const [name, value] of [
  [
    'dynamic property',
    { dataType: 'ALIAS', resolvedDataType: 'SYMBOL_ID', value: { alias: { guid: p(99) } } }
  ],
  [
    'external property',
    {
      dataType: 'SYMBOL_ID',
      value: { symbolIdValue: { guid: g(21), assetRef: { key: 'external' } } }
    }
  ]
])
  test(`does not accept a conditional cache with ${name} continuation`, () => {
    const f = propertyFixture()
    f.boundary.componentPropAssignments = [{ defID: p(5), varValue: value }]
    refuse(f)
  })

test('scopes inactive aliases to one sibling variant, ignoring duplicates from other sets', () => {
  const f = fixture()
  f.cache.guidPath.guids[1] = f.leaf.overrideKey
  const other = node(70, 'SYMBOL', f.canvas.guid)
  const duplicate = node(71, 'TEXT', other.guid, { overrideKey: f.leaf.overrideKey })
  f.message.nodeChanges.push(other, duplicate)
  const report = lowerSlotContent(f.message)
  expect(f.cache.guidPath.guids).toEqual([
    f.prefixSlot.guid,
    f.boundary.guid,
    f.inactiveSlot.guid,
    f.leaf.guid
  ])
  expect(report.conditionalCachePaths[0].branches[0].aliasGuid).toEqual(f.leaf.overrideKey)
})

test('rejects an inactive alias shared by multiple sibling variants without choosing arbitrarily', () => {
  const f = fixture()
  f.cache.guidPath.guids[1] = f.leaf.overrideKey
  const other = node(70, 'SYMBOL', f.set.guid)
  const duplicate = node(71, 'TEXT', other.guid, { overrideKey: f.leaf.overrideKey })
  f.message.nodeChanges.push(other, duplicate)
  refuse(f)
})

test('ambiguous active aliases cannot fall through into conditional routing', () => {
  const f = fixture()
  f.message.nodeChanges.push(
    node(40, 'TEXT', f.active.guid, { overrideKey: f.leaf.guid }),
    node(41, 'TEXT', f.active.guid, { overrideKey: f.leaf.guid })
  )
  refuse(f, 'ambiguous-override-path')
})

test('one unresolved cache rolls back all otherwise valid conditional rebases and slot edits', () => {
  const f = fixture()
  f.owner.derivedSymbolData.push({
    ...structuredClone(f.cache),
    guidPath: { guids: [f.boundary.guid, f.leaf.guid, g(999)] }
  })
  refuse(f)
})

for (const [name, mutate] of [
  [
    'missing alternate property definition',
    (f) => {
      f.alternate.componentPropDefs.pop()
    }
  ],
  [
    'duplicate alternate property definitions',
    (f) => {
      f.alternate.componentPropDefs.push(structuredClone(f.alternate.componentPropDefs.at(-1)))
    }
  ],
  [
    'cyclic alternate property alias',
    (f) => {
      f.alternate.componentPropDefs.at(-1).parentPropDefId = p(5)
    }
  ],
  [
    'missing alternate property default',
    (f) => {
      delete f.alternate.componentPropDefs.at(-1).initialValue
      delete f.alternate.componentPropDefs.at(-1).varValue
    }
  ]
])
  test(`atomically refuses ${name} instead of borrowing active definitions`, () => {
    const f = propertyFixture()
    mutate(f)
    refuse(f)
  })

test('supports a cache branch at the owner boundary without any selected-component mutation', () => {
  const f = fixture()
  f.owner.symbolData.symbolID = f.active.guid
  f.cache.guidPath.guids = [f.leaf.guid]
  const report = lowerSlotContent(f.message)
  expect(f.cache.guidPath.guids).toEqual([f.inactiveSlot.guid, f.leaf.guid])
  expect(f.owner.symbolData.symbolID).toEqual(f.active.guid)
  expect(report.conditionalCachePaths[0].branches[0].boundaryInstance).toEqual(f.owner.guid)
})
