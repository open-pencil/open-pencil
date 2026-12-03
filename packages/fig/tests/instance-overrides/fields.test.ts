import { describe, expect, expectTypeOf, test } from 'bun:test'

import { materializeDocument } from '#fig/document/materialize'
import {
  OVERRIDE_FIELDS,
  UNCLAIMED_OVERRIDE_FIELDS,
  type UnencodedOverrideField
} from '#fig/instance-overrides/fields'
import { symbolDataOf } from '#fig/instance-overrides/types'
import { sceneNodeToKiwi } from '#fig/node-change/index'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import {
  INSTANCE_OVERRIDE_FIELDS,
  instanceFieldSpec,
  isOverridableField,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

describe('the .fig claim table', () => {
  test('encodes every field an instance may override, or says why it does not', () => {
    expectTypeOf<UnencodedOverrideField>().toEqualTypeOf<never>()
    const claimed = new Set<string>(
      Object.values(OVERRIDE_FIELDS).flatMap((field): string[] => [...field.scene])
    )
    const unclaimed: string[] = INSTANCE_OVERRIDE_FIELDS.filter((field) => !claimed.has(field))
    expect(unclaimed.toSorted()).toEqual(Object.keys(UNCLAIMED_OVERRIDE_FIELDS).toSorted())
  })

  test('claims only fields the registry knows, and lists none it claims as unclaimed', () => {
    for (const claim of Object.values(OVERRIDE_FIELDS))
      for (const field of claim.scene) expect(instanceFieldSpec(field)).toBeDefined()
    for (const field of Object.keys(UNCLAIMED_OVERRIDE_FIELDS))
      expect(isOverridableField(field)).toBe(true)
  })
})

/** A component locked to 2:1 and an instance of it, as records. */
function lockedComponent(instance: Partial<NodeChange>): NodeChange[] {
  return [
    { guid: guid(1), type: 'DOCUMENT' },
    { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(1), position: 'a' } },
    {
      guid: guid(3),
      type: 'SYMBOL',
      parentIndex: { guid: guid(2), position: 'a' },
      size: { x: 200, y: 100 },
      targetAspectRatio: { value: { x: 2, y: 1 } }
    },
    {
      guid: guid(4),
      type: 'INSTANCE',
      parentIndex: { guid: guid(2), position: 'b' },
      size: { x: 200, y: 100 },
      symbolData: { symbolID: guid(3), symbolOverrides: [] },
      ...instance
    } as NodeChange
  ]
}

// Figma lists an unlocked instance's `targetAspectRatio` as its override (desktop 126, live) and
// claims Figma's empty ratio for it.
describe('an instance unlocked from its component’s aspect ratio', () => {
  test('claims the empty ratio, so it stays unlocked when read back', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const component = graph.createNode('COMPONENT', page.id, {
      width: 200,
      height: 100,
      targetAspectRatio: { x: 2, y: 1 }
    })
    const instance = expectDefined(graph.createInstance(component.id, page.id))
    graph.updateNode(instance.id, { targetAspectRatio: null })
    recordInstanceOverride(graph, instance.id, ['targetAspectRatio'])

    const [change] = sceneNodeToKiwi(
      graph.getNode(instance.id) ?? instance,
      { sessionID: 1, localID: 1 },
      0,
      { value: 2 },
      graph,
      []
    )
    const claims = symbolDataOf(change)?.symbolOverrides ?? []
    expect(claims.map(({ targetAspectRatio }) => targetAspectRatio)).toEqual([{}])

    const { graph: read, sources } = materializeDocument(
      lockedComponent({
        symbolData: {
          symbolID: guid(3),
          symbolOverrides: [{ guidPath: { guids: [guid(3)] }, targetAspectRatio: {} }]
        }
      } as Partial<NodeChange>)
    )
    const unlocked = expectDefined(read.getNode(sources.get('1:4') ?? ''))
    expect(unlocked.targetAspectRatio).toBeNull()
    expect([...unlocked.instanceOverrides.self.keys()]).toEqual(['targetAspectRatio'])
  })
})
