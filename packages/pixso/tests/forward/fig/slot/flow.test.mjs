import { test, expect } from 'bun:test'

import { flowWitness } from '#pixso/forward/fig/slot/flow.mjs'
import * as slots from '#pixso/forward/fig/slot/lower.mjs'

import { computeLayout } from '@open-pencil/core/layout'

import { completeSlotInstanceCaches } from './layout.fixture.mjs'

const g = (localID) => ({ sessionID: 31, localID })
const at = (x = 0, y = 0) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })
const layer = (i, type, parent, width, attrs = {}) => ({
  guid: g(i),
  type,
  parentIndex: { guid: g(parent), position: String(i) },
  visible: true,
  size: { x: width, y: 20 },
  transform: at(),
  ...attrs
})
function setup() {
  const master = layer(2, 'SYMBOL', 1, 130, {
    stackMode: 'HORIZONTAL',
    stackPrimarySizing: 'FIXED',
    stackCounterSizing: 'FIXED',
    componentPropDefs: [
      {
        id: g(20),
        type: 'SLOT',
        varValue: {
          dataType: 'SLOT_CONTENT_ID',
          value: { slotContentIdValue: { guid: { localID: 4294967295, sessionID: 4294967295 } } }
        }
      },
      { id: g(21), type: 'BOOL', initialValue: { boolValue: true } }
    ]
  })
  const slot = layer(3, 'FRAME', 2, 5, {
    stackPositioning: 'ABSOLUTE',
    componentPropRefs: [{ componentPropNodeField: 'SLOT_CONTENT_ID', defID: g(20) }]
  })
  const icon = layer(4, 'FRAME', 2, 20, {
    componentPropRefs: [{ componentPropNodeField: 'VISIBLE', defID: g(21) }]
  })
  const label = layer(5, 'FRAME', 2, 80, { transform: at(20) })
  const placed = layer(6, 'INSTANCE', 1, 100, {
    stackMode: 'HORIZONTAL',
    symbolData: { symbolID: g(2), symbolOverrides: [] },
    componentPropAssignments: [{ defID: g(21), value: { boolValue: false } }],
    derivedSymbolData: [{ guidPath: { guids: [g(5)] }, transform: at(), size: { x: 80, y: 20 } }]
  })
  const message = {
    nodeChanges: [
      { guid: g(0), type: 'DOCUMENT' },
      layer(1, 'CANVAS', 0, 400),
      master,
      slot,
      icon,
      label,
      placed
    ]
  }
  return { message, master, slot, icon, label, placed }
}
const entry = (f, id) =>
  f.placed.derivedSymbolData.find(
    (e) => e.guidPath.guids.length === 1 && e.guidPath.guids[0].localID === id
  )
const declared = (msg) =>
  msg.nodeChanges.map(({ derivedSymbolData: _derivedSymbolData, ...n }) => n)
async function accepted(f) {
  const report = slots.lowerSlotContent(f.message),
    before = structuredClone(declared(f.message))
  const plan = await completeSlotInstanceCaches(f.message, report)
  expect(declared(f.message)).toEqual(before)
  const saved = structuredClone(f.message)
  expect((await completeSlotInstanceCaches(f.message, report)).changedValues).toBe(0)
  expect(f.message).toEqual(saved)
  return { ...plan, slotMappings: report.mappings }
}
async function refused(f, expected) {
  const report = slots.lowerSlotContent(f.message),
    before = structuredClone(f.message)
  let errors
  try {
    await completeSlotInstanceCaches(f.message, report)
  } catch (e) {
    errors = e.errors
  }
  expect(errors?.some((e) => e.reason === expected)).toBe(true)
  expect(f.message).toEqual(before)
}
test('checks bound distances at occurrence scale before solving placement', () => {
  const parent = {
    properties: layer(2, 'FRAME', 1, 100, { stackMode: 'HORIZONTAL', stackSpacing: 8 }),
    children: [],
    variableBindingScales: { itemSpacing: 2 }
  }
  const options = {
    byId: new Map(),
    saved: () => false,
    bindings: () => [
      { variableField: 'STACK_PADDING_TOP' },
      { variableField: 'STACK_SPACING', variableData: 'gap' }
    ],
    computeLayout: () => {
      throw new Error('Rejected distances must not reach the layout solver')
    }
  }
  expect(flowWitness(parent, { ...options, resolve: () => 3 })).toEqual({
    error: 'distance-mismatch',
    field: 'itemSpacing',
    stored: 8,
    resolved: 6
  })
  const resolve = (data) => {
    throw new Error(`Unknown variable: ${data}`)
  }
  expect(flowWitness(parent, { ...options, resolve })).toEqual({
    error: 'distance-unresolved',
    field: 'itemSpacing',
    detail: 'Unknown variable: gap'
  })
})

