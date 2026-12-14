import { test, expect } from 'bun:test'

import * as slots from '#pixso/forward/fig/slot/lower.mjs'

import { completeSlotInstanceCaches } from './layout.fixture.mjs'

const g = (localID) => ({ sessionID: 8, localID })
const layer = (i, type, parent, values = {}) => ({
  guid: g(i),
  type,
  parentIndex: { guid: g(parent), position: String(i) },
  size: { x: 100, y: 40 },
  transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
  ...values
})
const instance = (i, parent, master, values = {}) =>
  layer(i, 'INSTANCE', parent, {
    symbolData: { symbolID: g(master), symbolOverrides: [] },
    ...values
  })
const override = (p, data) => ({ guidPath: { guids: p.map(g) }, ...data })
const swap = (target) => ({
  defID: g(12),
  value: { guidValue: g(target) },
  varValue: { dataType: 'SYMBOL_ID', value: { symbolIdValue: { guid: g(target) } } }
})
function setup() {
  const def = {
    id: g(10),
    type: 'SLOT',
    varValue: {
      dataType: 'SLOT_CONTENT_ID',
      value: { slotContentIdValue: { guid: { localID: 0xffffffff, sessionID: 0xffffffff } } }
    }
  }
  const master = layer(2, 'SYMBOL', 1, { componentPropDefs: [def] })
  const slot = layer(3, 'FRAME', 2, {
    componentPropRefs: [{ componentPropNodeField: 'SLOT_CONTENT_ID', defID: g(10) }]
  })
  const child = instance(4, 3, 5)
  const nested = layer(5, 'SYMBOL', 1, {
    componentPropDefs: [{ id: g(12), type: 'INSTANCE_SWAP', initialValue: { guidValue: g(7) } }]
  })
  const icon = instance(6, 5, 7, {
    componentPropRefs: [{ componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID', defID: g(12) }]
  })
  const base = layer(7, 'SYMBOL', 1),
    other = layer(8, 'SYMBOL', 1),
    owner = instance(9, 1, 2)
  const message = {
    nodeChanges: [
      { guid: g(0), type: 'DOCUMENT' },
      layer(1, 'CANVAS', 0),
      master,
      slot,
      child,
      nested,
      icon,
      base,
      other,
      owner,
      layer(13, 'RECTANGLE', 7),
      layer(14, 'RECTANGLE', 8)
    ]
  }
  const report = slots.lowerSlotContent(message)
  child.componentPropAssignments = [swap(7)]
  const overlay = override([3, 4], { componentPropAssignments: [swap(8)] })
  owner.symbolData.symbolOverrides.push(overlay)
  return { message, report, child, owner, overlay, icon, other }
}
const paths = (n) =>
  n.derivedSymbolData.map((row) => row.guidPath.guids.map((v) => v.localID).join('/'))
const authored = (msg) =>
  msg.nodeChanges.map(({ derivedSymbolData: _derivedSymbolData, ...n }) => n)
async function rejects(f, reason) {
  const before = structuredClone(f.message)
  let failure
  try {
    await completeSlotInstanceCaches(f.message, f.report)
  } catch (e) {
    failure = e
  }
  expect(failure?.code).toBe('UNSUPPORTED_SLOT_DEFAULT_CACHE')
  expect(failure.errors.some((e) => e.reason === reason)).toBe(true)
  expect(f.message).toEqual(before)
}
test('enclosing assignment supersedes a nested value, preserving both independent declarations', async () => {
  const f = setup(),
    before = structuredClone(authored(f.message))
  await completeSlotInstanceCaches(f.message, f.report)
  expect(paths(f.owner)).toContain('3/4/6/14')
  expect(paths(f.owner)).not.toContain('3/4/6/13')
  expect(authored(f.message)).toEqual(before)
  expect((await completeSlotInstanceCaches(f.message, f.report)).changedValues).toBe(0)
})
for (const group of ['child', 'overlay'])
  test(`duplicates within the ${group} group still reject atomically`, async () => {
    const f = setup()
    f[group].componentPropAssignments.push(swap(7))
    await rejects(f, 'ambiguous-or-cyclic-instance-swap-property')
  })

function replaced() {
  const f = setup()
  const { message, child, owner, icon } = f
  message.nodeChanges.push(layer(15, 'SYMBOL', 1), layer(16, 'RECTANGLE', 15))
  owner.symbolData.symbolOverrides = [override([3, 4], { overriddenSymbolID: g(15) })]
  icon.overrideKey = g(106)
  child.symbolData.symbolOverrides = [
    override([106], { overriddenSymbolID: g(8) }),
    override([106, 14], { opacity: 0.25 })
  ]
  child.derivedSymbolData = [override([106, 14], { size: { x: 12, y: 14 } })]
  return f
}
test('an override addresses the inner swap only while its declaring component is selected', async () => {
  const f = replaced(),
    before = structuredClone(authored(f.message))
  const r = await completeSlotInstanceCaches(f.message, f.report)
  expect(
    r.limitations.some(
      (v) =>
        v.classification === 'replaced-declaring-component' &&
        v.owner === '8:4' &&
        v.originalTarget === '8:14'
    )
  ).toBe(true)
  expect(paths(f.owner)).toContain('3/4/16')
  expect(paths(f.owner)).not.toContain('3/4/6/14')
  expect(f.child.derivedSymbolData[0].size).toEqual({ x: 12, y: 14 })
  expect(authored(f.message)).toEqual(before)
  f.owner.symbolData.symbolOverrides = []
  await completeSlotInstanceCaches(f.message, f.report)
  expect(paths(f.owner)).toContain('3/4/6/14')
})
test('an invalid authored target in the original component still rejects after replacement', async () => {
  const f = replaced()
  f.child.symbolData.symbolOverrides[1].guidPath.guids[1] = g(404)
  await rejects(f, 'unresolved-property')
})
test('ordered override rows are separate assignment groups, with the last one winning', async () => {
  const f = setup()
  f.owner.symbolData.symbolOverrides.push(override([3, 4], { componentPropAssignments: [swap(7)] }))
  await completeSlotInstanceCaches(f.message, f.report)
  expect(paths(f.owner)).toContain('3/4/6/13')
  expect(paths(f.owner)).not.toContain('3/4/6/14')
})

test('the last explicit swap wins within the outermost applicable layer', async () => {
  const f = setup()
  f.child.symbolData.symbolOverrides = [override([6], { overriddenSymbolID: g(7) })]
  f.owner.symbolData.symbolOverrides = [7, 8].map((id) =>
    override([3, 4, 6], { overriddenSymbolID: g(id) })
  )
  await completeSlotInstanceCaches(f.message, f.report)
  expect(paths(f.owner)).toContain('3/4/6/14')
  expect(paths(f.owner)).not.toContain('3/4/6/13')
})
