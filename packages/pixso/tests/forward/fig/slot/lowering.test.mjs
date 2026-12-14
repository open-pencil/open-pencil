import { expect, test } from 'bun:test'

import * as slots from '#pixso/forward/fig/slot/lower.mjs'

const { lowerSlotContent } = slots

const guid = (sessionID, localID = 1) => ({ sessionID, localID })
const id = (value) => `${value.sessionID}:${value.localID}`
const none = guid(0xffffffff, 0xffffffff)
const slotValue = (value) => ({
  dataType: 'SLOT_CONTENT_ID',
  resolvedDataType: 'SLOT_CONTENT_ID',
  value: { slotContentIdValue: { guid: value } }
})
const parent = (value, position = '!') => ({ guid: value, position })
const node = (value, type, parentGuid, extra = {}) => ({
  guid: value,
  type,
  name: type,
  parentIndex: parent(parentGuid),
  ...extra
})
const rich = {
  characters: 'Default 🙂\ntext',
  characterStyleIDs: [0, 1],
  lines: [{ lineType: 'PLAIN' }],
  styleOverrideTable: [{ fontSize: 17 }]
}
function fixture({ empty = false, assigned = true } = {}) {
  const canvas = node(guid(0), 'CANVAS', guid(0, 0))
  const set = node(guid(1), 'FRAME', canvas.guid, {
    isStateGroup: true,
    componentPropDefs: [
      {
        id: guid(20),
        name: 'Content',
        type: 'SLOT',
        initialValue: {},
        varValue: slotValue(none),
        slotPropConfig: { minChildren: 0, maxChildren: 5 },
        aliasName: 'Alias metadata'
      }
    ]
  })
  const master = node(guid(2), 'SYMBOL', set.guid, {
    componentPropDefs: [{ id: guid(20, 2), parentPropDefId: guid(20) }]
  })
  const slot = node(guid(3), 'FRAME', master.guid, {
    overrideKey: guid(30),
    visible: false,
    transform: { m00: 1, m01: 0, m02: 8, m10: 0, m11: 1, m12: 72 },
    stackMode: 'VERTICAL',
    stackPaddingLeft: 20,
    componentPropRefs: [
      { defID: guid(20, 2), componentPropNodeField: 'SLOT_CONTENT_ID' },
      { defID: guid(20, 3), componentPropNodeField: 'VISIBLE' }
    ],
    fillPaints: [{ type: 'SOLID', color: { r: 1, g: 2, b: 3, a: 255 } }],
    parameterConsumptionMap: { preserved: true }
  })
  const text = node(guid(4), 'TEXT', slot.guid, {
    overrideKey: guid(40),
    textData: structuredClone(rich)
  })
  const content = node(guid(5), 'FRAME', canvas.guid, {
    isSlotContent: true,
    overrideKey: none,
    transform: { m00: 1, m01: 0, m02: 100, m10: 0, m11: 1, m12: 200 },
    stackMode: 'VERTICAL',
    parameterConsumptionMap: { preserved: 'custom' }
  })
  const customText = node(guid(6), 'TEXT', content.guid, {
    textData: { characters: 'Custom', lines: [] }
  })
  const instance = node(guid(7), 'INSTANCE', canvas.guid, {
    symbolData: {
      symbolID: master.guid,
      symbolOverrides: [
        { guidPath: { guids: [text.overrideKey] }, opacity: 0.5 },
        { guidPath: { guids: [slot.overrideKey] }, visible: true }
      ]
    },
    derivedSymbolData: [{ guidPath: { guids: [text.overrideKey] }, size: { x: 70, y: 30 } }],
    componentPropAssignments: assigned
      ? [
          {
            defID: guid(20, 2),
            value: { boolValue: false },
            varValue: { ...slotValue(content.guid), variableMetadata: { mode: 'kept' } }
          }
        ]
      : []
  })
  const message = {
    nodeChanges: [
      canvas,
      set,
      master,
      slot,
      ...(empty ? [] : [text]),
      content,
      customText,
      instance
    ],
    blobs: [new Uint8Array([0, 7, 255])]
  }
  return { message, canvas, set, master, slot, text, content, customText, instance }
}
const defaultComponent = (message, report, source) =>
  message.nodeChanges.find(
    (n) =>
      id(n.guid) ===
      id(
        report.mappings.find(
          (m) => m.kind === 'default' && id(m.sourceSlotGuid) === id(source.guid)
        ).generatedComponentGuid
      )
  )

