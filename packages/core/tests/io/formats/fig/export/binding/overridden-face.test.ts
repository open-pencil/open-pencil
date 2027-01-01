import { beforeAll, expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { materializeDocument, parseFigBuffer } from '@open-pencil/fig'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

const PLATFORM = 3
const FAMILY = 4
const STYLE = 5
const MODE = 10

const stringVariable = (id: number, textValue: string) => ({
  guid: guid(id),
  type: 'VARIABLE',
  variableResolvedType: 'STRING',
  variableSetID: { guid: guid(PLATFORM) },
  variableDataValues: {
    entries: [
      {
        modeID: guid(MODE),
        variableData: { dataType: 'STRING', resolvedDataType: 'STRING', value: { textValue } }
      }
    ]
  }
})

const alias = (id: number) => ({
  dataType: 'ALIAS',
  resolvedDataType: 'STRING',
  value: { alias: { guid: guid(id) } }
})

/** An instance whose override alone binds its text's face, as Figma writes one. */
const DOCUMENT = [
  { guid: guid(1), type: 'DOCUMENT' },
  { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(1), position: '!' } },
  {
    guid: guid(PLATFORM),
    type: 'VARIABLE_SET',
    variableSetModes: [{ id: guid(MODE), name: 'iOS' }]
  },
  stringVariable(FAMILY, 'Inter'),
  stringVariable(STYLE, 'Bold Italic'),
  {
    guid: guid(6),
    type: 'SYMBOL',
    size: { x: 100, y: 20 },
    parentIndex: { guid: guid(2), position: 'a' }
  },
  {
    guid: guid(7),
    type: 'TEXT',
    size: { x: 100, y: 20 },
    parentIndex: { guid: guid(6), position: 'a' },
    fontSize: 16,
    fontName: { family: 'Roboto', style: 'Regular', postscript: 'Roboto-Regular' },
    textData: { characters: 'Goal' }
  },
  {
    guid: guid(8),
    type: 'INSTANCE',
    name: 'Banner',
    size: { x: 100, y: 20 },
    parentIndex: { guid: guid(2), position: 'b' },
    symbolData: {
      symbolID: guid(6),
      symbolOverrides: [
        {
          guidPath: { guids: [guid(7)] },
          variableConsumptionMap: {
            entries: [
              { variableField: 'FONT_FAMILY', variableData: alias(FAMILY) },
              {
                variableField: 'FONT_STYLE',
                variableData: {
                  dataType: 'FONT_STYLE',
                  resolvedDataType: 'FONT_STYLE',
                  value: { fontStyleValue: { asString: alias(STYLE) } }
                }
              }
            ]
          }
        }
      ]
    }
  }
] as NodeChange[]

function bannerText(graph: SceneGraph) {
  const banner = [...graph.getAllNodes()].find(({ name }) => name === 'Banner')
  return expectDefined(graph.getChildren(expectDefined(banner, 'instance').id)[0], 'text')
}

beforeAll(initCodec)

test('a save keeps the font style an instance override binds', async () => {
  const { graph } = materializeDocument(DOCUMENT)
  const bound = { fontFamily: 'Inter', fontWeight: 700, italic: true }
  expect(bannerText(graph)).toMatchObject(bound)

  const saved = await exportFigFile(graph)
  const reopened = materializeDocument(parseFigBuffer(saved.slice().buffer).nodeChanges)

  const text = bannerText(reopened.graph)
  expect(text).toMatchObject(bound)
  expect(Object.keys(text.boundVariables).sort()).toEqual(['fontFamily', 'fontStyle'])
})

test("a save keeps the number variable a layer's weight is bound to", async () => {
  const weight = { ...alias(STYLE), resolvedDataType: 'FLOAT' }
  const { graph } = materializeDocument([
    ...DOCUMENT.filter(({ guid: id }) => ![STYLE, 7].includes(id?.localID ?? 0)),
    {
      ...stringVariable(STYLE, ''),
      variableResolvedType: 'FLOAT',
      variableDataValues: {
        entries: [
          {
            modeID: guid(MODE),
            variableData: {
              dataType: 'FLOAT',
              resolvedDataType: 'FLOAT',
              value: { floatValue: 500 }
            }
          }
        ]
      }
    },
    {
      ...expectDefined(
        DOCUMENT.find(({ guid: id }) => id?.localID === 7),
        'text'
      ),
      variableConsumptionMap: {
        entries: [
          {
            variableField: 'FONT_STYLE',
            variableData: {
              dataType: 'FONT_STYLE',
              resolvedDataType: 'FONT_STYLE',
              value: { fontStyleValue: { asFloat: weight } }
            }
          }
        ]
      }
    }
  ] as NodeChange[])

  const saved = parseFigBuffer((await exportFigFile(graph)).slice().buffer).nodeChanges

  const text = expectDefined(
    saved.find(({ type, textData }) => type === 'TEXT' && textData?.characters === 'Goal'),
    'text'
  )
  const entries = [
    ...(text.variableConsumptionMap?.entries ?? []),
    ...((text.parameterConsumptionMap as typeof text.variableConsumptionMap)?.entries ?? [])
  ].filter(({ variableField }) => variableField === 'FONT_STYLE')
  expect(entries.at(-1)?.variableData?.value?.fontStyleValue?.asFloat?.value?.alias).toBeDefined()
})
