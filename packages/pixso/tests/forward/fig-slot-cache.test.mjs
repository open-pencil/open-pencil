import { expect, test } from 'bun:test'

import { verifyInactiveSlotCaches } from '#pixso/forward/fig-slot-cache.mjs'
import * as slots from '#pixso/forward/fig-slots.mjs'

import { completeSlotInstanceCaches } from './layout.fixture.mjs'

const { lowerSlotContent } = slots

const g = (localID, sessionID = 7) => ({ sessionID, localID })
const id = (value) => `${value.sessionID}:${value.localID}`
const samePath = (left, right) =>
  left.length === right.length && left.every((value, index) => id(value) === id(right[index]))
const transform = (x = 0, y = 0) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })
const node = (localID, type, parent, fields = {}) => ({
  guid: g(localID),
  type,
  parentIndex: { guid: parent, position: String(localID).padStart(4, '0') },
  size: { x: 100, y: 50 },
  transform: transform(),
  ...fields
})
const slotDef = (property) => ({
  id: property,
  type: 'SLOT',
  varValue: {
    dataType: 'SLOT_CONTENT_ID',
    resolvedDataType: 'SLOT_CONTENT_ID',
    value: { slotContentIdValue: { guid: g(0xffffffff, 0xffffffff) } }
  }
})
const slotNode = (localID, parent, property, fields = {}) =>
  node(localID, 'FRAME', parent, {
    componentPropRefs: [{ defID: property, componentPropNodeField: 'SLOT_CONTENT_ID' }],
    ...fields
  })
const cache = (owner, path) =>
  owner.derivedSymbolData?.find((entry) => samePath(entry.guidPath.guids, path))