// Traverse the generated component/property edges. This checks reachability,
// not typography, layout, rendering, or the native application's evaluator.
function effectiveTexts(message, instance) {
  const nodes = new Map(message.nodeChanges.map((n) => [id(n.guid), n])),
    texts = []
  function visit(n, values = new Map(), seen = new Set()) {
    if (seen.has(id(n.guid))) throw new Error('Cyclic generated component graph')
    const nextSeen = new Set(seen)
    nextSeen.add(id(n.guid))
    if (n.type === 'TEXT') texts.push(n)
    if (n.type === 'INSTANCE') {
      const binding = n.componentPropRefs?.find(
        (r) => r.componentPropNodeField === 'OVERRIDDEN_SYMBOL_ID'
      )
      const selected = binding && values.get(id(binding.defID))
      const target = selected && id(selected) !== '0:0' ? selected : n.symbolData.symbolID
      const master = nodes.get(id(target))
      if (!master) throw new Error('Missing generated component')
      const context = new Map(
        (master.componentPropDefs || []).map((d) => [id(d.id), d.initialValue?.guidValue])
      )
      for (const a of n.componentPropAssignments || []) context.set(id(a.defID), a.value?.guidValue)
      visit(master, context, nextSeen)
    } else
      for (const child of message.nodeChanges.filter(
        (c) => c.parentIndex && id(c.parentIndex.guid) === id(n.guid)
      ))
        visit(child, values, nextSeen)
  }
  visit(instance)
  return texts.map((n) => id(n.guid))
}

// These tests inspect the compatibility transformation, not application rendering.
test('lowers custom content to editable instances without changing any rich text, style or other property', () => {
  const f = fixture(),
    originalText = structuredClone(f.text.textData),
    originalCustom = structuredClone(f.customText),
    originalStyle = structuredClone(f.slot.fillPaints),
    originalContentTransform = structuredClone(f.content.transform)
  const report = lowerSlotContent(f.message),
    generated = defaultComponent(f.message, report, f.slot)
  expect(f.content.type).toBe('SYMBOL')
  expect(generated.type).toBe('SYMBOL')
  expect(f.content.isSlotContent).toBeUndefined()
  expect(f.content.transform).toEqual(originalContentTransform)
  expect(f.slot.type).toBe('INSTANCE')
  expect(f.slot.symbolData.symbolID).toEqual(generated.guid)
  expect(f.slot.transform.m12).toBe(72)
  expect(f.slot.fillPaints).toEqual(originalStyle)
  expect(f.slot.componentPropRefs.map((r) => r.componentPropNodeField)).toEqual([
    'OVERRIDDEN_SYMBOL_ID',
    'VISIBLE'
  ])
  expect(generated.componentPropRefs).toBeUndefined()
  const holdingCanvas = f.message.nodeChanges.find(
    (n) => id(n.guid) === id(generated.parentIndex.guid)
  )
  expect(holdingCanvas.type).toBe('CANVAS')
  expect(holdingCanvas.internalOnly).toBe(true)
  expect(f.message.nodeChanges.filter((n) => n.type === 'CANVAS' && !n.internalOnly)).toHaveLength(
    1
  )
  expect(generated.transform).toEqual({ m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 })
  expect(generated.stackPaddingLeft).toBe(20)
  expect(generated.parameterConsumptionMap).toEqual({ preserved: true })
  expect(f.text.parentIndex.guid).toEqual(generated.guid)
  expect(f.text.textData).toEqual(originalText)
  expect(f.customText).toEqual(originalCustom)
  expect(f.instance.componentPropAssignments[0].value).toEqual({
    boolValue: false,
    guidValue: f.content.guid
  })
  expect(f.instance.componentPropAssignments[0].varValue).toEqual({
    dataType: 'SYMBOL_ID',
    resolvedDataType: 'SYMBOL_ID',
    value: { symbolIdValue: { guid: f.content.guid } },
    variableMetadata: { mode: 'kept' }
  })
  expect(f.set.componentPropDefs[0].aliasName).toBe('Alias metadata')
  expect(f.set.componentPropDefs[0].slotPropConfig).toEqual({ minChildren: 0, maxChildren: 5 })
  expect(f.message.blobs[0]).toEqual(new Uint8Array([0, 7, 255]))
  expect(report.changedValues).toBe(report.changes.length)
  expect(
    report.mappings.some((m) => m.kind === 'content' && id(m.sourceGuid) === id(f.content.guid))
  ).toBe(true)
})

