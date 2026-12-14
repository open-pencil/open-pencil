import { expect, test } from 'bun:test'

import { verifyInactiveSlotCaches } from '#pixso/forward/fig/slot/cache/index.mjs'
import * as slots from '#pixso/forward/fig/slot/lower.mjs'

import {
  cache,
  complete,
  fixture,
  g,
  node,
  slotDef,
  slotNode,
  sourceWithoutCaches,
  transform
} from './fixture.mjs'
import { completeSlotInstanceCaches } from './layout.fixture.mjs'

const { lowerSlotContent } = slots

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
  expect(report.inactiveCacheEvaluator.derivedBounds).toBe(false)
})

const firstOwnerCacheCandidate = {
  reason: 'unresolved-slot-descendant-path',
  fieldPath: 'Message.nodeChanges[7].derivedSymbolData[0].guidPath.guids'
}

test('never certifies active or ambiguous targets as orphans', async () => {
  const f = fixture()
  f.owner.derivedSymbolData = [{ guidPath: { guids: [f.leaf.guid] } }]
  const active = await verifyInactiveSlotCaches(f.message, [firstOwnerCacheCandidate])
  expect(active.proofs).toEqual([])

  const duplicate = node(80, 'LINE', f.group.guid, { overrideKey: f.leaf.guid })
  f.message.nodeChanges.push(duplicate)
  const ambiguous = await verifyInactiveSlotCaches(f.message, [firstOwnerCacheCandidate])
  expect(ambiguous.proofs).toEqual([])
})

test('never certifies a missing cache path that is also authored', async () => {
  const f = fixture()
  const path = [g(80)]
  f.owner.derivedSymbolData = [{ guidPath: { guids: path } }]
  const derivedOnly = await verifyInactiveSlotCaches(f.message, [firstOwnerCacheCandidate])
  expect(derivedOnly.proofs).toHaveLength(1)

  f.owner.symbolData.symbolOverrides = [{ guidPath: { guids: path }, visible: false }]
  const authored = await verifyInactiveSlotCaches(f.message, [firstOwnerCacheCandidate])
  expect(authored.proofs).toEqual([])
})

test('only certifies missing paths when the owner is placed and evaluates without diagnostics', async () => {
  const f = fixture()
  f.owner.derivedSymbolData = [{ guidPath: { guids: [g(80)] } }]
  f.owner.parentIndex.guid = f.master.guid
  const template = await verifyInactiveSlotCaches(f.message, [firstOwnerCacheCandidate])
  expect(template.proofs).toEqual([])

  f.owner.parentIndex.guid = f.canvas.guid
  f.owner.symbolData.symbolID = g(81)
  const unresolved = await verifyInactiveSlotCaches(f.message, [firstOwnerCacheCandidate])
  expect(unresolved.proofs).toEqual([])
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
  expect(report.sourceEvaluator.derivedBounds).toBe(true)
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

test('deleted swaps do not make an unrelated instance depend on a Slot', async () => {
  const f = fixture()
  const unrelated = node(40, 'INSTANCE', f.canvas.guid, {
    symbolData: { symbolID: g(999), symbolOverrides: [] },
    componentPropAssignments: [
      { defID: g(88), isDeleted: true, value: { guidValue: f.master.guid } }
    ]
  })
  f.message.nodeChanges.push(unrelated)
  const before = structuredClone(unrelated)
  await complete(f)
  expect(unrelated).toEqual(before)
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
