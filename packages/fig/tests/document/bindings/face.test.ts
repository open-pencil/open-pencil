import { expect, test } from 'bun:test'

import { materializeDocument } from '#fig/document/materialize'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

const page = guid(1)
const layer = guid(2)
const android = guid(10)
const ios = guid(11)
const platform = guid(12)
const family = guid(13)
const style = guid(14)

const stringIn = (modeID: GUID, textValue: string) => ({
  modeID,
  variableData: { dataType: 'STRING', resolvedDataType: 'STRING', value: { textValue } }
})

const variable = (id: GUID, onAndroid: string, onIOS: string) => ({
  guid: id,
  type: 'VARIABLE',
  variableResolvedType: 'STRING',
  variableSetID: { guid: platform },
  variableDataValues: { entries: [stringIn(android, onAndroid), stringIn(ios, onIOS)] }
})

const alias = (id: GUID) => ({
  dataType: 'ALIAS',
  resolvedDataType: 'STRING',
  value: { alias: { guid: id } }
})

/** The entries Figma saves for a bound face: the style's name sits inside a font style value. */
const FACE = {
  entries: [
    { variableField: 'FONT_FAMILY', variableData: alias(family) },
    {
      variableField: 'FONT_STYLE',
      variableData: {
        dataType: 'FONT_STYLE',
        resolvedDataType: 'FONT_STYLE',
        value: { fontStyleValue: { asString: alias(style) } }
      }
    }
  ]
}

/** A page in iOS mode with one text, whose saved font is the one the Android mode gives. */
function openDocument(
  text: Record<string, unknown>,
  styleVariable = {},
  others: Record<string, unknown>[] = []
): SceneGraph {
  return materializeDocument([
    { guid: guid(0), type: 'DOCUMENT', name: 'Document' },
    {
      guid: page,
      type: 'CANVAS',
      name: 'Screens',
      parentIndex: { guid: guid(0), position: 'a' },
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: platform }, variableModeID: ios }]
      }
    },
    {
      guid: platform,
      type: 'VARIABLE_SET',
      name: 'Platform',
      variableSetModes: [
        { id: android, name: 'Android' },
        { id: ios, name: 'iOS' }
      ]
    },
    variable(family, 'Roboto', 'Inter'),
    { ...variable(style, 'Regular', 'Bold Italic'), ...styleVariable },
    {
      guid: layer,
      type: 'TEXT',
      name: 'Title',
      parentIndex: { guid: page, position: 'a' },
      size: { x: 100, y: 20 },
      fontSize: 16,
      fontName: { family: 'Roboto', style: 'Regular', postscript: 'Roboto-Regular' },
      textData: { characters: 'Total 42' },
      ...text
    },
    ...others
  ] as NodeChange[]).graph
}

function open(text: Record<string, unknown>, styleVariable = {}): SceneNode {
  const graph = openDocument(text, styleVariable)
  return expectDefined(graph.getNode(guidToString(layer)), 'text')
}

test("a text is set in the face its variables give in the page's mode", () => {
  expect(open({ variableConsumptionMap: FACE })).toMatchObject({
    fontFamily: 'Inter',
    fontWeight: 700,
    italic: true
  })
})

test('a range of a text is set in the face its variables give', () => {
  const text = open({
    textData: {
      characters: 'Total 42',
      characterStyleIDs: [0, 0, 0, 0, 0, 0, 1, 1],
      styleOverrideTable: [{ styleID: 1, parameterConsumptionMap: FACE }]
    }
  })

  expect(text).toMatchObject({ fontFamily: 'Roboto', fontWeight: 400 })
  expect(text.styleRuns).toHaveLength(1)
  expect(text.styleRuns[0]).toMatchObject({
    start: 6,
    length: 2,
    style: { fontFamily: 'Inter', fontWeight: 700, italic: true }
  })
})

test("a face bound to a library's variable resolves, though Figma names it by key", () => {
  const byKey = { ...alias(style), value: { alias: { assetRef: { key: 'style-key' } } } }
  const text = open(
    {
      variableConsumptionMap: {
        entries: [
          {
            variableField: 'FONT_STYLE',
            variableData: {
              dataType: 'FONT_STYLE',
              resolvedDataType: 'FONT_STYLE',
              value: { fontStyleValue: { asString: byKey } }
            }
          }
        ]
      }
    },
    { key: 'style-key' }
  )

  expect(text.boundVariables.fontStyle).toBe(guidToString(style))
  expect(text).toMatchObject({ fontWeight: 700, italic: true })
})

test('a sync leaves a font style an override sets itself unbound', () => {
  const component = guid(20)
  const banner = guid(21)
  const literal = {
    dataType: 'FONT_STYLE',
    resolvedDataType: 'FONT_STYLE',
    value: { fontStyleValue: { asString: { dataType: 'STRING', value: { textValue: 'Regular' } } } }
  }
  const graph = openDocument(
    { parentIndex: { guid: component, position: 'a' }, variableConsumptionMap: FACE },
    {},
    [
      { guid: component, type: 'SYMBOL', parentIndex: { guid: page, position: 'b' } },
      {
        guid: banner,
        type: 'INSTANCE',
        parentIndex: { guid: page, position: 'c' },
        symbolData: {
          symbolID: component,
          symbolOverrides: [
            {
              guidPath: { guids: [layer] },
              fontName: { family: 'Inter', style: 'Regular', postscript: 'Inter-Regular' },
              variableConsumptionMap: {
                entries: [{ variableField: 'FONT_STYLE', variableData: literal }]
              }
            }
          ]
        }
      }
    ]
  )
  const [copy] = graph.getChildren(guidToString(banner))
  expect(copy.boundVariables).toEqual({ fontFamily: guidToString(family) })

  graph.updateNode(guidToString(layer), { opacity: 0.5 })
  graph.syncInstances(guidToString(component))
  expect(copy.opacity).toBe(0.5)
  expect(copy.boundVariables).toEqual({ fontFamily: guidToString(family) })
  expect(copy.fontStyle).toBe('Regular')
})
