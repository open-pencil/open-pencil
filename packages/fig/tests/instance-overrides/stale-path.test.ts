import { expect, test } from 'bun:test'

import { expectPathError } from '#fig-tests/helpers/errors'
import { interpretInstance } from '#fig/instance-overrides/interpret'
import type { InstancePathDiagnostic } from '#fig/instance-overrides/occurrence/types'
import { DEFAULT_SLOT_CONTENT } from '#fig/instance-overrides/types'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { GUID } from '@open-pencil/scene-graph/primitives'
import { guid } from '@open-pencil/test-support/fig/guid'

import fixture from './fixtures/stale-chevron-override.json'

test('reports stale property overrides and leaves the actual replacement vector untouched', () => {
  const diagnostics: InstancePathDiagnostic[] = []
  const root = interpretInstance(fixture as NodeChange[], '7:95', {
    onUnresolvedProperty: (diagnostic) => diagnostics.push(diagnostic)
  })
  expect(diagnostics).toEqual([
    {
      ownerId: '7:95',
      mainComponentId: '7:94',
      path: [{ sessionID: 7, localID: 93 }],
      reason: 'missing-target'
    }
  ])
  expect(root.children[0].sourceId).toBe('94:5438')
  expect(root.children[0].properties.strokePaints).toBeUndefined()
})

test('diagnostic mode still rejects unresolved structural overrides', () => {
  const changes = structuredClone(fixture) as NodeChange[]
  const owner = changes.find((node) => node.guid?.sessionID === 7 && node.guid.localID === 95)
  if (!owner) throw new Error('Missing fixture owner')
  owner.symbolData = {
    symbolID: { sessionID: 7, localID: 94 },
    symbolOverrides: [
      {
        guidPath: { guids: [{ sessionID: 7, localID: 93 }] },
        overriddenSymbolID: { sessionID: 7, localID: 94 }
      }
    ]
  } as NodeChange['symbolData']
  const diagnostics: InstancePathDiagnostic[] = []
  expectPathError(
    () =>
      interpretInstance(changes, '7:95', {
        onUnresolvedProperty: (diagnostic) => diagnostics.push(diagnostic)
      }),
    'missing-target'
  )
  expect(diagnostics).toEqual([])
})

// Actual shadcn records: the old 7:93 path is retained on instance 7:95,
// while component 7:94 contains vector 94:5438. No inferred correspondence.
test('reports the declaring owner and stale path instead of applying it to another vector', () => {
  expect(() => interpretInstance(fixture as NodeChange[], '7:95')).toThrow(
    'Override declared by 7:95, path [7:93]: Expected one instance-path target for 7:93; found 0'
  )
})

// Preline's `_header/navbar` keeps a swap addressing a layer the component no longer has,
// while the replacement it names is still present. Figma opens that file, so a swap whose
// target is gone reports like any other stale record rather than refusing the document.
test('reports a swap whose target layer is gone instead of refusing the file', () => {
  const changes = [
    { guid: guid(1), type: 'SYMBOL', name: 'navbar' },
    { guid: guid(2), type: 'FRAME', name: 'kept', parentIndex: { guid: guid(1), position: '!' } },
    { guid: guid(3), type: 'SYMBOL', name: 'replacement' },
    {
      guid: guid(4),
      type: 'INSTANCE',
      name: 'navbar instance',
      symbolData: {
        symbolID: guid(1),
        symbolOverrides: [{ guidPath: { guids: [guid(99)] }, overriddenSymbolID: guid(3) }]
      }
    }
  ] as NodeChange[]
  const diagnostics: InstancePathDiagnostic[] = []
  const root = interpretInstance(changes, '1:4', {
    onUnresolvedAssignment: (diagnostic) => diagnostics.push(diagnostic)
  })

  expect(diagnostics).toHaveLength(1)
  expect(diagnostics[0].reason).toBe('missing-target')
  expect(root.children.map((child) => child.properties.name)).toEqual(['kept'])
})

test('an ambiguous swap address is a wrong path, not a stale one', () => {
  const changes = [
    { guid: guid(1), type: 'SYMBOL', name: 'navbar' },
    {
      guid: guid(2),
      type: 'FRAME',
      name: 'a',
      overrideKey: guid(7),
      parentIndex: { guid: guid(1), position: '!' }
    },
    {
      guid: guid(3),
      type: 'FRAME',
      name: 'b',
      overrideKey: guid(7),
      parentIndex: { guid: guid(1), position: '"' }
    },
    { guid: guid(5), type: 'SYMBOL', name: 'replacement' },
    {
      guid: guid(4),
      type: 'INSTANCE',
      symbolData: {
        symbolID: guid(1),
        symbolOverrides: [{ guidPath: { guids: [guid(7)] }, overriddenSymbolID: guid(5) }]
      }
    }
  ] as NodeChange[]
  expect(() =>
    interpretInstance(changes, '1:4', { onUnresolvedAssignment: () => undefined })
  ).toThrow('found 2')
})

