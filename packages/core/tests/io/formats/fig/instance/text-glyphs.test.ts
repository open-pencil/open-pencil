import { expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { materializeDocument, parseFigBuffer } from '@open-pencil/fig'
import { interpretInstance } from '@open-pencil/fig/instance-overrides'
import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'

test('a full save keeps the outlines and placement of an instance text override until edited', async () => {
  await initCodec()
  const parent = (id: number, position = '!') => ({ guid: guid(id), position })
  const guidPath = { guids: [guid(3)] }
  const textData = { characters: 'აბ!' }
  const symbolData = { symbolID: guid(2), symbolOverrides: [{ guidPath, textData }] }
  const spacedSymbolData = {
    symbolID: guid(2),
    symbolOverrides: [{ guidPath, letterSpacing: { value: 1, units: 'PIXELS' } }]
  }
  const size = { x: 100, y: 24 }
  const wide = { x: 180, y: 24 }
  const style = {
    size,
    fontSize: 18,
    fontName: { family: 'Noto Sans', style: 'Medium', postscript: '' }
  }
  const outline = encodePathCommandsBlob([
    { type: 'M', x: 0, y: 0 },
    { type: 'L', x: 0.5, y: 0 },
    { type: 'L', x: 0, y: -1 },
    { type: 'Z' }
  ])
  const glyphs = Array.from(textData.characters, (_, firstCharacter) => ({
    firstCharacter,
    position: { x: firstCharacter * 9, y: 15 },
    fontSize: 18,
    commandsBlob: 0,
    advance: 0.5
  }))
  const derivedTextData = { layoutSize: size, glyphs }
  const shifted = glyphs.map((glyph) => ({
    ...glyph,
    position: { ...glyph.position, y: 20 }
  }))
  const { graph } = materializeDocument(
    [
      { guid: guid(0), type: 'DOCUMENT' },
      { guid: guid(1), type: 'CANVAS', parentIndex: parent(0) },
      { guid: guid(2), type: 'SYMBOL', parentIndex: parent(1), size },
      {
        guid: guid(3),
        type: 'TEXT',
        parentIndex: parent(2),
        ...style,
        textData: { characters: 'ABC' },
        derivedTextData
      },
      {
        guid: guid(4),
        type: 'INSTANCE',
        parentIndex: parent(1, '"'),
        size,
        symbolData,
        derivedSymbolData: [{ guidPath, size, derivedTextData }]
      },
      {
        guid: guid(5),
        type: 'TEXT',
        parentIndex: parent(1, '#'),
        ...style,
        textData,
        derivedTextData
      },
      {
        guid: guid(6),
        type: 'INSTANCE',
        parentIndex: parent(1, '$'),
        size,
        symbolData: { symbolID: guid(2) },
        derivedSymbolData: [
          { guidPath, size, derivedTextData: { layoutSize: size, glyphs: shifted } }
        ]
      },
      {
        guid: guid(7),
        type: 'INSTANCE',
        parentIndex: parent(1, '%'),
        size,
        symbolData: spacedSymbolData,
        derivedSymbolData: [{ guidPath, size, derivedTextData }]
      },
      {
        guid: guid(8),
        type: 'INSTANCE',
        parentIndex: parent(1, '&'),
        size: wide,
        symbolData: { symbolID: guid(2) },
        derivedSymbolData: [{ guidPath, size: wide, derivedTextData: { layoutSize: wide, glyphs } }]
      }
    ],
    [outline],
    { derivedBounds: true }
  )
  const copy = graph.getChildren('1:4')[0]
  const expected = glyphs.map(({ firstCharacter, position }) => ({
    firstCharacter,
    ...position,
    commandsBlob: outline
  }))
  expect(copy.derivedTextGlyphs).toMatchObject(expected)
  const placed = graph.getChildren('1:6')[0]
  expect(placed.derivedTextGlyphs?.[0].y).toBe(20)
  const bytes = (await exportFigFile(graph)).slice().buffer
  const restored = await parseFigFile(bytes)
  for (const id of ['1:5', copy.id]) {
    const node = expectDefined(restored.getNode(id))
    expect(node.text).toBe(textData.characters)
    expect(node.derivedTextGlyphs, id).toHaveLength(glyphs.length)
    expect(node.derivedTextGlyphs).toMatchObject(expected)
  }
  expect(restored.getChildren('1:6')[0].derivedTextGlyphs?.[0].y).toBe(20)
  const spaced = restored.getChildren('1:7')[0]
  expect(spaced.letterSpacing.value).toBe(1)
  expect(spaced.derivedTextGlyphs).toMatchObject(expected)
  const wider = interpretInstance(parseFigBuffer(bytes).nodeChanges, '1:8', { derivedBounds: true })
  expect(wider.children[0].properties.derivedTextData?.layoutSize).toEqual(wide)
  restored.updateNode(copy.id, { text: '' })
  recordInstanceOverride(restored, copy.id, ['text'])
  const edited = await exportFigFile(cloneSceneGraphForFigExport(restored))
  const reopened = await parseFigFile(edited.slice().buffer)
  const cleared = expectDefined(reopened.getNode(copy.id))
  expect(cleared.text).toBe('')
  expect(cleared.derivedTextGlyphs).toEqual([])
})
