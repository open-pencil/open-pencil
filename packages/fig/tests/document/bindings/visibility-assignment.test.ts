import { expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'

import { materializeFigArchive } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const SHOWN = guid(90)
const NESTED = guid(21)
const MARK = guid(11)

function records(assigned: boolean, claimed: boolean): NodeChange[] {
  return [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', parentIndex: { guid: guid(0), position: '!' } },
    {
      guid: guid(10),
      type: 'SYMBOL',
      name: 'Card',
      parentIndex: { guid: guid(1), position: '!' },
      componentPropDefs: [
        { id: SHOWN, name: 'Shown', type: 'BOOL', initialValue: { boolValue: true } }
      ]
    },
    {
      guid: MARK,
      type: 'RECTANGLE',
      name: 'Mark',
      parentIndex: { guid: guid(10), position: '!' },
      parameterConsumptionMap: {
        entries: [
          {
            variableField: 'VISIBLE',
            variableData: { dataType: 'PROP_REF', value: { propRefValue: { defId: SHOWN } } }
          }
        ]
      }
    },
    {
      guid: guid(20),
      type: 'SYMBOL',
      name: 'Row',
      parentIndex: { guid: guid(1), position: '"' }
    },
    {
      guid: NESTED,
      type: 'INSTANCE',
      name: 'Nested',
      parentIndex: { guid: guid(20), position: '!' },
      symbolData: { symbolID: guid(10) }
    },
    {
      guid: guid(30),
      type: 'INSTANCE',
      name: 'Placed',
      parentIndex: { guid: guid(1), position: '#' },
      symbolData: {
        symbolID: guid(20),
        symbolOverrides: [
          {
            guidPath: { guids: [NESTED] },
            componentPropAssignments: [{ defID: SHOWN, value: { boolValue: assigned } }]
          },
          { guidPath: { guids: [NESTED, MARK] }, visible: claimed }
        ]
      }
    }
  ] as NodeChange[]
}

async function placedMarkVisibility(assigned: boolean, claimed: boolean): Promise<boolean> {
  const { graph } = materializeFigArchive(await figArchiveOf(records(assigned, claimed)))
  const placed = [...graph.getAllNodes()].find((node) => node.name === 'Placed')
  if (!placed) {
    throw new Error('Missing placed instance')
  }
  const [nested] = graph.getChildren(placed.id)
  const [mark] = graph.getChildren(nested.id)
  return mark.visible
}

test.each([
  ['shows', true, false, true],
  ['hides', false, true, false]
])(
  "%s a bound layer as its instance assigns it over that instance's explicit visibility",
  async (_, assigned, claimed, visible) => {
    expect(await placedMarkVisibility(assigned, claimed)).toBe(visible)
  }
)
