import { expect, test } from 'bun:test'

import { authoredLabel } from '#pixso/scene/plain-label.ts'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'

function labelPlacement() {
  const size = { x: 30, y: 20 }
  const transform = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
  const master = {
    type: 'SYMBOL',
    guid: { sessionID: 1, localID: 1 },
    size,
    transform,
    name: 'Label',
    frameMaskDisabled: true
  }
  const fontName = { family: 'Inter', style: 'Regular', postscript: 'Inter-Regular' }
  const fontMetaData = [{ key: fontName }]
  const source = {
    type: 'TEXT',
    guid: { sessionID: 1, localID: 2 },
    size,
    transform,
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE',
    textAutoResize: 'HEIGHT',
    fontName,
    fontSize: 14,
    textData: { fontMetaData }
  }
  const plain = {
    styleOverrideTable: [],
    decorations: [],
    fallbackFonts: [],
    hyperlinkBoxes: [],
    placeHolders: [],
    glyphPoses: [],
    layoutVersion: 0,
    truncationStartIndex: -1,
    truncatedHeight: -1
  }
  const guidPath = { guids: [source.guid] }
  const placedSize = { x: 40, y: 20 }
  const cache = {
    guidPath,
    size: placedSize,
    textData: {
      ...plain,
      characterStyleIDs: [],
      paragraphStyle: [],
      layoutSize: placedSize,
      fontMetaData,
      baselines: [{ firstCharacter: 0, endCharacter: 1 }],
      glyphs: [
        { firstCharacter: 0, fontSize: 14, styleID: 0, blobIndex: 0, position: { x: 0, y: 0 } }
      ]
    }
  }
  const raw: RuntimeMessage = {
    ...master,
    type: 'INSTANCE',
    guid: { sessionID: 1, localID: 3 },
    size: placedSize,
    symbolData: {
      symbolID: master.guid,
      symbolOverrides: [
        {
          guidPath,
          textData: {
            ...plain,
            characters: 'B',
            characterStyleIDs: [0],
            layoutSize: { x: 0, y: 0 },
            glyphs: [],
            baselines: [],
            fontMetaData: [],
            paragraphStyle: [
              {
                listType: 'PLAIN',
                indentationLevel: 0,
                listStartOffset: 0,
                isFirstLineOfList: false,
                sourceDirectionality: 'AUTO',
                directionality: 'AUTO'
              }
            ]
          }
        },
        { guidPath: { guids: [master.guid] }, size: placedSize }
      ]
    },
    derivedSymbolData: [cache]
  }
  return { raw, master, source, cache }
}

test('admits a plain string edit with an occurrence-owned run at the placed width', () => {
  const { raw, master, source } = labelPlacement()
  expect(authoredLabel(raw, master, source)).toEqual({
    text: 'B',
    width: 40,
    height: 20,
    glyphs: 1
  })
})

test('rejects a run whose layout size does not match the placement', () => {
  const { raw, master, source, cache } = labelPlacement()
  cache.textData.layoutSize = master.size
  expect(authoredLabel(raw, master, source)).toBeUndefined()
})
