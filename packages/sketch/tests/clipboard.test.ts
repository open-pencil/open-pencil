import { describe, expect, test } from 'bun:test'

import { gzipSync, strToU8 } from 'fflate'
import { fromUint8Array, toUint8Array } from 'js-base64'

import {
  buildSketchGraph,
  MAX_UNPACKED_BYTES,
  readSketchClipboard,
  SketchFileError,
  sketchFontNames
} from '@open-pencil/sketch'
import { expectDefined } from '@open-pencil/test-support/assert'
import {
  bitmap,
  color,
  fill,
  frame,
  rectangle,
  sharedStyle,
  style,
  swatch,
  symbolInstance,
  symbolMaster,
  text,
  textStyle,
  font
} from '@open-pencil/test-support/sketch/archive'

/** What Sketch puts under its pasteboard type: the copied layers' JSON, gzip-compressed. */
const pasteboard = (payload: Record<string, unknown>) =>
  gzipSync(strToU8(JSON.stringify({ modelVersion: 182, ...payload })))

/** A one-pixel PNG. */
const PIXEL = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='
)

describe('readSketchClipboard', () => {
  test('reads copied layers with the symbols, styles, and swatches they use', () => {
    const card = style({ fills: [fill({ color: color(0.9, 0.9, 0.9) })] })
    const title = textStyle(font('Helvetica', 20))
    const contents = readSketchClipboard(
      pasteboard({
        layers: [
          rectangle({ name: 'Card', sharedStyleID: 'card', style: card }),
          symbolInstance('local', {}, { name: 'Local' }),
          symbolInstance('library', {}, { name: 'From library' })
        ],
        localSymbols: { local: symbolMaster('local', [rectangle()]) },
        foreignSymbols: {
          library: { _class: 'MSImmutableForeignSymbol', symbolMaster: symbolMaster('library', []) }
        },
        sharedStyles: [
          sharedStyle('card', 'Card', card),
          sharedStyle('title', 'Title', style({ textStyle: title }))
        ],
        sharedSwatches: [swatch('brand', 'Brand', color(0, 0.4, 1))]
      })
    )
    expect(contents.pages[0].layers.map((layer) => layer.name)).toEqual([
      'Card',
      'Local',
      'From library'
    ])
    expect(contents.librarySymbols.map((symbol) => symbol.symbolID)).toEqual(['local', 'library'])
    expect(contents.layerStyles.map((each) => each.name)).toEqual(['Card'])
    expect(contents.textStyles.map((each) => each.name)).toEqual(['Title'])
    const { graph } = buildSketchGraph(contents)
    const [, local, library] = graph.getChildren(graph.getPages()[0].id)
    expect([local.type, library.type]).toEqual(['INSTANCE', 'INSTANCE'])
  })

  test('lists the PostScript names its text, symbols, and text styles name faces by', () => {
    const contents = readSketchClipboard(
      pasteboard({
        layers: [
          text('Title', font('InterVariable-SemiBold', 20)),
          text('Body', font('InterVariable-SemiBold', 14)),
          symbolInstance('button', {}, { name: 'Button' })
        ],
        localSymbols: {
          button: symbolMaster('button', [text('Label', font('SFPro-Bold', 13))])
        },
        sharedStyles: [
          sharedStyle(
            'caption',
            'Caption',
            style({ textStyle: textStyle(font('Helvetica-Light', 11)) })
          )
        ]
      })
    )
    expect(sketchFontNames(contents).toSorted()).toEqual([
      'Helvetica-Light',
      'InterVariable-SemiBold',
      'SFPro-Bold'
    ])
  })

  test('puts the layers where they lay on the canvas they were copied from', () => {
    const contents = readSketchClipboard(
      pasteboard({
        layers: [
          rectangle({ name: 'a', frame: frame(10, 20, 40, 40) }),
          rectangle({ name: 'b', frame: frame(60, 30, 40, 40) })
        ],
        absolutePosition: { _class: 'NSValue', type: 'point', value: '{300, 200}' }
      })
    )
    expect(contents.pages[0].layers.map(({ frame: box }) => [box.x, box.y])).toEqual([
      [300, 200],
      [350, 210]
    ])
  })

  test('reads an image the clipboard keeps inline', () => {
    const contents = readSketchClipboard(
      pasteboard({
        layers: [
          bitmap({
            image: {
              _class: 'MSJSONOriginalDataReference',
              _ref_class: 'MSImageData',
              _ref: 'images/pixel',
              data: { _data: fromUint8Array(PIXEL) },
              sha1: { _data: '' }
            }
          })
        ]
      })
    )
    const { graph } = buildSketchGraph(contents)
    const [image] = graph.getChildren(graph.getPages()[0].id)
    const hash = expectDefined(image.fills[0].imageHash)
    expect(graph.images.get(hash)).toEqual(PIXEL)
  })

  test('refuses what is not Sketch’s pasteboard, and a copy that unpacks past the limit', () => {
    expect(() => readSketchClipboard(strToU8('{"layers":[]}'))).toThrow(SketchFileError)
    const huge = pasteboard({ layers: [] })
    new DataView(huge.buffer).setUint32(huge.byteLength - 4, MAX_UNPACKED_BYTES + 1, true)
    expect(() => readSketchClipboard(huge)).toThrow('unpack to more than 1 GB')
  })
})
