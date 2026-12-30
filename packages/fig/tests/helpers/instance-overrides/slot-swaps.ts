import { propertyBinding } from '#fig-tests/helpers/component-props'
import { DEFAULT_SLOT_CONTENT } from '#fig/instance-overrides/types'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { GUID } from '@open-pencil/scene-graph/primitives'
import { guid } from '@open-pencil/test-support/fig/guid'

const slotValue = (target: GUID) => ({
  value: { slotContentIdValue: { guid: target } },
  dataType: 'SLOT_CONTENT_ID',
  resolvedDataType: 'SLOT_CONTENT_ID'
})

/** What makes a frame show a slot property: its saved binding, and the reference read from it. */
const slotFrameOf = (property: GUID) => ({
  ...propertyBinding(property, 'SLOT_CONTENT_ID'),
  componentPropRefs: [{ defID: property, componentPropNodeField: 'SLOT_CONTENT_ID' }]
})

/** A Card with a slot its instance fills, and a swap addressing layer 7 inside the slot. */
export function swapThroughSlot(slotLayers: readonly NodeChange[]): NodeChange[] {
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
      ...slotFrameOf(guid(10))
    },
    { guid: guid(5), type: 'SYMBOL', name: 'replacement' },
    { guid: guid(6), type: 'SYMBOL', name: 'original' },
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

/** An instance the swap's address names, in the content frame `content`. */
export const twin = (id: number, content: number, position = '!'): NodeChange => ({
  guid: guid(id),
  type: 'INSTANCE',
  name: 'twin',
  symbolData: { symbolID: guid(6) },
  overrideKey: guid(7),
  parentIndex: { guid: guid(content), position }
})

/** The card with a second slot, which its instance fills with the content frame 1:30. */
export function swapThroughSlots(layers: readonly NodeChange[]): NodeChange[] {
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
    {
      guid: guid(3),
      type: 'FRAME',
      name: 'Footer',
      parentIndex: { guid: guid(1), position: '"' },
      ...slotFrameOf(guid(11))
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
