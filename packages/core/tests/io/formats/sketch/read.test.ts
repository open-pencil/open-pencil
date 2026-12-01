import { describe, expect, test } from 'bun:test'

import { strToU8, zipSync } from 'fflate'

import { IORegistry, sketchFormat } from '@open-pencil/core/io'
import { expectDefined } from '@open-pencil/test-support/assert'
import { repoPath } from '@open-pencil/test-support/paths'

const io = new IORegistry([sketchFormat])

const textLayer = {
  _class: 'text',
  do_objectID: 'text',
  name: 'Hello',
  frame: { _class: 'rect', x: 0, y: 0, width: 100, height: 20 },
  booleanOperation: -1,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  isLocked: false,
  isVisible: true,
  nameIsFixed: true,
  rotation: 0,
  shouldBreakMaskChain: false,
  textBehaviour: 0,
  attributedString: {
    _class: 'attributedString',
    string: 'Hello',
    attributes: [
      {
        _class: 'stringAttribute',
        location: 0,
        length: 5,
        attributes: {
          MSAttributedStringFontAttribute: {
            _class: 'fontDescriptor',
            attributes: { name: 'Inter-SemiBold', size: 16 }
          }
        }
      }
    ]
  }
}

/** A `.sketch` file whose one text layer names a font the file embeds. */
async function sketchFile() {
  const font = new Uint8Array(
    await Bun.file(repoPath('packages/core/assets/Inter-SemiBold.ttf')).arrayBuffer()
  )
  const page = {
    _class: 'page',
    do_objectID: 'page',
    name: 'Page 1',
    frame: { _class: 'rect', x: 0, y: 0, width: 0, height: 0 },
    layers: [textLayer]
  }
  return zipSync({
    'meta.json': strToU8(JSON.stringify({ version: 182, appVersion: '2025.3' })),
    'document.json': strToU8(
      JSON.stringify({
        _class: 'document',
        colorSpace: 1,
        fontReferences: [
          {
            _class: 'fontReference',
            fontFamilyName: 'Inter Embedded',
            postscriptNames: ['Inter-SemiBold'],
            fontData: {
              _class: 'MSJSONFileReference',
              _ref_class: 'MSFontData',
              _ref: 'fonts/inter'
            }
          }
        ],
        pages: [
          { _class: 'MSJSONFileReference', _ref_class: 'MSImmutablePage', _ref: 'pages/page' }
        ]
      })
    ),
    'pages/page.json': strToU8(JSON.stringify(page)),
    'fonts/inter': font
  })
}

describe('sketchFormat', () => {
  test('reads files named .sketch', () => {
    expect(io.findReader('Design.sketch')?.id).toBe('sketch')
  })

  test('sets text in an embedded font by the family and style its file names itself with', async () => {
    const { graph, sourceFormat } = await io.readDocument({
      name: 'Design.sketch',
      data: await sketchFile()
    })
    expect(sourceFormat).toBe('sketch')
    const text = expectDefined([...graph.getAllNodes()].find((node) => node.type === 'TEXT'))
    expect(text).toMatchObject({ fontFamily: 'Inter', fontStyle: 'SemiBold', fontWeight: 600 })
  })

  test('names what is wrong with a file it cannot read', async () => {
    await expect(
      io.readDocument({ name: 'Old.sketch', data: strToU8('SQLite format 3') })
    ).rejects.toThrow('This is not a .sketch file from Sketch 43 or later')
  })
})