test('rebases an exact derived path into contextually assigned slot content', () => {
  const f = fixture()
  const cache = { guidPath: { guids: [f.customText.guid] }, size: { x: 123, y: 45 } }
  f.instance.derivedSymbolData.push(cache)
  lowerSlotContent(f.message)
  expect(cache.guidPath.guids).toEqual([f.slot.guid, f.customText.guid])
  expect(cache.size).toEqual({ x: 123, y: 45 })
})

test('a shared override key resolves in the selected Slot content before the inline default', () => {
  const f = fixture()
  f.customText.overrideKey = f.text.overrideKey
  lowerSlotContent(f.message)
  const path = [f.slot.guid, f.customText.guid]
  expect(f.instance.symbolData.symbolOverrides[0].guidPath.guids).toEqual(path)
  expect(f.instance.derivedSymbolData[0].guidPath.guids).toEqual(path)
})

test('does not rebase exact content paths when that content is not selected', () => {
  const f = fixture({ assigned: false })
  // Make the content a real promoted master elsewhere, without assigning it to this instance.
  const other = node(guid(51), 'INSTANCE', f.canvas.guid, {
    symbolData: { symbolID: f.master.guid, symbolOverrides: [] },
    componentPropAssignments: [
      { defID: guid(20, 2), value: {}, varValue: slotValue(f.content.guid) }
    ]
  })
  f.message.nodeChanges.push(other)
  f.instance.derivedSymbolData.push({
    guidPath: { guids: [f.customText.guid] },
    size: { x: 123, y: 45 }
  })
  const before = structuredClone(f.message)
  expect(() => lowerSlotContent(f.message)).toThrow('unresolved-slot-descendant-path')
  expect(f.message).toEqual(before)
})

test('keeps filled and empty inline defaults when no custom assignment exists', () => {
  for (const empty of [false, true]) {
    const f = fixture({ empty, assigned: false }),
      result = lowerSlotContent(f.message),
      generated = defaultComponent(f.message, result, f.slot)
    expect(f.instance.componentPropAssignments).toEqual([])
    expect(f.master.componentPropDefs[0].initialValue.guidValue).toEqual(generated.guid)
    expect(f.master.componentPropDefs[0].varValue.value.symbolIdValue.guid).toEqual(generated.guid)
    expect(result.mappings.find((m) => m.kind === 'default').children).toEqual(
      empty ? [] : [f.text.guid]
    )
    expect(
      f.message.nodeChanges.filter(
        (n) => id(n.parentIndex?.guid || guid(0, 0)) === id(generated.guid)
      )
    ).toHaveLength(empty ? 0 : 1)
    expect(f.set.componentPropDefs[0].initialValue).toEqual({ guidValue: guid(0, 0) })
    expect(f.set.componentPropDefs[0].varValue.value.symbolIdValue.guid).toEqual(guid(0, 0))
  }
})

test('materializes a parent no-swap default without inventing a variant selection', () => {
  const f = fixture()
  delete f.set.componentPropDefs[0].initialValue
  lowerSlotContent(f.message)
  expect(f.set.componentPropDefs[0].initialValue).toEqual({ guidValue: guid(0, 0) })
  expect(f.set.componentPropDefs[0].varValue.value.symbolIdValue.guid).toEqual(guid(0, 0))
})

