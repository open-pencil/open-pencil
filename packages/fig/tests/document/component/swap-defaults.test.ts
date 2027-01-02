import { expect, test } from 'bun:test'

import { componentPropDefsOf } from '#fig-tests/helpers/component-props'
import { pastedInstance } from '#fig-tests/helpers/instance-overrides/pasted-instance'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { guid } from '@open-pencil/test-support/fig/guid'

function records(defaultId: number): NodeChange[] {
  return [
    {
      guid: guid(1),
      type: 'SYMBOL',
      name: 'Host',
      componentPropDefs: [
        {
          id: guid(10),
          name: 'Choice',
          type: 'INSTANCE_SWAP',
          initialValue: { guidValue: guid(defaultId) },
          preferredValues: { instanceSwapValues: [{ key: 'external-choice', version: 'v1' }] }
        }
      ]
    },
    { guid: guid(2), type: 'SYMBOL', name: 'Inactive default' },
    { guid: guid(3), type: 'INSTANCE', symbolData: { symbolID: guid(1) } }
  ] as NodeChange[]
}

test.each([
  ['the component itself', 1],
  ['a component no layer shows', 2],
  ['a component the records lack', 999]
])('a swap property keeps its default when it is %s', (_, defaultId) => {
  const changes = records(defaultId)
  const { component } = pastedInstance(changes, '1:1', '1:3')
  const [definition] = component.componentPropertyDefinitions
  expect(definition.defaultValue).toBe(guidToString(guid(defaultId)))
  expect(definition.preferredValues).toEqual(['external-choice'])
  expect(component.childIds).toEqual([])
  expect(componentPropDefsOf(changes[0])?.[0].initialValue?.guidValue).toEqual(guid(defaultId))
})