test('a hidden assigned icon stays editable and its visible sibling has actually shifted to the origin', async () => {
  const f = setup()
  await accepted(f)
  expect(entry(f, 4)).toMatchObject({ size: { x: 20, y: 20 }, transform: at() })
  expect(entry(f, 5).transform).toEqual(at())
  expect(f.icon.visible).toBe(true)
  expect(f.placed.componentPropAssignments[0].value.boolValue).toBe(false)
})
for (const [name, mutate] of [
  [
    'stale sibling offset',
    (f) => {
      entry(f, 5).transform = at(20)
    }
  ],
  [
    'inconsistent active gap',
    (f) => {
      f.master.stackHorizontalPadding = 8
    }
  ],
  [
    'newly shown icon',
    (f) => {
      f.icon.visible = false
      f.placed.componentPropAssignments[0].value.boolValue = true
      entry(f, 5).transform = at(20)
    }
  ],
  [
    'unverified absolute basis',
    (f) => {
      f.label.transform.m01 = 0.5
      entry(f, 5).transform.m01 = 0.5
    }
  ],
  [
    'dynamic spacing with missing variable',
    (f) => {
      f.master.variableConsumptionMap = {
        entries: [
          {
            variableField: 'STACK_SPACING',
            variableData: { dataType: 'ALIAS', value: { alias: { guid: g(777) } } }
          }
        ]
      }
    }
  ],
  [
    'unsupported wrap',
    (f) => {
      f.placed.stackWrap = 'WRAP'
    }
  ]
])
  test(`an assignment is not enough to prove flow: ${name}`, async () => {
    const f = setup()
    mutate(f)
    await refused(f, 'forwarded-visibility-changes-live-auto-layout')
  })
function centered() {
  const f = setup()
  f.message.nodeChanges.splice(f.message.nodeChanges.indexOf(f.icon), 1)
  f.master.stackPrimaryAlignItems = 'CENTER'
  f.placed.componentPropAssignments = []
  f.label.type = 'TEXT'
  f.label.textData = { characters: 'label' }
  f.label.textAutoResize = 'WIDTH_AND_HEIGHT'
  f.label.derivedTextData = { layoutSize: { ...f.label.size } }
  f.label.transform = at(25)
  f.placed.derivedSymbolData = [{ guidPath: { guids: [g(5)] }, transform: at(10) }]
  return f
}
test('unchanged text uses its intrinsic saved box and the placed center, not the master offset', async () => {
  const f = centered()
  await accepted(f)
  expect(entry(f, 5)).toMatchObject({ size: { x: 80, y: 20 }, transform: at(10) })
})

test('a saved extent is not proof of the missing centered transform', async () => {
  const f = centered()
  const child = entry(f, 5)
  child.size = { ...f.label.size }
  delete child.transform
  await refused(f, 'uncached-auto-layout-reflow')
})

test('an equal outer size does not certify inherited positions after padding changes', async () => {
  const f = centered()
  f.placed.size = { ...f.master.size }
  f.placed.derivedSymbolData = []
  f.master.stackPrimaryAlignItems = 'MIN'
  f.label.transform = at()
  f.placed.symbolData.symbolOverrides.push({
    guidPath: { guids: [f.master.guid] },
    stackHorizontalPadding: 8
  })
  await refused(f, 'uncached-auto-layout-reflow')
})