test('shared property IDs retain each slot own base default rather than choosing first children', () => {
  const f = fixture({ assigned: false })
  const master2 = node(guid(8), 'SYMBOL', f.set.guid, {
    componentPropDefs: [{ id: guid(20, 2), parentPropDefId: guid(20) }]
  })
  const emptySlot = node(guid(9), 'FRAME', master2.guid, {
    overrideKey: guid(90),
    componentPropRefs: [{ defID: guid(20, 2), componentPropNodeField: 'SLOT_CONTENT_ID' }]
  })
  f.message.nodeChanges.push(master2, emptySlot)
  const result = lowerSlotContent(f.message),
    a = defaultComponent(f.message, result, f.slot),
    b = defaultComponent(f.message, result, emptySlot)
  expect(a.guid).not.toEqual(b.guid)
  expect(f.slot.symbolData.symbolID).toEqual(a.guid)
  expect(emptySlot.symbolData.symbolID).toEqual(b.guid)
  expect(f.master.componentPropDefs[0].initialValue.guidValue).toEqual(a.guid)
  expect(master2.componentPropDefs[0].initialValue.guidValue).toEqual(b.guid)
  expect(f.text.parentIndex.guid).toEqual(a.guid)
  expect(
    result.mappings.find((m) => m.kind === 'default' && id(m.sourceSlotGuid) === id(emptySlot.guid))
      .children
  ).toEqual([])
})

test('a sentinel assignment selects the local inline default without promoting nonexistent content', () => {
  const f = fixture()
  f.instance.componentPropAssignments[0].varValue = slotValue(none)
  const result = lowerSlotContent(f.message),
    generated = defaultComponent(f.message, result, f.slot)
  expect(f.instance.componentPropAssignments[0].value.guidValue).toEqual(generated.guid)
  expect(f.content.type).toBe('FRAME')
  expect(result.mappings.filter((m) => m.kind === 'content')).toEqual([])
})

test('rebases default descendants and canonicalizes slot targets and explicit boundaries to template GUIDs', () => {
  const f = fixture()
  f.instance.symbolData.symbolOverrides.push({
    guidPath: { guids: [f.slot.overrideKey, f.text.overrideKey] },
    opacity: 0.7
  })
  lowerSlotContent(f.message)
  const paths = f.instance.symbolData.symbolOverrides.map((x) => x.guidPath.guids)
  expect(paths).toEqual([[f.slot.guid, f.text.guid], [f.slot.guid], [f.slot.guid, f.text.guid]])
  expect(f.instance.symbolData.symbolOverrides.map((x) => x.opacity)).toEqual([0.5, undefined, 0.7])
  expect(f.instance.derivedSymbolData[0].guidPath.guids).toEqual([f.slot.guid, f.text.guid])
  expect(f.instance.derivedSymbolData[0].size).toEqual({ x: 70, y: 30 })
})

test('resolves aliases inside the selected component context, including explicit instance swaps', () => {
  const f = fixture()
  const outer = node(guid(10), 'SYMBOL', f.canvas.guid)
  const nested = node(guid(11), 'INSTANCE', outer.guid, {
    overrideKey: guid(110),
    symbolData: { symbolID: guid(12), symbolOverrides: [] }
  })
  const unusedMaster = node(guid(12), 'SYMBOL', f.canvas.guid)
  const outerInstance = node(guid(13), 'INSTANCE', f.canvas.guid, {
    symbolData: {
      symbolID: outer.guid,
      symbolOverrides: [
        { guidPath: { guids: [nested.overrideKey] }, overriddenSymbolID: f.master.guid },
        { guidPath: { guids: [nested.overrideKey, f.text.overrideKey] }, opacity: 0.2 }
      ]
    }
  })
  f.message.nodeChanges.push(outer, nested, unusedMaster, outerInstance)
  lowerSlotContent(f.message)
  expect(outerInstance.symbolData.symbolOverrides[0].guidPath.guids).toEqual([nested.guid])
  expect(outerInstance.symbolData.symbolOverrides[1].guidPath.guids).toEqual([
    nested.guid,
    f.slot.guid,
    f.text.guid
  ])
})

