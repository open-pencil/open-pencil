import { expect, test } from 'bun:test'

import {
  createSwapContext,
  selectContextualSlotContent,
  selectContextualSwap
} from '#pixso/forward/fig/slot/context.mjs'
import * as slots from '#pixso/forward/fig/slot/lower.mjs'
import { createSlotPathResolver } from '#pixso/forward/fig/slot/lowering/paths.mjs'

const { lowerSlotContent } = slots
const g = (id, sessionID = 1) => ({ sessionID, localID: id })
const prop = (id) => g(id, 9)
const none = g(0xffffffff, 0xffffffff)
const variable = (dataType, value) => ({ dataType, resolvedDataType: dataType, value })
const swap = (target) => variable('SYMBOL_ID', { symbolIdValue: { guid: target } })
const slot = (id) => ({
  id,
  type: 'SLOT',
  initialValue: {},
  varValue: variable('SLOT_CONTENT_ID', { slotContentIdValue: { guid: none } })
})
const assignment = (target) => ({
  defID: prop(2),
  value: { guidValue: target },
  varValue: swap(target)
})
const node = (id, type, parent, extra = {}) => ({
  guid: g(id),
  type,
  name: type,
  parentIndex: { guid: parent, position: String(id) },
  ...extra
})

test('shared selected content bounds misses and still counts distinct matching paths', () => {
  const root = node(1, 'SYMBOL', g(0), { componentPropDefs: [] })
  const byGuid = new Map(),
    children = new Map(),
    bindings = new Set(),
    promoted = new Set()
  const owner = { componentPropAssignments: [] }
  let parent = '1:1'
  for (let i = 0; i < 10; i++) {
    const content = node(100 + i, 'FRAME', g(0))
    const id = `1:${100 + i}`
    root.componentPropDefs.push(slot(prop(i)))
    owner.componentPropAssignments.push({ defID: prop(i), value: { guidValue: content.guid } })
    byGuid.set(id, content)
    promoted.add(id)
    children.set(
      parent,
      [0, 1].map((side) => {
        const local = 10 + i * 2 + side
        bindings.add(`1:${local}`)
        return node(local, 'FRAME', g(0), {
          componentPropRefs: [{ defID: prop(i), componentPropNodeField: 'SLOT_CONTENT_ID' }]
        })
      })
    )
    parent = id
  }
  children.set(parent, [node(200, 'TEXT', g(109))])
  let visits = 0
  const resolve = createSlotPathResolver({
    byGuid,
    bindings,
    promoted,
    children: {
      get(id) {
        visits++
        return children.get(id)
      }
    },
    issue: (reason) => {
      throw new Error(reason)
    }
  })
  const context = createSwapContext(root, owner, byGuid)
  expect(resolve(root, '1:999', context)).toEqual([])
  expect(visits).toBeLessThan(80)
  visits = 0
  const matches = resolve(root, '1:200', context)
  expect(matches.length).toBeGreaterThan(1)
  expect(matches[0].assignedSlots).not.toEqual(matches[1].assignedSlots)
  expect(visits).toBeLessThan(80)
})

