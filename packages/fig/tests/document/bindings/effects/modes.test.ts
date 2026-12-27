import { expect, test } from 'bun:test'

import { materializeDocument } from '#fig/document/materialize'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const LIGHT = { r: 0, g: 0, b: 0, a: 0.25 }
const DARK = { r: 1, g: 1, b: 1, a: 0.5 }

/** A Light and a Dark mode, a radius of 4 or 12, and a shadow color for each mode. */
function variables(): NodeChange[] {
  return [
    {
      guid: guid(3),
      type: 'VARIABLE_SET',
      variableSetModes: [
        { id: guid(10), name: 'Light' },
        { id: guid(11), name: 'Dark' }
      ]
    },
    {
      guid: guid(4),
      type: 'VARIABLE',
      variableResolvedType: 'FLOAT',
      variableSetID: { guid: guid(3) },
      variableDataValues: {
        entries: [
          { modeID: guid(10), variableData: { dataType: 'FLOAT', value: { floatValue: 4 } } },
          { modeID: guid(11), variableData: { dataType: 'FLOAT', value: { floatValue: 12 } } }
        ]
      }
    },
    {
      guid: guid(5),
      type: 'VARIABLE',
      variableResolvedType: 'COLOR',
      variableSetID: { guid: guid(3) },
      variableDataValues: {
        entries: [
          { modeID: guid(10), variableData: { dataType: 'COLOR', value: { colorValue: LIGHT } } },
          { modeID: guid(11), variableData: { dataType: 'COLOR', value: { colorValue: DARK } } }
        ]
      }
    }
  ]
}

const alias = (id: number) => ({ dataType: 'ALIAS', value: { alias: { guid: guid(id) } } })

test('bound effects take the values of the mode their layer is in, not those Figma saved', () => {
  const { graph } = materializeDocument([
    { guid: guid(1), type: 'DOCUMENT' },
    { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(1), position: '!' } },
    ...variables(),
    {
      guid: guid(6),
      type: 'FRAME',
      size: { x: 40, y: 40 },
      parentIndex: { guid: guid(2), position: 'a' },
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: guid(3) }, variableModeID: guid(11) }]
      },
      // A file saves the default mode's values on a layer set to another mode.
      effects: [
        {
          type: 'DROP_SHADOW',
          radius: 4,
          spread: 0,
          offset: { x: 0, y: 4 },
          color: LIGHT,
          visible: true,
          radiusVar: alias(4),
          colorVar: alias(5),
          yVar: alias(4)
        },
        { type: 'FOREGROUND_BLUR', radius: 4, visible: true, radiusVar: alias(4) }
      ]
    } as NodeChange
  ])
  const [shadow, blur] = graph.getNode('1:6')?.effects ?? []
  expect(shadow).toMatchObject({ radius: 12, color: DARK, offset: { x: 0, y: 12 } })
  expect(blur?.radius).toBe(12)
})
