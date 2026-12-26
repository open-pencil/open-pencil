import { expect, test } from 'bun:test'

import { materializeDocument } from '#fig/document/materialize'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

const document = guid(1)
const page = guid(2)
const card = guid(3)
const slot = guid(4)
const property = guid(10)
const internal = guid(98)
const content = guid(99)

const slotValue = (target: GUID) => ({
  value: { slotContentIdValue: { guid: target } },
  dataType: 'SLOT_CONTENT_ID',
  resolvedDataType: 'SLOT_CONTENT_ID'
})

const text = (id: GUID, name: string, parent: GUID) => ({
  guid: id,
  type: 'TEXT',
  name,
  parentIndex: { guid: parent, position: 'b' },
  textData: { characters: name },
  fontSize: 10
})

// Figma saves the content an instance assigned at the size it shows, the scale included.
test('a scaled instance scales its component layers, not the slot content it assigned', () => {
  const { graph, sources } = materializeDocument([
    { guid: document, type: 'DOCUMENT' },
    { guid: page, type: 'CANVAS', parentIndex: { guid: document, position: '!' } },
    {
      guid: card,
      type: 'SYMBOL',
      name: 'Card',
      parentIndex: { guid: page, position: 'a' },
      componentPropDefs: [
        { id: property, name: 'Content', type: 'SLOT', varValue: slotValue(content) }
      ]
    },
    {
      guid: slot,
      type: 'FRAME',
      name: 'Content',
      parentIndex: { guid: card, position: 'a' },
      parameterConsumptionMap: {
        entries: [
          {
            variableField: 'SLOT_CONTENT_ID',
            variableData: {
              value: { propRefValue: { defId: property } },
              dataType: 'PROP_REF',
              resolvedDataType: 'SLOT_CONTENT_ID'
            }
          }
        ]
      }
    },
    text(guid(5), 'Title', card),
    {
      guid: guid(6),
      type: 'INSTANCE',
      name: 'Card',
      parentIndex: { guid: page, position: 'b' },
      symbolData: { symbolID: card, uniformScaleFactor: 2 },
      componentPropAssignments: [{ defID: property, varValue: slotValue(content) }]
    },
    {
      guid: internal,
      type: 'CANVAS',
      internalOnly: true,
      parentIndex: { guid: document, position: '~' }
    },
    { guid: content, type: 'FRAME', parentIndex: { guid: internal, position: 'a' } },
    text(guid(100), 'Assigned', content)
  ] as NodeChange[])
  const instance = expectDefined(sources.get('1:6'), 'instance')
  const layers = graph.getChildren(instance)
  const filled = expectDefined(
    layers.find(({ name }) => name === 'Content'),
    'slot'
  )

  expect(layers.find(({ name }) => name === 'Title')?.fontSize).toBe(20)
  expect(graph.getChildren(filled.id)).toMatchObject([{ name: 'Assigned', fontSize: 10 }])
})