test('leaves aliases in an unrelated component context untouched', () => {
  const f = fixture()
  const master = node(guid(60), 'SYMBOL', f.canvas.guid)
  const text = node(guid(61), 'TEXT', master.guid, { overrideKey: guid(62) })
  const owner = node(guid(63), 'INSTANCE', f.canvas.guid, {
    symbolData: {
      symbolID: master.guid,
      symbolOverrides: [{ guidPath: { guids: [text.overrideKey] }, visible: false }]
    },
    derivedSymbolData: [{ guidPath: { guids: [text.overrideKey] }, size: { x: 10, y: 20 } }]
  })
  f.message.nodeChanges.push(master, text, owner)
  const before = structuredClone(owner)
  lowerSlotContent(f.message)
  expect(owner).toEqual(before)
})

test('lowers nested slot content through nested component instances while keeping both assignments', () => {
  const f = fixture()
  const nestedMaster = node(guid(10), 'SYMBOL', f.canvas.guid, {
    componentPropDefs: [{ id: guid(21), type: 'SLOT', varValue: slotValue(none) }]
  })
  const nestedSlot = node(guid(11), 'FRAME', nestedMaster.guid, {
    componentPropRefs: [{ defID: guid(21), componentPropNodeField: 'SLOT_CONTENT_ID' }],
    overrideKey: guid(110)
  })
  const nestedContent = node(guid(12), 'FRAME', f.canvas.guid, { isSlotContent: true })
  const nestedText = node(guid(13), 'TEXT', nestedContent.guid, {
    textData: { characters: 'Nested', lines: [] }
  })
  const nestedInstance = node(guid(14), 'INSTANCE', f.content.guid, {
    symbolData: { symbolID: nestedMaster.guid, symbolOverrides: [] },
    componentPropAssignments: [{ defID: guid(21), varValue: slotValue(nestedContent.guid) }]
  })
  f.message.nodeChanges.push(nestedMaster, nestedSlot, nestedContent, nestedText, nestedInstance)
  const result = lowerSlotContent(f.message)
  expect(result.mappings.filter((m) => m.kind === 'default')).toHaveLength(2)
  expect(result.mappings.filter((m) => m.kind === 'content')).toHaveLength(2)
  expect(nestedSlot.type).toBe('INSTANCE')
  expect(nestedContent.type).toBe('SYMBOL')
  expect(nestedInstance.parentIndex.guid).toEqual(f.content.guid)
  expect(nestedInstance.componentPropAssignments[0].value.guidValue).toEqual(nestedContent.guid)
  expect(nestedText.textData.characters).toBe('Nested')
  expect(effectiveTexts(f.message, f.instance)).toContain(id(nestedText.guid))
  expect(effectiveTexts(f.message, f.instance)).toContain(id(f.customText.guid))
  expect(effectiveTexts(f.message, f.instance)).not.toContain(id(f.text.guid))
})

test('supports an explicitly empty custom content frame and literal local default', () => {
  const f = fixture()
  f.message.nodeChanges = f.message.nodeChanges.filter((n) => n !== f.customText)
  f.master.componentPropDefs[0].varValue = slotValue(f.content.guid)
  const result = lowerSlotContent(f.message)
  expect(f.content.type).toBe('SYMBOL')
  expect(f.master.componentPropDefs[0].initialValue.guidValue).toEqual(f.content.guid)
  expect(result.mappings.filter((m) => m.kind === 'content')).toHaveLength(1)
})

test('allocates deterministically without colliding with node IDs, property IDs, aliases or metadata GUIDs', () => {
  const a = fixture(),
    b = fixture()
  for (const f of [a, b]) {
    f.message.metadata = {
      alias: guid(1, 2),
      definition: guid(1, 3),
      nested: [{ guid: guid(1, 4) }]
    }
    f.text.overrideKey = guid(1, 5)
    f.text.componentPropRefs = [
      { defID: guid(1, 6), componentPropNodeField: 'TEXT_DATA', isDeleted: true }
    ]
    f.instance.symbolData.symbolOverrides = []
    f.instance.derivedSymbolData = []
  }
  const ar = lowerSlotContent(a.message),
    br = lowerSlotContent(b.message)
  expect(ar.mappings).toEqual(br.mappings)
  expect(ar.mappings.find((m) => m.kind === 'default').generatedComponentGuid).toEqual(guid(1, 7))
})

