import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

import { propertyBinding } from './component-props'
import { instanceOf, PAGE, record } from './scene-graph-crate/documents'

const LABEL = guid(60)
const DOT = guid(61)
const ICON = guid(62)

/**
 * The records Figma writes for two components combined into a set (desktop 126): the set holds
 * each property with the defaults of the first, a variant's copies only name the set's, and the
 * second keeps its own text, visibility, and icon. `1:30` is the set, `1:41` and `1:51` the
 * variants, `1:70` and `1:71` instances of the second without values and with them.
 */
export function combinedSet(page = PAGE): NodeChange[] {
  const variant = (at: number, name: string, text: string, visible: boolean, icon: number) => [
    record(
      at,
      'SYMBOL',
      {
        name,
        componentPropDefs: [
          { id: guid(at + 5), parentPropDefId: LABEL },
          { id: guid(at + 6), parentPropDefId: DOT },
          { id: guid(at + 7), parentPropDefId: ICON }
        ]
      },
      guid(30)
    ),
    record(
      at + 1,
      'TEXT',
      { textData: { characters: text }, ...propertyBinding(guid(at + 5), 'TEXT_DATA') },
      guid(at)
    ),
    record(at + 2, 'RECTANGLE', { visible, ...propertyBinding(guid(at + 6), 'VISIBLE') }, guid(at)),
    record(
      at + 3,
      'INSTANCE',
      { ...instanceOf(icon), ...propertyBinding(guid(at + 7), 'OVERRIDDEN_SYMBOL_ID') },
      guid(at)
    )
  ]
  return [
    record(3, 'SYMBOL', { name: 'Moon' }),
    record(4, 'RECTANGLE', {}, guid(3)),
    record(5, 'SYMBOL', { name: 'Sun' }),
    record(6, 'ELLIPSE', {}, guid(5)),
    record(
      30,
      'FRAME',
      {
        isStateGroup: true,
        componentPropDefs: [
          { id: guid(63), name: 'Kind', type: 'VARIANT' },
          {
            id: LABEL,
            name: 'Label',
            type: 'TEXT',
            initialValue: { textValue: { characters: 'Plain' } }
          },
          { id: DOT, name: 'Dot', type: 'BOOL', initialValue: { boolValue: false } },
          { id: ICON, name: 'Icon', type: 'INSTANCE_SWAP', initialValue: { guidValue: guid(3) } }
        ]
      },
      page
    ),
    ...variant(41, 'Kind=Plain', 'Plain', false, 3),
    ...variant(51, 'Kind=Fancy', 'Fancy', true, 5),
    record(70, 'INSTANCE', instanceOf(51)),
    record(71, 'INSTANCE', {
      ...instanceOf(51),
      componentPropAssignments: [
        { defID: guid(56), value: { textValue: { characters: 'Mine' } } },
        { defID: guid(57), value: { boolValue: true } },
        { defID: guid(58), value: { guidValue: guid(3) } }
      ]
    })
  ]
}

/**
 * `combinedSet` where the second variant's label names the set's text property directly, as
 * OpenPencil before 0.17 bound a layer, beside a visibility bound through the variant's copy.
 */
export function combinedSetWithDirectBinding(): NodeChange[] {
  const entries = [
    propertyBinding(LABEL, 'TEXT_DATA'),
    propertyBinding(guid(57), 'VISIBLE')
  ].flatMap(({ parameterConsumptionMap }) => parameterConsumptionMap?.entries ?? [])
  return combinedSet().map((saved) =>
    saved.guid?.localID === 52 ? { ...saved, parameterConsumptionMap: { entries } } : saved
  )
}

/**
 * A component outside a set, `1:3`, whose layers hold another text and icon than its own
 * properties default to, and its instance, `1:5`.
 */
export function componentWithOwnDefaults(): NodeChange[] {
  return [
    record(3, 'SYMBOL', {
      componentPropDefs: [
        { id: LABEL, name: 'Label', type: 'TEXT', initialValue: { textValue: 'Default' } },
        { id: ICON, name: 'Icon', type: 'INSTANCE_SWAP', initialValue: { guidValue: guid(7) } }
      ]
    }),
    record(
      4,
      'TEXT',
      { textData: { characters: 'Own' }, ...propertyBinding(LABEL, 'TEXT_DATA') },
      guid(3)
    ),
    record(5, 'INSTANCE', instanceOf(3)),
    record(6, 'SYMBOL'),
    record(7, 'SYMBOL'),
    record(8, 'RECTANGLE', {}, guid(7)),
    record(
      9,
      'INSTANCE',
      { ...instanceOf(6), ...propertyBinding(ICON, 'OVERRIDDEN_SYMBOL_ID') },
      guid(3)
    )
  ]
}