for (const [name, override] of [
  ['weight', { strokeWeight: 5 }],
  ['alignment', { strokeAlign: 'OUTSIDE' }],
  ['visibility', { strokePaints: [] }],
  ['side weight', { borderStrokeWeightsIndependent: true, borderLeftWeight: 5 }]
]) {
  test(`equal size cannot certify a changed included stroke ${name}`, async () => {
    const f = centered()
    Object.assign(f.master, {
      bordersTakeSpace: true,
      strokeWeight: 1,
      strokeAlign: 'INSIDE',
      strokePaints: [{ type: 'SOLID', visible: true, color: { r: 0, g: 0, b: 0, a: 1 } }]
    })
    f.placed.size = { ...f.master.size }
    f.placed.derivedSymbolData = []
    f.placed.symbolData.symbolOverrides.push({ guidPath: { guids: [f.master.guid] }, ...override })
    await refused(f, 'uncached-auto-layout-reflow')
  })
}

for (const [name, attrs] of [
  ['hidden', { visible: false }],
  ['absolute', { stackPositioning: 'ABSOLUTE' }],
  ['active', {}]
]) {
  test(`${name} boolean needs fill evidence only in flow`, () => {
    const properties = layer(3, 'BOOLEAN_OPERATION', 2, 20, {
      ...attrs,
      fillGeometry: [{ commandsBlob: 7 }]
    })
    const child = { sourceId: '31:3', properties, children: [] }
    const result = flowWitness(
      { properties: layer(2, 'FRAME', 1, 100, { stackMode: 'HORIZONTAL' }), children: [child] },
      {
        byId: new Map([[child.sourceId, properties]]),
        saved: () => true,
        bindings: () => [],
        computeLayout
      }
    )
    expect(result).toEqual(
      name === 'active'
        ? { error: 'unverified-boolean-fill', child: child.sourceId }
        : { active: [] }
    )
  })
}

test('a complete effective centered box stays intact', async () => {
  const f = centered()
  const child = entry(f, 5)
  child.size = { ...f.label.size }
  const before = structuredClone(child)
  await accepted(f)
  expect(entry(f, 5)).toEqual(before)
})
for (const [name, mutate] of [
  [
    'old center',
    (f) => {
      entry(f, 5).transform = at(25)
    }
  ],
  [
    'new text',
    (f) => {
      f.placed.symbolData.symbolOverrides.push({
        guidPath: { guids: [g(5)] },
        textData: { characters: 'new text' }
      })
    }
  ],
  [
    'unmeasured text',
    (f) => {
      delete f.label.derivedTextData
    }
  ],
  [
    'growth',
    (f) => {
      f.label.stackChildPrimaryGrow = 1
    }
  ],
  [
    'different measured width',
    (f) => {
      f.label.derivedTextData.layoutSize.x = 70
    }
  ]
])
  test(`missing effective size still blocks ${name}`, async () => {
    const f = centered()
    mutate(f)
    await refused(f, 'uncached-auto-layout-reflow')
  })

test('geometry split across a GUID and its override key is already complete', async () => {
  const f = centered()
  f.label.overrideKey = g(105)
  const report = slots.lowerSlotContent(f.message)
  f.placed.derivedSymbolData.push({ guidPath: { guids: [g(105)] }, size: { ...f.label.size } })
  const before = structuredClone(f.placed.derivedSymbolData)
  const plan = await completeSlotInstanceCaches(f.message, report)
  expect(f.placed.derivedSymbolData.slice(0, 2)).toEqual(before)
  expect(plan.changes.some((change) => change.kind === 'fill-existing-cache-geometry')).toBe(false)
})

for (const [type, x] of [
  ['BOOLEAN_OPERATION', 0],
  ['RECTANGLE', 8]
]) {
  test(`a zero-sized ${type} preserves its flow membership`, async () => {
    const f = setup()
    f.placed.componentPropAssignments = []
    f.master.stackSpacing = 8
    f.icon.type = type
    f.icon.size = { x: 0, y: 0 }
    f.placed.derivedSymbolData = [
      { guidPath: { guids: [g(4)] }, size: { ...f.icon.size } },
      { guidPath: { guids: [g(5)] }, transform: at(x) }
    ]
    await accepted(f)
    expect(entry(f, 5).transform).toEqual(at(x))
  })
}

