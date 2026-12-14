import { expect, test } from 'bun:test'

import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'

import { canvas, graphOf, guid, layer } from './fixture'

const hug = {
  stackMode: 'HORIZONTAL',
  stackPrimarySizing: 'RESIZE_TO_FIT',
  stackCounterSizing: 'RESIZE_TO_FIT'
}
const size = { x: 8, y: 16 }
const root = { ...hug, frameMaskDisabled: true, size: { x: 16, y: 16 } }
const flag = { boolValue: true }
const bool = { dataType: 'BOOLEAN', resolvedDataType: 'BOOLEAN', value: flag }
const text = (characters: string) => ({
  dataType: 'TEXT_DATA',
  resolvedDataType: 'TEXT_DATA',
  value: { textDataValue: { characters } }
})
const path = (id: number) => ({ guids: [guid(id)] })
const outline = {
  bytes: encodePathCommandsBlob([
    { type: 'M', x: 0, y: 0 },
    { type: 'L', x: 0.25, y: 0.75 },
    { type: 'L', x: 0.5, y: 0 },
    { type: 'Z' }
  ])
}
const glyph = {
  firstCharacter: 0,
  blobIndex: 0,
  position: { x: 0, y: 15 },
  advance: 0.5,
  fontSize: 16
}
function leading(extra: RuntimeMessage[] = [], recover = true) {
  return graphOf(
    [
      canvas,
      layer(2, 'FRAME', 1, {
        isStateGroup: true,
        componentPropDef: [
          { id: guid(11), type: 'BOOL', name: 'Icon', initialValue: flag, varValue: bool },
          {
            id: guid(12),
            type: 'TEXT',
            name: 'Caption',
            initialValue: { textValue: { characters: 'A' } },
            varValue: text('A')
          },
          ...extra
        ]
      }),
      layer(3, 'SYMBOL', 2, {
        ...root,
        componentPropDef: [
          { id: guid(13), parentPropDefId: guid(11) },
          { id: guid(14), parentPropDefId: guid(12) }
        ]
      }),
      layer(4, 'INSTANCE', 3, {
        size,
        symbolData: { symbolID: guid(7) },
        componentPropRef: [{ defID: guid(13), componentPropNodeField: 'VISIBLE' }]
      }),
      layer(
        5,
        'FRAME',
        3,
        { ...hug, size, transform: { m00: 1, m01: 0, m02: 8, m10: 0, m11: 1, m12: 0 } },
        'z'
      ),
      layer(6, 'TEXT', 5, {
        size,
        fontName: { family: 'Inter', style: 'Regular' },
        fontSize: 16,
        textAutoResize: 'WIDTH_AND_HEIGHT',
        textData: { characters: 'A' },
        componentPropRef: [{ defID: guid(14), componentPropNodeField: 'TEXT_DATA' }]
      }),
      layer(7, 'SYMBOL', 1, { size }),
      layer(8, 'BOOLEAN_OPERATION', 7, { size }),
      layer(9, 'VECTOR', 8, { size }),
      layer(10, 'INSTANCE', 1, {
        ...root,
        name: 'Copy',
        symbolData: {
          symbolID: guid(3),
          symbolOverrides: [{ guidPath: path(3), size: root.size, name: 'Copy' }]
        },
        componentPropAssignment: [
          { defID: guid(13), value: flag, varValue: bool },
          { defID: guid(14), value: { textValue: { characters: 'B' } }, varValue: text('B') }
        ],
        derivedSymbolData: [
          { guidPath: path(5), size },
          {
            guidPath: path(6),
            size,
            textData: { characters: 'B', layoutSize: size, glyphs: [glyph] }
          }
        ]
      })
    ],
    [outline],
    { recovery: { hugLabels: recover } }
  )
}

test('a linked leading label restores its set, aliases, and both references', () => {
  const { graph, nodeIds, diagnostics } = leading()
  const node = (id: number) => graph.getNode(nodeIds.get(`0:${id}`) ?? '')
  const [icon, caption] = node(2)?.componentPropertyDefinitions ?? []
  expect(node(10)?.type).toBe('INSTANCE')
  expect(node(10)?.componentPropertyAssignments).toEqual({ [icon.id]: 'true', [caption.id]: 'B' })
  expect(node(4)?.componentPropertyReferences).toEqual([{ field: 'VISIBLE', propertyId: icon.id }])
  expect(node(6)?.componentPropertyReferences).toEqual([{ field: 'TEXT', propertyId: caption.id }])
  expect(diagnostics).toContainEqual({
    kind: 'instance-materialized-as-frame',
    count: 1,
    examples: ['0:4']
  })
  expect(diagnostics.some((item) => item.kind === 'component-properties')).toBe(false)
})

test('omitted variant axes and unrecovered sources retain their property diagnostics', () => {
  const axis = {
    id: guid(15),
    type: 'VARIANT',
    name: 'Size',
    preferredValues: {},
    varValue: { value: { textValue: '' }, dataType: 'STRING', resolvedDataType: 'STRING' }
  }
  expect(leading([axis]).diagnostics).toContainEqual({
    kind: 'component-properties',
    count: 1,
    examples: ['0:2']
  })
  expect(leading([], false).diagnostics).toContainEqual({
    kind: 'component-properties',
    count: 4,
    examples: ['0:2', '0:3', '0:4', '0:6']
  })
})
