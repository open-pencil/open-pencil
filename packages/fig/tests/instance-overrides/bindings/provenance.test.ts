import { expect, test } from 'bun:test'

import { pastedInstance } from '#fig-tests/helpers/instance-overrides/pasted-instance'
import {
  bindSourceProperties,
  componentBindings,
  instanceBindings,
  type BoundPropertyClaim
} from '#fig/instance-overrides/bindings/properties'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { hasInstanceOverride } from '@open-pencil/scene-graph/instances'
import { guid } from '@open-pencil/test-support/fig/guid'

test('materialization preserves explicit equal-to-default text', () => {
  const changes: NodeChange[] = [
    { guid: guid(1, 3), type: 'SYMBOL' },
    {
      guid: guid(2, 3),
      type: 'TEXT',
      parentIndex: { guid: guid(1, 3), position: '!' },
      textData: { characters: 'Default' }
    },
    {
      guid: guid(3, 3),
      type: 'INSTANCE',
      symbolData: {
        symbolID: guid(1, 3),
        symbolOverrides: [
          { guidPath: { guids: [guid(2, 3)] }, textData: { characters: 'Default' } }
        ]
      }
    } as NodeChange
  ]
  const { graph, component, instance } = pastedInstance(changes, '3:1', '3:3')
  graph.updateNode(graph.getChildren(component.id)[0].id, { text: 'Changed' })
  graph.syncInstances(component.id)
  expect(graph.getChildren(instance.id)[0].text).toBe('Default')
})

const id = { sessionID: 1, localID: 10 }

for (const assigned of [false, true]) {
  test(`materialization protects Boolean assignments only (assigned=${assigned})`, () => {
    const changes = [
      {
        guid: guid(1, 2),
        type: 'SYMBOL',
        componentPropDefs: [{ id, name: 'Shown', type: 'BOOL', initialValue: { boolValue: false } }]
      },
      {
        guid: guid(2, 2),
        type: 'RECTANGLE',
        parentIndex: { guid: guid(1, 2), position: '!' },
        parameterConsumptionMap: {
          entries: [
            {
              variableField: 'VISIBLE',
              variableData: { dataType: 'PROP_REF', value: { propRefValue: { defId: id } } }
            }
          ]
        }
      },
      {
        guid: guid(3, 2),
        type: 'INSTANCE',
        symbolData: { symbolID: guid(1, 2) },
        componentPropAssignments: assigned ? [{ defID: id, value: { boolValue: false } }] : []
      }
    ] as NodeChange[]
    const { graph, instance } = pastedInstance(changes, '2:1', '2:3')
    const child = graph.getChildren(instance.id)[0]
    expect(child.visible).toBe(false)
    expect(hasInstanceOverride(graph, child.id, 'visible')).toBe(assigned)
  })
}

test('distinguishes an equal-to-default Boolean assignment from a component default', () => {
  const component = {
    componentPropDefs: [{ id, initialValue: { boolValue: false } }]
  } as NodeChange
  const child = {
    componentPropRefs: [{ defID: id, componentPropNodeField: 'VISIBLE' }]
  } as NodeChange
  const defaults = componentBindings(component, 'instance')
  const inheritedClaims: BoundPropertyClaim[] = []
  const assignedClaims: BoundPropertyClaim[] = []
  const inherited = bindSourceProperties(child, defaults, (claim) => inheritedClaims.push(claim))
  const assigned = bindSourceProperties(
    child,
    instanceBindings(defaults, [{ defID: id, value: { boolValue: false } }]),
    (claim) => assignedClaims.push(claim)
  )
  expect(inherited.visible).toBe(false)
  expect(assigned.visible).toBe(false)
  expect(inheritedClaims).toEqual([{ definitionId: id, field: 'visible', origin: 'default' }])
  expect(assignedClaims).toEqual([{ definitionId: id, field: 'visible', origin: 'assignment' }])
})