function fixture() {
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

async function complete(f) {
  const slotReport = lowerSlotContent(f.message)
  return completeSlotInstanceCaches(f.message, slotReport)
}

function sourceWithoutCaches(message) {
  return {
    ...message,
    nodeChanges: message.nodeChanges.map(
      ({ derivedSymbolData: _derivedSymbolData, ...rest }) => rest
    )
  }
}

test('only source-proven missing derived targets on placed instances may retain orphan cache paths', async () => {
  const f = fixture()
  const unrelated = node(80, 'SYMBOL', f.canvas.guid)
  f.message.nodeChanges.push(unrelated)
  f.owner.symbolData.symbolID = unrelated.guid
  const entry = { guidPath: { guids: [f.leaf.guid] }, size: { x: 11, y: 22 } }
  f.owner.derivedSymbolData = [entry]
  let error
  try {
    lowerSlotContent(f.message)
  } catch (e) {
    error = e
  }
  expect(error.code).toBe('UNSUPPORTED_SLOT_CONTENT')
  const verified = await verifyInactiveSlotCaches(f.message, error.errors)
  expect(verified.proofs).toHaveLength(1)
  const original = structuredClone(entry)
  const report = lowerSlotContent(f.message, verified)
  expect(entry).toEqual(original)
  expect(report.inactiveCacheProofs[0].reason).toBe('source-occurrence-missing-target')
})

test('never certifies an authored path or an active derived target as an orphan', async () => {
  const f = fixture()
  f.owner.derivedSymbolData = [{ guidPath: { guids: [f.leaf.guid] } }]
  const active = await verifyInactiveSlotCaches(f.message, [
    {
      reason: 'unresolved-slot-descendant-path',
      fieldPath: 'Message.nodeChanges[7].derivedSymbolData[0].guidPath.guids'
    }
  ])
  expect(active.proofs).toEqual([])
  f.owner.symbolData.symbolOverrides = [{ guidPath: { guids: [f.leaf.guid] } }]
  const authored = await verifyInactiveSlotCaches(f.message, [
    {
      reason: 'unresolved-slot-descendant-path',
      fieldPath: 'Message.nodeChanges[7].symbolData.symbolOverrides[0].guidPath.guids'
    }
  ])
  expect(authored.proofs).toEqual([])
})

test('materializes SCALE geometry and zero-axis lines without ordinary-container path segments', async () => {
  const f = fixture()
  const report = await complete(f)
  expect(cache(f.owner, [f.slot.guid, f.leaf.guid])).toMatchObject({
    size: { x: 60, y: 0 },
    transform: transform(10, 20)
  })
  expect(cache(f.owner, [f.slot.guid, f.frame.guid])).toBeDefined()
  expect(cache(f.owner, [f.slot.guid, f.group.guid])).toBeDefined()
  expect(cache(f.owner, [f.slot.guid, f.frame.guid, f.group.guid, f.leaf.guid])).toBeUndefined()
  expect(f.owner.derivedSymbolData.some((entry) => entry.guidPath.guids.length === 0)).toBe(false)
  expect(report.changedValues).toBeGreaterThan(0)
})

test('follows nested generated helpers and keeps each actual instance namespace', async () => {
  const f = fixture()
  const inner = node(60, 'SYMBOL', f.canvas.guid, { componentPropDefs: [slotDef(g(101))] })
  const innerSlot = slotNode(61, inner.guid, g(101), {
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE'
  })
  const boundary = node(62, 'INSTANCE', f.slot.guid, {
    symbolData: { symbolID: inner.guid, symbolOverrides: [] },
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE'
  })
  f.frame.parentIndex.guid = innerSlot.guid
  f.message.nodeChanges.push(inner, innerSlot, boundary)
  await complete(f)
  expect(cache(f.owner, [f.slot.guid, boundary.guid, innerSlot.guid, f.leaf.guid])).toMatchObject({
    size: { x: 60, y: 0 }
  })
  expect(cache(f.owner, [f.slot.guid, boundary.guid, f.leaf.guid])).toBeUndefined()
  expect(cache(f.owner, [f.slot.guid, innerSlot.guid, f.leaf.guid])).toBeUndefined()
})

test('uses effective owner-level swaps and replacement-local descendants rather than original defaults', async () => {
  const f = fixture()
  const a = node(20, 'SYMBOL', f.canvas.guid),
    aLeaf = node(21, 'RECTANGLE', a.guid, { size: { x: 12, y: 9 } })
  const b = node(22, 'SYMBOL', f.canvas.guid),
    bLeaf = node(23, 'TEXT', b.guid, {
      size: { x: 37.1250002, y: 11 },
      textData: { characters: 'Replacement' },
      horizontalConstraint: 'SCALE'
    })
  const placed = node(24, 'INSTANCE', f.group.guid, {
    symbolData: { symbolID: a.guid, symbolOverrides: [] },
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE'
  })
  f.message.nodeChanges.push(a, aLeaf, b, bLeaf, placed)
  f.owner.symbolData.symbolOverrides.push({
    guidPath: { guids: [placed.guid] },
    overriddenSymbolID: b.guid
  })
  const original = structuredClone(placed.symbolData)
  await complete(f)
  expect(cache(f.owner, [f.slot.guid, placed.guid, bLeaf.guid])?.size).toEqual({
    x: Math.fround(37.1250002 * 2),
    y: 11
  })
  expect(cache(f.owner, [f.slot.guid, placed.guid, aLeaf.guid])).toBeUndefined()
  expect(placed.symbolData).toEqual(original)
})

test('uses literal replacement-local property defaults when their canonical value is not repeated in initialValue', async () => {
  const f = fixture()
  const a = node(50, 'SYMBOL', f.canvas.guid),
    aLeaf = node(51, 'RECTANGLE', a.guid)
  const b = node(52, 'SYMBOL', f.canvas.guid),
    bLeaf = node(53, 'TEXT', b.guid, {
      size: { x: 19, y: 8 },
      textData: { characters: 'Selected' }
    })
  const independent = node(54, 'SYMBOL', f.canvas.guid, {
    componentPropDefs: [
      {
        id: g(150),
        type: 'INSTANCE_SWAP',
        varValue: { dataType: 'SYMBOL_ID', value: { symbolIdValue: { guid: b.guid } } }
      }
    ]
  })
  const local = node(55, 'INSTANCE', independent.guid, {
    symbolData: { symbolID: a.guid, symbolOverrides: [] },
    componentPropRefs: [{ defID: g(150), componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID' }]
  })
  const placed = node(56, 'INSTANCE', f.group.guid, {
    symbolData: { symbolID: independent.guid, symbolOverrides: [] }
  })
  f.message.nodeChanges.push(a, aLeaf, b, bLeaf, independent, local, placed)
  await complete(f)
  expect(cache(f.owner, [f.slot.guid, placed.guid, local.guid, bLeaf.guid])?.size).toEqual({
    x: 19,
    y: 8
  })
  expect(cache(f.owner, [f.slot.guid, placed.guid, local.guid, aLeaf.guid])).toBeUndefined()
})

test('retains present cache bounds, arbitrary payload and original entries while filling absent geometry', async () => {
  const f = fixture()
  const entry = {
    guidPath: { guids: [f.leaf.guid], marker: 'keep' },
    size: { x: 81, y: 0 },
    fontSize: 18,
    customPayload: { retained: [1, false] }
  }
  f.owner.derivedSymbolData = [entry]
  const slotReport = lowerSlotContent(f.message),
    lowered = sourceWithoutCaches(structuredClone(f.message))
  await completeSlotInstanceCaches(f.message, slotReport)
  expect(f.owner.derivedSymbolData[0]).toBe(entry)
  expect(entry).toMatchObject({
    guidPath: { guids: [f.slot.guid, f.leaf.guid], marker: 'keep' },
    size: { x: 81, y: 0 },
    transform: transform(10, 20),
    fontSize: 18,
    customPayload: { retained: [1, false] }
  })
  expect(sourceWithoutCaches(f.message)).toEqual(lowered)
})

test('recovers live forwarded BOOL aliases without changing deleted bindings', async () => {
  const f = fixture()
  const set = node(30, 'FRAME', f.canvas.guid, {
    isStateGroup: true,
    componentPropDefs: [
      { id: g(111), type: 'TEXT', isDeleted: true },
      { id: g(111), type: 'BOOL', varValue: { dataType: 'BOOLEAN', value: { boolValue: true } } }
    ]
  })
  f.master.parentIndex.guid = set.guid
  f.master.componentPropDefs.push({ id: g(110), parentPropDefId: g(111) })
  const retired = { defID: g(112), componentPropNodeField: 'TEXT_DATA', isDeleted: true }
  f.leaf.componentPropRefs = [retired, { defID: g(110), componentPropNodeField: 'VISIBLE' }]
  f.leaf.visible = true
  f.message.nodeChanges.push(set)
  const slotReport = lowerSlotContent(f.message),
    lowered = sourceWithoutCaches(structuredClone(f.message))
  await completeSlotInstanceCaches(f.message, slotReport)
  expect(cache(f.owner, [f.slot.guid, f.leaf.guid])?.size).toEqual({ x: 60, y: 0 })
  expect(sourceWithoutCaches(f.message)).toEqual(lowered)
  expect(f.slot.symbolData.symbolOverrides[0].componentPropRefs).toEqual([
    { defID: g(110), componentPropNodeField: 'VISIBLE' }
  ])
  expect(f.leaf.componentPropRefs).toEqual([retired])
})

test('rejects forwarded default visibility that would change live auto-layout atomically', async () => {
  const f = fixture()
  f.master.componentPropDefs.push({ id: g(110), type: 'BOOL', initialValue: { boolValue: false } })
  f.leaf.componentPropRefs = [{ defID: g(110), componentPropNodeField: 'VISIBLE' }]
  f.leaf.visible = true
  f.group.stackMode = 'VERTICAL'
  const report = lowerSlotContent(f.message),
    before = structuredClone(f.message)
  let error
  try {
    await completeSlotInstanceCaches(f.message, report)
  } catch (caught) {
    error = caught
  }
  expect(error?.code).toBe('UNSUPPORTED_SLOT_DEFAULT_CACHE')
  expect(
    error.errors.some(
      (item) =>
        item.reason === 'forwarded-visibility-changes-live-auto-layout' &&
        item.path.at(-1).localID === f.leaf.guid.localID
    )
  ).toBe(true)
  expect(f.message).toEqual(before)
})

for (const [name, mutate, reason] of [
  [
    'missing active leaf size',
    (f) => {
      delete f.leaf.size
    },
    'missing-effective-leaf-size'
  ],
  [
    'partial transform',
    (f) => {
      delete f.leaf.transform.m01
    },
    'incomplete-or-nonfinite-transform'
  ],
  [
    'float32 overflow',
    (f) => {
      f.leaf.size.x = 1e100
    },
    'incomplete-or-nonfinite-size'
  ],
  [
    'missing selected component',
    (f) => {
      f.owner.symbolData.symbolOverrides.push({
        guidPath: { guids: [f.slot.guid] },
        overriddenSymbolID: g(999)
      })
    },
    'missing-component'
  ]
])
  test(`rejects ${name} without partially populating any owner cache`, async () => {
    const f = fixture(),
      report = lowerSlotContent(f.message)
    mutate(f)
    const before = structuredClone(f.message)
    let error
    try {
      await completeSlotInstanceCaches(f.message, report)
    } catch (caught) {
      error = caught
    }
    expect(error?.code).toBe('UNSUPPORTED_SLOT_DEFAULT_CACHE')
    expect(error.errors.some((item) => item.reason === reason)).toBe(true)
    expect(f.message).toEqual(before)
  })

test('does not touch unrelated source instances even when their geometry is incomplete', async () => {
  const f = fixture()
  const unrelated = node(40, 'INSTANCE', f.canvas.guid, {
    symbolData: { symbolID: g(999), symbolOverrides: [] }
  })
  f.message.nodeChanges.push(unrelated)
  const before = structuredClone(unrelated)
  await complete(f)
  expect(unrelated).toEqual(before)
})

function numericVariableFixture() {
  const f = fixture(),
    modeA = g(201),
    modeB = g(202)
  f.owner.size = { x: 100, y: 50 }
  const collection = node(200, 'VARIABLE_SET', f.canvas.guid, {
    variableSetModes: [{ id: modeA }, { id: modeB }]
  })
  const alias = (guid) => ({
    dataType: 'ALIAS',
    resolvedDataType: 'FLOAT',
    value: { alias: { guid } }
  })
  const value = (floatValue) => ({
    dataType: 'FLOAT',
    resolvedDataType: 'FLOAT',
    value: { floatValue }
  })
  const second = node(204, 'VARIABLE', f.canvas.guid, {
    variableSetID: { guid: collection.guid },
    variableResolvedType: 'FLOAT',
    variableDataValues: {
      entries: [
        { modeID: modeA, variableData: value(20) },
        { modeID: modeB, variableData: value(30) }
      ]
    }
  })
  const first = node(203, 'VARIABLE', f.canvas.guid, {
    variableSetID: { guid: collection.guid },
    variableResolvedType: 'FLOAT',
    variableDataValues: {
      entries: [
        { modeID: modeA, variableData: alias(second.guid) },
        { modeID: modeB, variableData: alias(second.guid) }
      ]
    }
  })
  f.master.variableModeBySetMap = {
    entries: [{ variableSetID: { guid: collection.guid }, variableModeID: modeB }]
  }
  f.leaf.variableConsumptionMap = {
    entries: [{ variableField: 'WIDTH', variableData: alias(first.guid) }]
  }
  f.message.nodeChanges.push(collection, first, second)
  return { ...f, collection, first, second, modeA, modeB, alias }
}

function publishedVariableFixture() {
  const f = numericVariableFixture()
  const ref = ({ key, version }) => ({ assetRef: { key, version } })
  for (const [record, key] of [
    [f.collection, 'sizes'],
    [f.first, 'dimension'],
    [f.second, 'scale']
  ]) {
    record.key = key
    record.version = 'v2'
    const old = { ...structuredClone(record), guid: g(record.guid.localID + 10), version: 'v1' }
    if (old.variableDataValues)
      old.variableDataValues.entries[1].variableData = {
        dataType: 'FLOAT',
        value: { floatValue: 5 }
      }
    f.message.nodeChanges.push(old)
  }
  f.first.variableSetID = ref(f.collection)
  f.second.variableSetID = ref(f.collection)
  f.master.variableModeBySetMap.entries[0].variableSetID = ref(f.collection)
  f.first.variableDataValues.entries[1].variableData.value.alias = ref(f.second)
  f.leaf.variableConsumptionMap.entries[0].variableData.value.alias = ref(f.first)
  return f
}

test('repeated declarations of a different mode do not change the selected numeric collection', async () => {
  const f = numericVariableFixture()
  const unrelated = node(222, 'VARIABLE_SET', f.canvas.guid, { variableSetModes: [{ id: g(223) }] })
  const other = { variableSetID: { guid: unrelated.guid }, variableModeID: g(223) }
  f.message.nodeChanges.push(unrelated)
  f.master.variableModeBySetMap.entries.push(other, structuredClone(other))
  await complete(f)
  expect(cache(f.owner, [f.slot.guid, f.leaf.guid])?.size.x).toBe(30)
  expect(f.master.variableModeBySetMap.entries).toHaveLength(3)
})

test('ambiguous declarations of the selected numeric collection still fail atomically', async () => {
  const f = numericVariableFixture()
  f.master.variableModeBySetMap.entries.push({
    variableSetID: { guid: f.collection.guid },
    variableModeID: f.modeA
  })
  const report = lowerSlotContent(f.message),
    before = structuredClone(f.message)
  await expect(completeSlotInstanceCaches(f.message, report)).rejects.toMatchObject({
    code: 'UNSUPPORTED_SLOT_DEFAULT_CACHE'
  })
  expect(f.message).toEqual(before)
})

test('matches the exact local revisions of geometry, alias and mode references without replacing them', async () => {
  const f = publishedVariableFixture()
  const report = lowerSlotContent(f.message),
    before = sourceWithoutCaches(structuredClone(f.message))
  await completeSlotInstanceCaches(f.message, report)
  expect(cache(f.owner, [f.slot.guid, f.leaf.guid])?.size.x).toBe(30)
  expect(sourceWithoutCaches(f.message)).toEqual(before)
})

for (const [name, mutate] of [
  [
    'stale alias version',
    (f) => {
      f.second.version = 'v3'
    }
  ],
  [
    'unversioned reference',
    (f) => {
      delete f.leaf.variableConsumptionMap.entries[0].variableData.value.alias.assetRef.version
    }
  ],
  [
    'duplicate version',
    (f) => {
      f.message.nodeChanges.push({ ...f.second, guid: g(999) })
    }
  ],
  [
    'duplicate collection version',
    (f) => {
      f.message.nodeChanges.push({ ...f.collection, guid: g(999) })
    }
  ],
  [
    'collection revision missing',
    (f) => {
      f.collection.version = 'v3'
    }
  ],
  [
    'mixed identity',
    (f) => {
      f.first.variableSetID.guid = f.collection.guid
    }
  ],
  [
    'wrong type',
    (f) => {
      f.second.variableResolvedType = 'STRING'
    }
  ],
  [
    'declared length differs',
    (f) => {
      f.leaf.size.x = 29
    }
  ]
])
  test(`rejects unsafe published geometry: ${name}`, async () => {
    const f = publishedVariableFixture()
    mutate(f)
    const report = lowerSlotContent(f.message),
      before = structuredClone(f.message)
    await expect(completeSlotInstanceCaches(f.message, report)).rejects.toMatchObject({
      code: 'UNSUPPORTED_SLOT_DEFAULT_CACHE'
    })
    expect(f.message).toEqual(before)
  })

test('resolves local numeric aliases through the original helper ancestry and inherited explicit modes without baking bindings', async () => {
  const f = numericVariableFixture(),
    report = lowerSlotContent(f.message)
  const before = sourceWithoutCaches(structuredClone(f.message))
  await completeSlotInstanceCaches(f.message, report)
  expect(cache(f.owner, [f.slot.guid, f.leaf.guid])?.size.x).toBe(30)
  expect(sourceWithoutCaches(f.message)).toEqual(before)
})

test('uses modern numeric parameter bindings over superseded legacy consumption entries', async () => {
  const f = numericVariableFixture()
  f.leaf.parameterConsumptionMap = structuredClone(f.leaf.variableConsumptionMap)
  f.leaf.variableConsumptionMap.entries[0].variableData.value.alias = {
    assetRef: { key: 'superseded' }
  }
  await complete(f)
  expect(cache(f.owner, [f.slot.guid, f.leaf.guid])?.size.x).toBe(30)
})

for (const [name, mutate] of [
  [
    'cyclic local alias',
    (f) => {
      f.second.variableDataValues.entries[1].variableData = f.alias(f.first.guid)
    }
  ],
  [
    'remote alias',
    (f) => {
      f.leaf.variableConsumptionMap.entries[0].variableData.value.alias = {
        assetRef: { key: 'remote' }
      }
    }
  ],
  [
    'missing explicitly selected mode value',
    (f) => {
      f.second.variableDataValues.entries.pop()
    }
  ],
  [
    'ambiguous selected mode value',
    (f) => {
      f.second.variableDataValues.entries.push(
        structuredClone(f.second.variableDataValues.entries[1])
      )
    }
  ]
])
  test(`rejects ${name} atomically even if saved cache bounds exist`, async () => {
    const f = numericVariableFixture()
    f.owner.derivedSymbolData = [{ guidPath: { guids: [f.leaf.guid] }, size: { x: 30, y: 0 } }]
    const report = lowerSlotContent(f.message)
    mutate(f)
    const before = structuredClone(f.message)
    let error
    try {
      await completeSlotInstanceCaches(f.message, report)
    } catch (caught) {
      error = caught
    }
    expect(error?.code).toBe('UNSUPPORTED_SLOT_DEFAULT_CACHE')
    expect(error.errors.some((item) => item.reason === 'unresolved-active-geometry-variable')).toBe(
      true
    )
    expect(f.message).toEqual(before)
  })

test('rejects an enclosing instance mode whose resolved literal disagrees with saved effective bounds', async () => {
  const f = numericVariableFixture()
  f.owner.variableModeBySetMap = {
    entries: [{ variableSetID: { guid: f.collection.guid }, variableModeID: f.modeA }]
  }
  f.owner.derivedSymbolData = [{ guidPath: { guids: [f.leaf.guid] }, size: { x: 30, y: 0 } }]
  const report = lowerSlotContent(f.message),
    before = structuredClone(f.message)
  let error
  try {
    await completeSlotInstanceCaches(f.message, report)
  } catch (caught) {
    error = caught
  }
  expect(error?.code).toBe('UNSUPPORTED_SLOT_DEFAULT_CACHE')
  expect(
    error.errors.some(
      (item) =>
        item.reason === 'literal-geometry-binding-disagrees-with-effective-size' &&
        item.owner === id(f.owner.guid)
    )
  ).toBe(true)
  expect(f.message).toEqual(before)
})

test('honors field-only modern geometry unbinds over legacy aliases without removing either declaration', async () => {
  const f = numericVariableFixture()
  f.leaf.parameterConsumptionMap = { entries: [{ variableField: 'WIDTH' }] }
  f.leaf.variableConsumptionMap.entries[0].variableData.value.alias = {
    assetRef: { key: 'cleared-remote' }
  }
  const report = lowerSlotContent(f.message),
    before = sourceWithoutCaches(structuredClone(f.message))
  await completeSlotInstanceCaches(f.message, report)
  expect(cache(f.owner, [f.slot.guid, f.leaf.guid])?.size).toEqual({ x: 30, y: 0 })
  expect(sourceWithoutCaches(f.message)).toEqual(before)
})

test('honors root and descendant override unbind tombstones while retaining nullable size limits', async () => {
  const f = numericVariableFixture()
  f.master.maxSize = { value: { x: 100 } }
  f.master.variableConsumptionMap = {
    entries: [{ variableField: 'MAX_WIDTH', variableData: f.alias(g(999)) }]
  }
  f.owner.symbolData.symbolOverrides.push(
    {
      guidPath: { guids: [f.master.guid] },
      maxSize: {},
      parameterConsumptionMap: { entries: [{ variableField: 'MAX_WIDTH' }] }
    },
    {
      guidPath: { guids: [f.leaf.guid] },
      parameterConsumptionMap: { entries: [{ variableField: 'WIDTH' }] }
    }
  )
  const report = lowerSlotContent(f.message),
    before = sourceWithoutCaches(structuredClone(f.message))
  await completeSlotInstanceCaches(f.message, report)
  expect(cache(f.owner, [f.slot.guid, f.leaf.guid])?.size.x).toBe(30)
  expect(sourceWithoutCaches(f.message)).toEqual(before)
})

test('composes inherited instance scale with numeric binding declaration units exactly', async () => {
  const f = numericVariableFixture()
  f.owner.symbolData.uniformScaleFactor = 2
  f.owner.size = { x: 200, y: 100 }
  await complete(f)
  expect(cache(f.owner, [f.slot.guid, f.leaf.guid])?.size).toEqual({ x: 60, y: 0 })
})

for (const [name, variableData] of [
  ['empty object', {}],
  ['null payload', null],
  ['empty numeric payload', { dataType: 'FLOAT', resolvedDataType: 'FLOAT', value: {} }]
]) {
  test(`rejects a present malformed geometry binding (${name}) rather than treating it as an unbind`, async () => {
    const f = numericVariableFixture()
    f.leaf.parameterConsumptionMap = { entries: [{ variableField: 'WIDTH', variableData }] }
    const report = lowerSlotContent(f.message),
      before = structuredClone(f.message)
    let error
    try {
      await completeSlotInstanceCaches(f.message, report)
    } catch (caught) {
      error = caught
    }
    const diagnostic = error?.errors.find(
      (item) =>
        item.reason === 'unresolved-active-geometry-variable' && item.owner === id(f.owner.guid)
    )
    expect(diagnostic?.variableField).toBe('WIDTH')
    expect(diagnostic?.provenance.sourceId).toBe(id(f.leaf.guid))
    expect(diagnostic?.provenance.sourceRecords[0].parameterBindings).toEqual([
      { variableField: 'WIDTH', variableData }
    ])
    expect(f.message).toEqual(before)
  })
}

for (const evaluated of [20.000001907348633, 20.200000762939453, 11]) {
  test(`retains strict cached-size disagreement at ${evaluated} and exposes the actual cache basis`, async () => {
    const f = numericVariableFixture()
    f.leaf.size.x = 20
    f.second.variableDataValues.entries[1].variableData.value.floatValue = 20
    f.owner.derivedSymbolData = [
      { guidPath: { guids: [f.leaf.guid] }, size: { x: evaluated, y: 0 } }
    ]
    const report = lowerSlotContent(f.message),
      before = structuredClone(f.message)
    let error
    try {
      await completeSlotInstanceCaches(f.message, report)
    } catch (caught) {
      error = caught
    }
    const diagnostic = error?.errors.find(
      (item) =>
        item.reason === 'literal-geometry-binding-disagrees-with-effective-size' &&
        item.owner === id(f.owner.guid)
    )
    expect(diagnostic).toMatchObject({
      expected: 20,
      evaluated,
      expectedFloat32: 20,
      evaluatedFloat32: Math.fround(evaluated)
    })
    expect(diagnostic?.provenance).toMatchObject({
      sourceId: id(f.leaf.guid),
      layoutScale: 1,
      variableBindingScale: 1,
      effective: { x: evaluated, y: 0 }
    })
    expect(diagnostic?.provenance.sourceRecords[0].value).toEqual({ x: 20, y: 0 })
    expect(diagnostic?.provenance.derivedRecords).toContainEqual(
      expect.objectContaining({
        declaredBy: id(f.owner.guid),
        index: 0,
        value: { x: evaluated, y: 0 }
      })
    )
    expect(f.message).toEqual(before)
  })
}

test('reports original NaN cache coordinates as NaN rather than JSON null or schema defaults', async () => {
  const f = fixture()
  f.owner.derivedSymbolData = [
    { guidPath: { guids: [f.leaf.guid] }, size: { x: Number.NaN, y: Number.NaN } }
  ]
  const report = lowerSlotContent(f.message),
    before = structuredClone(f.message)
  let error
  try {
    await completeSlotInstanceCaches(f.message, report)
  } catch (caught) {
    error = caught
  }
  const diagnostic = error?.errors.find(
    (item) => item.reason === 'incomplete-or-nonfinite-size' && item.owner === id(f.owner.guid)
  )
  const serializedDiagnostic = JSON.stringify(diagnostic)
  expect(JSON.parse(serializedDiagnostic).provenance).toMatchObject({
    effective: { x: 'NaN', y: 'NaN' },
    sourceRecords: [expect.objectContaining({ value: { x: 30, y: 0 } })],
    derivedRecords: [
      expect.objectContaining({ declaredBy: id(f.owner.guid), value: { x: 'NaN', y: 'NaN' } })
    ]
  })
  expect(f.message).toEqual(before)
})

test('keeps aspect-locked measured bounds rejected with both authoring and occurrence bases', async () => {
  const f = numericVariableFixture()
  const glyph = node(250, 'SYMBOL', f.canvas.guid, {
    size: { x: 32, y: 32 },
    targetAspectRatio: { value: { x: 100, y: 101 } }
  })
  f.leaf.type = 'INSTANCE'
  f.leaf.size = { x: 20, y: 20 }
  f.leaf.symbolData = { symbolID: glyph.guid, symbolOverrides: [] }
  f.leaf.variableConsumptionMap.entries.push({
    variableField: 'HEIGHT',
    variableData: f.alias(f.first.guid)
  })
  f.second.variableDataValues.entries[1].variableData.value.floatValue = 20
  f.message.nodeChanges.push(glyph)
  f.owner.derivedSymbolData = [
    { guidPath: { guids: [f.leaf.guid] }, size: { x: 20.000001907348633, y: 20.200000762939453 } }
  ]
  const report = lowerSlotContent(f.message),
    before = structuredClone(f.message)
  let error
  try {
    await completeSlotInstanceCaches(f.message, report)
  } catch (caught) {
    error = caught
  }
  const diagnostic = error?.errors.find(
    (item) =>
      item.reason === 'literal-geometry-binding-disagrees-with-effective-size' &&
      item.owner === id(f.owner.guid) &&
      item.variableField === 'HEIGHT'
  )
  expect(diagnostic).toMatchObject({ expected: 20, evaluated: 20.200000762939453 })
  expect(diagnostic?.provenance.layout.targetAspectRatio).toEqual({ value: { x: 100, y: 101 } })
  expect(diagnostic?.provenance.sourceRecords).toContainEqual(
    expect.objectContaining({
      declaredBy: id(glyph.guid),
      value: { x: 32, y: 32 },
      layout: expect.objectContaining({ targetAspectRatio: { value: { x: 100, y: 101 } } })
    })
  )
  expect(f.message).toEqual(before)
})

test('keeps HUG-vs-binding disagreement rejected and exposes the layout-only claim and measured text child', async () => {
  const f = numericVariableFixture()
  f.leaf.type = 'FRAME'
  f.leaf.size = { x: 38, y: 38 }
  f.leaf.stackMode = 'HORIZONTAL'
  f.leaf.stackPrimarySizing = 'FIXED'
  f.second.variableDataValues.entries[1].variableData.value.floatValue = 38
  const text = node(251, 'TEXT', f.leaf.guid, {
    size: { x: 11, y: 24 },
    textAutoResize: 'WIDTH_AND_HEIGHT',
    textData: { characters: '3' }
  })
  f.message.nodeChanges.push(text)
  f.owner.symbolData.symbolOverrides.push({
    guidPath: { guids: [f.leaf.guid] },
    stackPrimarySizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'
  })
  f.owner.derivedSymbolData = [{ guidPath: { guids: [f.leaf.guid] }, size: { x: 11, y: 38 } }]
  const report = lowerSlotContent(f.message),
    before = structuredClone(f.message)
  let error
  try {
    await completeSlotInstanceCaches(f.message, report)
  } catch (caught) {
    error = caught
  }
  const diagnostic = error?.errors.find(
    (item) =>
      item.reason === 'literal-geometry-binding-disagrees-with-effective-size' &&
      item.owner === id(f.owner.guid)
  )
  expect(diagnostic).toMatchObject({ expected: 38, evaluated: 11 })
  expect(diagnostic?.provenance.layout.stackPrimarySizing).toBe('RESIZE_TO_FIT_WITH_IMPLICIT_SIZE')
  expect(diagnostic?.provenance.propertyClaims).toContainEqual(
    expect.objectContaining({
      declaredBy: id(f.owner.guid),
      layout: expect.objectContaining({ stackPrimarySizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE' })
    })
  )
  expect(diagnostic?.provenance.children).toContainEqual(
    expect.objectContaining({
      sourceId: id(text.guid),
      size: { x: 11, y: 24 },
      layout: expect.objectContaining({ textAutoResize: 'WIDTH_AND_HEIGHT' })
    })
  )
  expect(f.message).toEqual(before)
})