function resizedGrid() {
  const f = setup()
  f.placed.componentPropAssignments = []
  const grid = {
    stackMode: 'GRID',
    stackHorizontalPadding: 8,
    gridRows: { entries: [{ id: g(30), position: '!' }] },
    gridColumns: {
      entries: [
        { id: g(32), position: 'b' },
        { id: g(31), position: 'a' }
      ]
    }
  }
  Object.assign(f.master, grid)
  Object.assign(f.placed, grid)
  Object.assign(f.icon, {
    gridRowAnchor: g(30),
    gridColumnAnchor: g(31),
    stackChildPrimaryGrow: 1,
    transform: at(8)
  })
  Object.assign(f.label, { gridRowAnchor: g(30), gridColumnAnchor: g(32), transform: at(28) })
  f.placed.derivedSymbolData = [
    { guidPath: { guids: [g(4)] }, size: { x: 12, y: 20 } },
    { guidPath: { guids: [g(5)] }, transform: at(20), size: { x: 80, y: 20 } }
  ]
  return f
}

test('a width-only GRID resize leaves its measured start cell at the padded origin', async () => {
  const f = resizedGrid()
  const plan = await accepted(f)
  expect(entry(f, 4).transform).toEqual(at(8))
  expect(plan.proofs.some((proof) => proof.kind === 'grid-origin' && proof.child === '31:4')).toBe(
    true
  )
})

for (const [name, mutate] of [
  [
    'another column',
    (f) => {
      f.icon.gridColumnAnchor = g(32)
    }
  ],
  [
    'misplaced start',
    (f) => {
      f.icon.transform = at(9)
    }
  ],
  [
    'unmeasured width',
    (f) => {
      delete entry(f, 4).size
    }
  ],
  [
    'center alignment',
    (f) => {
      f.icon.gridChildHorizontalAlign = 'CENTER'
    }
  ],
  [
    'ambiguous order',
    (f) => {
      f.master.gridColumns.entries[0].position = 'a'
    }
  ]
])
  test(`a GRID origin cannot certify ${name}`, async () => {
    const f = resizedGrid()
    mutate(f)
    await refused(f, 'uncached-auto-layout-reflow')
  })

function hiddenNested() {
  const f = setup()
  const master = layer(7, 'SYMBOL', 1, 40, {
    stackMode: 'HORIZONTAL',
    stackPrimaryAlignItems: 'CENTER',
    stackPrimarySizing: 'FIXED'
  })
  const inner = layer(8, 'RECTANGLE', 7, 20, { transform: at(10) })
  f.message.nodeChanges.push(master, inner)
  Object.assign(f.icon, {
    type: 'INSTANCE',
    stackMode: 'HORIZONTAL',
    symbolData: { symbolID: g(7), symbolOverrides: [] },
    derivedSymbolData: [{ guidPath: { guids: [g(8)] }, transform: at() }]
  })
  f.placed.derivedSymbolData.push({ guidPath: { guids: [g(4), g(8)] }, transform: at(10) })
  return f
}
test('do not complete a stale transform under an explicitly hidden instance; reactivation requires revalidation', async () => {
  const f = hiddenNested(),
    nested = structuredClone(f.icon.derivedSymbolData),
    stale = structuredClone(f.placed.derivedSymbolData[1])
  const result = await accepted(f)
  expect(
    result.limitations.some(
      (row) => row.classification === 'hidden-existing-placement' && row.owner === '31:6'
    )
  ).toBe(true)
  expect(f.placed.derivedSymbolData[1]).toEqual(stale)
  expect(f.icon.derivedSymbolData).toEqual(nested)
  f.placed.componentPropAssignments[0].value.boolValue = true
  entry(f, 5).transform = at(20)
  const before = structuredClone(f.message)
  await expect(
    completeSlotInstanceCaches(f.message, { mappings: result.slotMappings })
  ).rejects.toMatchObject({ code: 'UNSUPPORTED_SLOT_DEFAULT_CACHE' })
  expect(f.message).toEqual(before)
})
for (const [name, mutate] of [
  [
    'no inner placement',
    (f) => {
      f.icon.derivedSymbolData = []
    }
  ],
  [
    'stale inner placement',
    (f) => {
      f.icon.derivedSymbolData[0].transform = at(3)
    }
  ],
  [
    'arbitrary outer placement',
    (f) => {
      f.placed.derivedSymbolData[1].transform = at(6)
    }
  ],
  [
    'visible parent',
    (f) => {
      f.placed.componentPropAssignments[0].value.boolValue = true
      entry(f, 5).transform = at(20)
    }
  ]
])
  test(`do not certify an unmatched hidden placement with ${name}`, async () => {
    const f = hiddenNested()
    mutate(f)
    await refused(f, 'uncached-auto-layout-reflow')
  })