function fixture() {
  const doc = { guid: g(0, 0), type: 'DOCUMENT' }
  const canvas = { guid: g(1, 0), type: 'CANVAS', parentIndex: { guid: doc.guid, position: 'a' } }
  const outer = node(1, 'SYMBOL', canvas.guid, { componentPropDefs: [slot(prop(1))] })
  const outerSlot = node(2, 'FRAME', outer.guid, {
    componentPropRefs: [{ defID: prop(1), componentPropNodeField: 'SLOT_CONTENT_ID' }]
  })
  const base = node(5, 'SYMBOL', canvas.guid)
  const selected = node(7, 'SYMBOL', canvas.guid, { componentPropDefs: [slot(prop(3))] })
  const middle = node(4, 'SYMBOL', canvas.guid, {
    componentPropDefs: [
      {
        id: prop(2),
        type: 'INSTANCE_SWAP',
        initialValue: { guidValue: base.guid },
        varValue: swap(base.guid)
      }
    ]
  })
  const nested = node(3, 'INSTANCE', outerSlot.guid, {
    symbolData: { symbolID: middle.guid, symbolOverrides: [] },
    componentPropAssignments: [assignment(selected.guid)]
  })
  const inner = node(6, 'INSTANCE', middle.guid, {
    symbolData: { symbolID: base.guid, symbolOverrides: [] },
    componentPropRefs: [{ defID: prop(2), componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID' }]
  })
  const selectedSlot = node(8, 'FRAME', selected.guid, {
    componentPropRefs: [{ defID: prop(3), componentPropNodeField: 'SLOT_CONTENT_ID' }]
  })
  const text = node(9, 'TEXT', selectedSlot.guid, {
    overrideKey: g(9, 8),
    textData: { characters: 'Selected leaf' }
  })
  const path = { guidPath: { guids: [nested.guid, inner.guid, text.overrideKey] }, opacity: 0.25 }
  const owner = node(10, 'INSTANCE', canvas.guid, {
    symbolData: { symbolID: outer.guid, symbolOverrides: [path] }
  })
  return {
    message: {
      nodeChanges: [
        doc,
        canvas,
        outer,
        outerSlot,
        nested,
        middle,
        base,
        inner,
        selected,
        selectedSlot,
        text,
        owner
      ]
    },
    outer,
    outerSlot,
    nested,
    middle,
    base,
    inner,
    selected,
    selectedSlot,
    text,
    owner,
    path
  }
}
const expectedPath = (f) => [
  f.outerSlot.guid,
  f.nested.guid,
  f.inner.guid,
  f.selectedSlot.guid,
  f.text.guid
]

test('rebases authored and derived paths through the enclosing instance property selection', () => {
  const f = fixture()
  f.owner.derivedSymbolData = [
    { guidPath: structuredClone(f.path.guidPath), size: { x: 80, y: 24 } }
  ]
  lowerSlotContent(f.message)
  expect(f.path.guidPath.guids).toEqual(expectedPath(f))
  expect(f.owner.derivedSymbolData[0].guidPath.guids).toEqual(expectedPath(f))
  expect(f.owner.derivedSymbolData[0].size).toEqual({ x: 80, y: 24 })
})

test('outer authored property overrides beat the nested instance own assignments', () => {
  const f = fixture()
  f.nested.componentPropAssignments = [assignment(f.base.guid)]
  const outerAssignment = {
    guidPath: { guids: [f.nested.guid] },
    componentPropAssignments: [assignment(f.selected.guid)]
  }
  f.owner.symbolData.symbolOverrides.unshift(outerAssignment)
  lowerSlotContent(f.message)
  expect(f.path.guidPath.guids).toEqual(expectedPath(f))
  expect(outerAssignment.componentPropAssignments[0].value.guidValue).toEqual(f.selected.guid)
})

test('a swap and a descendant can address the same nested instance by different keys', () => {
  const f = fixture()
  f.inner.overrideKey = g(106)
  f.nested.componentPropAssignments = []
  const swap = {
    guidPath: { guids: [f.nested.guid, f.inner.overrideKey] },
    overriddenSymbolID: f.selected.guid
  }
  f.owner.symbolData.symbolOverrides.unshift(swap)
  lowerSlotContent(f.message)
  expect(swap.guidPath.guids).toEqual(expectedPath(f).slice(0, 3))
  expect(f.path.guidPath.guids).toEqual(expectedPath(f))
})

test('the last swap in an outer layer wins over earlier rows and inner swaps', () => {
  const f = fixture()
  f.nested.symbolData.symbolOverrides.push({
    guidPath: { guids: [f.inner.guid] },
    overriddenSymbolID: f.base.guid
  })
  for (const target of [f.base, f.selected])
    f.owner.symbolData.symbolOverrides.push({
      guidPath: { guids: [f.nested.guid, f.inner.guid] },
      overriddenSymbolID: target.guid
    })
  lowerSlotContent(f.message)
  expect(f.path.guidPath.guids).toEqual(expectedPath(f))
})

test('ordered assignment rows retain their boundaries when an override key names the instance', () => {
  const f = fixture()
  f.nested.overrideKey = g(103)
  f.nested.componentPropAssignments = []
  for (const target of [f.base, f.selected])
    f.owner.symbolData.symbolOverrides.push({
      guidPath: { guids: [f.nested.overrideKey] },
      componentPropAssignments: [assignment(target.guid)]
    })
  lowerSlotContent(f.message)
  expect(f.path.guidPath.guids).toEqual(expectedPath(f))
})

test('component defaults and inherited property aliases stay in the active component scope', () => {
  const f = fixture()
  f.nested.componentPropAssignments = []
  const group = node(15, 'FRAME', g(1, 0), {
    isStateGroup: true,
    componentPropDefs: [
      {
        id: prop(2),
        type: 'INSTANCE_SWAP',
        initialValue: { guidValue: f.selected.guid },
        varValue: swap(f.selected.guid)
      }
    ]
  })
  f.middle.parentIndex.guid = group.guid
  f.middle.componentPropDefs = [{ id: prop(20), parentPropDefId: prop(2) }]
  f.inner.componentPropRefs[0].defID = prop(20)
  f.message.nodeChanges.push(group)
  lowerSlotContent(f.message)
  expect(f.path.guidPath.guids).toEqual(expectedPath(f))
})

test('a contextual swap does not choose a symbol literal beside a FIG expression', () => {
  const f = fixture()
  const assignment = f.nested.componentPropAssignments[0]
  assignment.varValue.value.expressionValue = {}
  const context = createSwapContext(f.middle, f.nested, new Map())
  expect(selectContextualSwap(f.inner, context)).toEqual({
    reason: 'nonliteral-or-missing-contextual-instance-swap'
  })
})

test('a Slot literal beside a FIG expression cannot select contextual content', () => {
  const f = fixture()
  const literal = f.outer.componentPropDefs[0].varValue.value
  literal.slotContentIdValue = { guid: f.selectedSlot.guid }
  literal.expressionValue = {}
  const context = createSwapContext(f.outer, f.owner, new Map())
  expect(selectContextualSlotContent(f.outerSlot, context)).toBeNull()
})

test('Slot lowering rejects a competing FIG expression without changing source records', () => {
  const f = fixture()
  f.outer.componentPropDefs[0].varValue.value.expressionValue = {}
  const before = structuredClone(f.message)
  expect(() => lowerSlotContent(f.message)).toThrow(/unsupported slot/i)
  expect(f.message).toEqual(before)
})

test('an explicit nested swap retains precedence over unresolved property values', () => {
  const f = fixture()
  f.nested.componentPropAssignments = [
    {
      defID: prop(2),
      varValue: {
        dataType: 'ALIAS',
        resolvedDataType: 'SYMBOL_ID',
        value: { alias: { guid: prop(90) } }
      }
    }
  ]
  f.owner.symbolData.symbolOverrides.unshift({
    guidPath: { guids: [f.nested.guid, f.inner.guid] },
    overriddenSymbolID: f.selected.guid
  })
  lowerSlotContent(f.message)
  expect(f.path.guidPath.guids).toEqual(expectedPath(f))
})

for (const [name, mutate] of [
  [
    'unrelated GUID-valued assignment',
    (f) => {
      f.nested.componentPropAssignments[0].defID = prop(99)
    }
  ],
  [
    'dynamic alias selection',
    (f) => {
      f.nested.componentPropAssignments[0] = {
        defID: prop(2),
        varValue: {
          dataType: 'ALIAS',
          resolvedDataType: 'SYMBOL_ID',
          value: { alias: { guid: prop(90) } }
        }
      }
    }
  ],
  [
    'external selection',
    (f) => {
      f.nested.componentPropAssignments[0].varValue.value.symbolIdValue.assetRef = {
        key: 'external-library',
        version: '1'
      }
    }
  ],
  [
    'non-swap property binding',
    (f) => {
      f.middle.componentPropDefs[0].type = 'BOOL'
    }
  ],
  [
    'conflicting typed and legacy selection',
    (f) => {
      f.nested.componentPropAssignments[0].value.guidValue = f.base.guid
    }
  ]
]) {
  test(`does not guess ${name} when rewriting a slot descendant path`, () => {
    const f = fixture()
    mutate(f)
    const before = structuredClone(f.message)
    expect(() => lowerSlotContent(f.message)).toThrow('unresolved-slot-descendant-path')
    expect(f.message).toEqual(before)
  })
}

test('an instance-target override does not need that instance selected component', () => {
  const f = fixture()
  f.path.guidPath.guids = [f.nested.guid, f.inner.guid]
  f.nested.componentPropAssignments[0] = {
    defID: prop(2),
    varValue: {
      dataType: 'ALIAS',
      resolvedDataType: 'SYMBOL_ID',
      value: { alias: { guid: prop(90) } }
    }
  }
  lowerSlotContent(f.message)
  expect(f.path.guidPath.guids).toEqual([f.outerSlot.guid, f.nested.guid, f.inner.guid])
  expect(f.path.opacity).toBe(0.25)
})

test('unresolved selection cannot hide a later moved slot boundary', () => {
  const f = fixture()
  f.nested.parentIndex.guid = f.message.nodeChanges.find(
    (n) => n.guid.sessionID === 1 && n.guid.localID === 1
  ).guid
  f.nested.componentPropAssignments[0] = {
    defID: prop(2),
    varValue: {
      dataType: 'ALIAS',
      resolvedDataType: 'SYMBOL_ID',
      value: { alias: { guid: prop(90) } }
    }
  }
  const before = structuredClone(f.message)
  expect(() => lowerSlotContent(f.message)).toThrow('unresolved-slot-descendant-path')
  expect(f.message).toEqual(before)
})