test('is idempotent and leaves ordinary documents untouched', () => {
  const f = fixture()
  lowerSlotContent(f.message)
  const before = structuredClone(f.message),
    again = lowerSlotContent(f.message)
  expect(again.changedValues).toBe(0)
  expect(again.mappings).toEqual([])
  expect(f.message).toEqual(before)
  const ordinary = { nodeChanges: [node(guid(1), 'FRAME', guid(0))], blobs: [new Uint8Array([9])] }
  const original = structuredClone(ordinary)
  expect(lowerSlotContent(ordinary).changedValues).toBe(0)
  expect(ordinary).toEqual(original)
})

function rejectsWithoutMutation(change, reason) {
  const f = fixture()
  change(f)
  const before = structuredClone(f.message)
  let error
  try {
    lowerSlotContent(f.message)
  } catch (caught) {
    error = caught
  }
  expect(error?.code).toBe('UNSUPPORTED_SLOT_CONTENT')
  expect(error.errors.some((item) => item.reason === reason)).toBe(true)
  expect(f.message).toEqual(before)
}

test('ignores deleted slot references even when their definition is missing', () => {
  const f = fixture({ assigned: false })
  f.slot.componentPropRefs[0].isDeleted = true
  f.master.componentPropDefs = []
  f.set.componentPropDefs[0].isDeleted = true
  const before = structuredClone(f.message)

  const result = lowerSlotContent(f.message)
  expect(result.changedValues).toBe(0)
  expect(result.mappings).toEqual([])
  expect(f.message).toEqual(before)
})

test('lowers only the live binding and leaves deleted definitions and references intact', () => {
  const f = fixture({ assigned: false })
  const retiredRef = { ...f.slot.componentPropRefs[0], isDeleted: true }
  const retiredDef = {
    id: guid(90),
    parentPropDefId: f.master.componentPropDefs[0].id,
    type: 'TEXT',
    isDeleted: true
  }
  f.slot.componentPropRefs.unshift(retiredRef)
  f.slot.componentPropDefs = [{ ...retiredDef, id: guid(91) }]
  f.master.componentPropDefs.unshift(retiredDef)
  f.text.componentPropRefs = [
    { defID: guid(20, 8), componentPropNodeField: 'TEXT_DATA', isDeleted: true }
  ]
  const originalRef = structuredClone(retiredRef)
  const originalDef = structuredClone(retiredDef)
  const originalDescendantRefs = structuredClone(f.text.componentPropRefs)

  const result = lowerSlotContent(f.message)
  const generated = defaultComponent(f.message, result, f.slot)
  expect(f.slot.componentPropRefs[0]).toEqual(originalRef)
  expect(f.slot.componentPropRefs[1].componentPropNodeField).toBe('OVERRIDDEN_SYMBOL_ID')
  expect(f.master.componentPropDefs[0]).toEqual(originalDef)
  expect(f.slot.componentPropDefs).toEqual([{ ...originalDef, id: guid(91) }])
  expect(generated.componentPropDefs).toBeUndefined()
  expect(f.text.componentPropRefs).toEqual(originalDescendantRefs)
  expect(f.text.parentIndex.guid).toEqual(generated.guid)
})

test('does not use a deleted definition to satisfy a live slot reference', () => {
  rejectsWithoutMutation((f) => {
    f.master.componentPropDefs[0].isDeleted = true
  }, 'missing-slot-property-definition')
})

