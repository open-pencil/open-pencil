import { deflateSync } from 'fflate'

import { writeFigArchive } from '@open-pencil/fig'
import {
  createNodeChangesMessage,
  encodeMessage,
  getSchemaBytes,
  initCodec,
  type NodeChange
} from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'
import { polygonBlob } from '@open-pencil/test-support/geometry'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { canvasAtOrigin } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

// Both placements resolve to A. Only the left one's outline matches the literal A saved
// elsewhere on the page. A missing font makes the difference visible on the canvas.
async function aliasFile() {
  await initCodec()
  const under = (id: number, position = '!') => ({ guid: guid(id), position })
  const at = (x: number) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: 20 })
  const size = { x: 80, y: 80 }
  const text = {
    type: 'TEXT',
    size,
    fontSize: 64,
    fontName: { family: 'Saved Glyphs Only', style: 'Regular', postscript: '' },
    fillPaints: [
      { type: 'SOLID', color: { r: 0.1, g: 0.2, b: 0.5, a: 1 }, opacity: 1, visible: true }
    ]
  }
  const saved = (commandsBlob: number) => ({
    layoutSize: size,
    glyphs: [
      { commandsBlob, position: { x: 0, y: 64 }, firstCharacter: 0, advance: 1, fontSize: 64 }
    ]
  })
  const defID = guid(10),
    mode = guid(11),
    variable = guid(12),
    set = guid(13)
  const records = [
    { type: 'DOCUMENT', guid: guid(0) },
    { type: 'CANVAS', guid: guid(1), parentIndex: under(0) },
    { type: 'VARIABLE_SET', guid: set, variableSetModes: [{ id: mode, name: 'Base' }] },
    {
      type: 'VARIABLE',
      guid: variable,
      variableResolvedType: 'STRING',
      variableSetID: { guid: set },
      variableDataValues: {
        entries: [{ modeID: mode, variableData: { dataType: 'STRING', value: { textValue: 'A' } } }]
      }
    },
    {
      type: 'SYMBOL',
      guid: guid(2),
      parentIndex: under(1),
      size,
      transform: at(400),
      componentPropDefs: [
        { id: defID, name: 'Title', type: 'TEXT', initialValue: { textValue: { characters: 'X' } } }
      ]
    },
    {
      ...text,
      guid: guid(3),
      parentIndex: under(2),
      textData: { characters: 'X' },
      parameterConsumptionMap: {
        entries: [
          {
            variableField: 'TEXT_DATA',
            variableData: { dataType: 'PROP_REF', value: { propRefValue: { defId: defID } } }
          }
        ]
      }
    },
    {
      ...text,
      guid: guid(4),
      parentIndex: under(1, '"'),
      transform: at(500),
      textData: { characters: 'A' },
      derivedTextData: saved(0)
    },
    ...[0, 1].map((index) => ({
      type: 'INSTANCE',
      guid: guid(5 + index),
      parentIndex: under(1, index ? '$' : '#'),
      size,
      transform: at(20 + 100 * index),
      symbolData: { symbolID: guid(2) },
      componentPropAssignments: [
        {
          defID,
          value: { textValue: { characters: '' } },
          varValue: {
            dataType: 'ALIAS',
            resolvedDataType: 'TEXT_DATA',
            value: { alias: { guid: variable } }
          }
        }
      ],
      derivedSymbolData: [{ guidPath: { guids: [guid(3)] }, size, derivedTextData: saved(index) }]
    }))
  ] as NodeChange[]
  const blobs = [
    polygonBlob([
      { x: 0, y: 0 },
      { x: 0.5, y: 1 },
      { x: 1, y: 0 }
    ]),
    polygonBlob([
      { x: 0, y: 1 },
      { x: 1, y: 1 },
      { x: 1, y: 0 }
    ])
  ].map((bytes) => ({ bytes }))
  return writeFigArchive({
    schemaDeflated: deflateSync(getSchemaBytes()),
    kiwiData: encodeMessage({ ...createNodeChangesMessage(0, 0, records), blobs }),
    thumbnailPNG: new Uint8Array(),
    metaJSON: '{}'
  })
}

test('a blank alias draws its verified outline and rejects a different saved outline', async () => {
  await editor.page.mouse.move(800, 600)
  const labels = await editor.page.evaluate(
    async (file) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Editor unavailable')
      await store.openFigFile(new File([new Uint8Array(file)], 'Labels.fig'))
      store.clearSelection()
      const { graph } = store
      const ids = ['1:5', '1:6']
      await store.loadFontsForNodes(ids)
      store.requestRender()
      return ids.map((id) => {
        const [label] = graph.getChildren(id)
        return [label.text, label.derivedTextGlyphs?.length ?? 0]
      })
    },
    [...(await aliasFile())]
  )
  expect(labels).toEqual([
    ['A', 1],
    ['A', 0]
  ])
  const image = await canvasAtOrigin(editor.canvas, true, { width: 200, height: 110 })
  editor.canvas.assertNoErrors()
  expect(image).toMatchSnapshot('alias-glyphs.png')
})
