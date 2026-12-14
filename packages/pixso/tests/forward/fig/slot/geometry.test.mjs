import { expect, test } from 'bun:test'

import * as slots from '#pixso/forward/fig/slot/lower.mjs'

import { cache, complete, fixture, g, id, node, sourceWithoutCaches } from './fixture.mjs'
import { completeSlotInstanceCaches } from './layout.fixture.mjs'

const { lowerSlotContent } = slots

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

function publishedVariableFixture(oldWidth = 5) {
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
        value: { floatValue: oldWidth }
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

for (const assetRef of [{ key: 'other', version: 'v1' }, { key: 'other' }]) {
  test(`unrelated library modes (${assetRef.version ?? 'unversioned'}) do not block a local width`, async () => {
    const f = numericVariableFixture()
    f.master.variableModeBySetMap.entries.unshift({
      variableSetID: { assetRef },
      variableModeID: g(999)
    })
    await complete(f)
    expect(cache(f.owner, [f.slot.guid, f.leaf.guid])?.size.x).toBe(30)
  })
}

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
    'unversioned mode for the selected collection',
    (f) => {
      delete f.master.variableModeBySetMap.entries[0].variableSetID.assetRef.version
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
    // A fallback to the wrong revision must fail even when its width agrees.
    const f = publishedVariableFixture(30)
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