test('preflights dynamic, external, missing and conflicting values before any mutation', () => {
  rejectsWithoutMutation((f) => {
    f.instance.componentPropAssignments[0].varValue.dataType = 'ALIAS'
  }, 'dynamic-or-conflicting-slot-value')
  rejectsWithoutMutation((f) => {
    f.instance.componentPropAssignments[0].varValue.value.slotContentIdValue.assetRef = {
      key: 'external'
    }
  }, 'external-or-invalid-slot-literal')
  rejectsWithoutMutation((f) => {
    f.instance.componentPropAssignments[0].varValue.value.slotContentIdValue.guid = guid(99)
  }, 'slot-content-is-not-a-local-content-frame')
  rejectsWithoutMutation((f) => {
    f.instance.componentPropAssignments[0].value.guidValue = guid(88)
  }, 'conflicting-slot-assignment-values')
  rejectsWithoutMutation((f) => {
    f.instance.componentPropAssignments[0].value = null
  }, 'invalid-slot-assignment-container')
})

test('rejects hoisting outer property references, ambiguous aliases and unsupported slot roles', () => {
  rejectsWithoutMutation((f) => {
    f.text.componentPropRefs = [{ defID: guid(20, 8), componentPropNodeField: 'TEXT_DATA' }]
  }, 'default-descendant-property-reference-needs-forwarding')
  rejectsWithoutMutation((f) => {
    f.message.nodeChanges.push(
      node(guid(99), 'TEXT', f.master.guid, { overrideKey: f.text.overrideKey })
    )
  }, 'ambiguous-override-path')
  rejectsWithoutMutation((f) => {
    f.customText.overrideKey = f.text.overrideKey
    f.message.nodeChanges.push(
      node(guid(52), 'TEXT', f.content.guid, { overrideKey: f.text.overrideKey })
    )
  }, 'ambiguous-override-path')
  rejectsWithoutMutation((f) => {
    f.slot.type = 'INSTANCE'
  }, 'slot-binding-is-not-a-local-frame')
  rejectsWithoutMutation((f) => {
    f.slot.componentPropRefs.push(structuredClone(f.slot.componentPropRefs[0]))
  }, 'multiple-slot-bindings-on-frame')
})

test('reuses an internal canvas without adding public pages or public default masters', () => {
  const f = fixture(),
    internal = node(guid(50), 'CANVAS', guid(0, 0), { internalOnly: true })
  f.message.nodeChanges.push(internal)
  const result = lowerSlotContent(f.message),
    generated = defaultComponent(f.message, result, f.slot)
  expect(generated.parentIndex.guid).toEqual(internal.guid)
  expect(f.message.nodeChanges.filter((n) => n.type === 'CANVAS')).toHaveLength(2)
  expect(result.changes.some((c) => c.kind === 'create-internal-canvas')).toBe(false)
})

test('rejects an unproven source zero SLOT literal before mutation', () => {
  rejectsWithoutMutation((f) => {
    f.instance.componentPropAssignments[0].varValue = slotValue(guid(0, 0))
  }, 'unsupported-zero-slot-literal')
})

test('accepts legacy-only literal values for an explicitly typed slot property', () => {
  const f = fixture()
  delete f.instance.componentPropAssignments[0].varValue
  f.instance.componentPropAssignments[0].value.guidValue = f.content.guid
  lowerSlotContent(f.message)
  expect(f.content.type).toBe('SYMBOL')
  expect(f.instance.componentPropAssignments[0].varValue.value.symbolIdValue.guid).toEqual(
    f.content.guid
  )
})

test('custom and default selections lead to the intended rich-text leaves in the generated graph', () => {
  for (const assigned of [false, true]) {
    const f = fixture({ assigned })
    const result = lowerSlotContent(f.message)
    expect(effectiveTexts(f.message, f.instance)).toContain(
      id(assigned ? f.customText.guid : f.text.guid)
    )
    expect(effectiveTexts(f.message, f.instance)).not.toContain(
      id(assigned ? f.text.guid : f.customText.guid)
    )
    expect(
      result.changes.find(
        (c) =>
          c.kind === 'lower-slot-definition' && id(c.defID) === id(f.set.componentPropDefs[0].id)
      ).sourceSlotPropConfig
    ).toEqual({ minChildren: 0, maxChildren: 5 })
  }
})