function selected() {
  const f = setup()
  f.message.nodeChanges = f.message.nodeChanges.filter((n) => ![f.icon, f.label].includes(n))
  const outer = {
    stackMode: 'VERTICAL',
    stackHorizontalPadding: 10,
    stackPaddingRight: 10,
    stackVerticalPadding: 10,
    stackPaddingBottom: 10
  }
  Object.assign(f.master, outer, { size: { x: 120, y: 60 } })
  delete f.master.stackPrimarySizing
  delete f.master.stackCounterSizing
  const inner = { stackMode: 'VERTICAL', stackChildAlignSelf: 'STRETCH', transform: at(10, 10) }
  Object.assign(f.slot, inner, { size: { x: 100, y: 40 } })
  delete f.slot.stackPositioning
  const content = layer(7, 'FRAME', 1, 200, {
    ...inner,
    isSlotContent: true,
    size: { x: 200, y: 80 }
  })
  const child = layer(8, 'FRAME', 7, 200, {
    size: { x: 200, y: 80 },
    stackChildAlignSelf: 'STRETCH'
  })
  f.message.nodeChanges.push(content, child)
  Object.assign(f.placed, outer, {
    size: { x: 220, y: 100 },
    componentPropAssignments: [
      {
        defID: g(20),
        value: {},
        varValue: { dataType: 'SLOT_CONTENT_ID', value: { slotContentIdValue: { guid: g(7) } } }
      }
    ],
    derivedSymbolData: []
  })
  return { ...f, content, child }
}
test('a chosen content box fills the placed card instead of inheriting the default slot size', async () => {
  const f = selected()
  const report = await accepted(f)
  expect(entry(f, 3)).toMatchObject({ size: { x: 200, y: 80 }, transform: at(10, 10) })
  expect(f.placed.derivedSymbolData.find((e) => e.guidPath.guids.length === 2)).toMatchObject({
    size: { x: 200, y: 80 },
    transform: at()
  })
  expect(f.slot.size).toEqual({ x: 100, y: 40 })
  expect(report.proofs.some((row) => row.kind === 'selected-content-box')).toBe(true)
})
for (const [name, mutate] of [
  [
    'child extent',
    (f) => {
      f.child.size.y = 79
    }
  ],
  [
    'content position',
    (f) => {
      f.content.transform = at(10, 15)
    }
  ],
  [
    'available space',
    (f) => {
      f.placed.size.x = 219
    }
  ],
  [
    'child position',
    (f) => {
      f.child.transform = at(0, 5)
    }
  ],
  [
    'explicit size override',
    (f) => {
      f.placed.symbolData.symbolOverrides.push({
        guidPath: { guids: [g(3)] },
        size: { x: 100, y: 40 }
      })
    }
  ],
  [
    'conflicting cached size',
    (f) => {
      f.placed.derivedSymbolData = [{ guidPath: { guids: [g(3)] }, size: { x: 190, y: 78 } }]
    }
  ]
])
  test(`cannot substitute a content box with conflicting ${name}`, async () => {
    const f = selected()
    mutate(f)
    await refused(f, 'uncached-auto-layout-reflow')
  })