const slotValue = (target: GUID) => ({
  value: { slotContentIdValue: { guid: target } },
  dataType: 'SLOT_CONTENT_ID',
  resolvedDataType: 'SLOT_CONTENT_ID'
})

/** A Card with a slot its instance fills, and a swap addressing layer 7 inside the slot. */
function swapThroughSlot(slotLayers: readonly NodeChange[]): NodeChange[] {
  return [
    {
      guid: guid(1),
      type: 'SYMBOL',
      name: 'Card',
      componentPropDefs: [
        { id: guid(10), name: 'Content', type: 'SLOT', varValue: slotValue(DEFAULT_SLOT_CONTENT) }
      ]
    },
    {
      guid: guid(2),
      type: 'FRAME',
      name: 'Content',
      parentIndex: { guid: guid(1), position: '!' },
      componentPropRefs: [{ defID: guid(10), componentPropNodeField: 'SLOT_CONTENT_ID' }]
    },
    { guid: guid(5), type: 'SYMBOL', name: 'replacement' },
    {
      guid: guid(4),
      type: 'INSTANCE',
      symbolData: {
        symbolID: guid(1),
        symbolOverrides: [{ guidPath: { guids: [guid(7)] }, overriddenSymbolID: guid(5) }]
      },
      componentPropAssignments: [{ defID: guid(10), varValue: slotValue(guid(20)) }]
    },
    {
      guid: guid(20),
      type: 'FRAME',
      name: 'Filled',
      parentIndex: { guid: guid(4), position: '!' }
    },
    ...slotLayers
  ] as NodeChange[]
}

/** What a read that reports bad addresses, as opening a file does, says about the instance. */
function reported(changes: NodeChange[]): string[] {
  const reasons: string[] = []
  interpretInstance(changes, '1:4', {
    onUnresolvedAssignment: ({ reason }) => reasons.push(reason)
  })
  return reasons
}

test('an ambiguous swap address inside slot content is reported, and the file still opens', () => {
  const twin = (id: number, position: string) => ({
    guid: guid(id),
    type: 'FRAME',
    name: 'twin',
    overrideKey: guid(7),
    parentIndex: { guid: guid(20), position }
  })
  const changes = swapThroughSlot([twin(21, '!'), twin(22, '"')] as NodeChange[])
  expect(reported(changes)).toEqual(['ambiguous-target'])
  expect(() => interpretInstance(changes, '1:4')).toThrow('found 2')
})

test('a swap address the contents of two slots both hold is reported too', () => {
  const twin = (id: number, content: number) => ({
    guid: guid(id),
    type: 'INSTANCE',
    name: 'twin',
    symbolData: { symbolID: guid(6) },
    overrideKey: guid(7),
    parentIndex: { guid: guid(content), position: '!' }
  })
  /** The card with a second slot, which its instance fills with the content frame 1:30. */
  const withSecondSlot = (layers: readonly NodeChange[]): NodeChange[] => {
    const changes = swapThroughSlot(layers)
    const card = changes.find((node) => node.name === 'Card')
    const instance = changes.find((node) => node.type === 'INSTANCE')
    const [definition] = (card?.componentPropDefs ?? []) as object[]
    if (!card || !instance) throw new Error('Missing fixture records')
    card.componentPropDefs = [definition, { ...definition, id: guid(11), name: 'Footer' }]
    instance.componentPropAssignments = [
      ...((instance.componentPropAssignments ?? []) as object[]),
      { defID: guid(11), varValue: slotValue(guid(30)) }
    ] as NodeChange['componentPropAssignments']
    const footer = [
      { guid: guid(6), type: 'SYMBOL', name: 'original' },
      {
        guid: guid(3),
        type: 'FRAME',
        name: 'Footer',
        parentIndex: { guid: guid(1), position: '"' },
        componentPropRefs: [{ defID: guid(11), componentPropNodeField: 'SLOT_CONTENT_ID' }]
      },
      {
        guid: guid(30),
        type: 'FRAME',
        name: 'Filled footer',
        parentIndex: { guid: guid(4), position: '"' }
      }
    ] as NodeChange[]
    return [...changes, ...footer]
  }
  const single = withSecondSlot([twin(21, 20)] as NodeChange[])
  const both = withSecondSlot([twin(21, 20), twin(31, 30)] as NodeChange[])

  expect(reported(single)).toEqual([])
  expect(reported(both)).toEqual(['ambiguous-target'])
  expect(() => interpretInstance(both, '1:4')).toThrow('found 2')
})

test('a swap no slot content holds is reported like any missing target', () => {
  const diagnostics: InstancePathDiagnostic[] = []
  interpretInstance(swapThroughSlot([]), '1:4', {
    onUnresolvedAssignment: (diagnostic) => diagnostics.push(diagnostic)
  })

  expect(diagnostics.map(({ reason, path }) => ({ reason, path }))).toEqual([
    { reason: 'missing-target', path: [guid(7)] }
  ])
  expect(() => interpretInstance(swapThroughSlot([]), '1:4')).toThrow('found 0')
})
