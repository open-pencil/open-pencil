import { describe, expect, test } from 'bun:test'

import type { SketchLayerOf } from '@open-pencil/sketch'

import { color, fill, font, readLayers, style, swatch, text } from './helpers/archive'

const references = [
  {
    _class: 'fontReference',
    fontFamilyName: 'SF Pro',
    postscriptNames: ['SFPro-SemiboldItalic', 'SFPro-Regular']
  },
  { _class: 'fontReference', fontFamilyName: 'Avenir Next', postscriptNames: ['AvenirNext-Bold'] }
]

function readText(
  layer: SketchLayerOf<'text'>,
  fonts = new Map<string, { family: string; style: string }>()
) {
  const [node] = readLayers([layer], { fontReferences: references }, { fonts }).children
  return node
}

describe('fonts', () => {
  test('takes a face the host knows by its PostScript name as the host names it', () => {
    const node = readText(
      text('A', font('SFPro-SemiboldItalic', 12)),
      new Map([['SFPro-SemiboldItalic', { family: 'SF Pro', style: 'Semibold Italic' }]])
    )
    expect(node).toMatchObject({
      fontFamily: 'SF Pro',
      fontStyle: 'Semibold Italic',
      fontWeight: 600,
      italic: true
    })
  })

  test('names a face from the document’s font references and the style its PostScript name gives', () => {
    expect(readText(text('A', font('SFPro-SemiboldItalic', 12)))).toMatchObject({
      fontFamily: 'SF Pro',
      fontStyle: null,
      fontWeight: 600,
      italic: true
    })
  })

  test('reads no style from a PostScript name that does not start with its family’s name', () => {
    const references = [
      { _class: 'fontReference', fontFamilyName: 'Avenir', postscriptNames: ['AvenirNext-Bold'] }
    ]
    const [node] = readLayers([text('A', font('AvenirNext-Bold', 12))], {
      fontReferences: references
    }).children
    expect(node).toMatchObject({ fontFamily: 'Avenir', fontWeight: 400, italic: false })
  })

  test('keeps a PostScript name no reference names, which draws as a missing font', () => {
    expect(readText(text('A', font('Unknown-Face', 12)))).toMatchObject({
      fontFamily: 'Unknown-Face'
    })
  })
})

describe('text colour variables', () => {
  const blue = color(0, 0.4, 1)
  const run = (location: number, swatchID?: string) => ({
    location,
    length: 2,
    attributes: font('SFPro-Regular', 12, {
      MSAttributedStringColorAttribute: swatchID ? { ...blue, swatchID } : blue
    })
  })
  const readRuns = (...runs: ReturnType<typeof run>[]) =>
    readLayers([text('aabbcc', runs)], {
      swatches: [swatch('brand', 'Brand', blue), swatch('link', 'Link', blue)]
    })

  test('binds each run’s colour to its own swatch, even where swatches share a colour', () => {
    const { graph, children } = readRuns(run(0, 'brand'), run(2, 'link'), run(4, 'brand'))
    const [node] = children
    const variable = (id: string | undefined) => graph.variables.get(id ?? '')?.name
    expect(variable(node.boundVariables['fills/0/color'])).toBe('Brand')
    expect(node.styleRuns).toHaveLength(1)
    expect(node.styleRuns[0].start).toBe(2)
    expect(variable(node.styleRuns[0].style.boundVariables?.['fills/0/color'])).toBe('Link')
  })

  test('drops the swatch of a layer fill that is off when the runs’ colour paints the text', () => {
    const off = fill({ isEnabled: false, color: { ...blue, swatchID: 'brand' } })
    const [node] = readLayers([text('aa', [run(0)], { style: style({ fills: [off] }) })], {
      swatches: [swatch('brand', 'Brand', blue)]
    }).children
    expect(node.fills).toHaveLength(1)
    expect(node.boundVariables['fills/0/color']).toBeUndefined()
  })

  test('keeps a run of a plain colour apart from the text’s bound colour', () => {
    const [node] = readRuns(run(0, 'brand'), run(2)).children
    expect(node.styleRuns).toEqual([
      { start: 2, length: 2, style: { fills: [expect.objectContaining({ type: 'SOLID' })] } }
    ])
  })
})

describe('text', () => {
  test('reads the first run as the layer’s style and later runs as what they change', () => {
    const node = readText(
      text('Hello world', [
        { location: 0, length: 6, attributes: font('SFPro-Regular', 16, { kerning: 0.5 }) },
        {
          location: 6,
          length: 5,
          attributes: font('SFPro-Regular', 16, {
            kerning: 0.5,
            MSAttributedStringColorAttribute: color(1, 0, 0, 0.5),
            underlineStyle: 1
          })
        }
      ])
    )
    expect(node).toMatchObject({
      text: 'Hello world',
      fontSize: 16,
      letterSpacing: { value: 0.5, unit: 'PIXELS' },
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
    })
    expect(node.styleRuns).toEqual([
      {
        start: 6,
        length: 5,
        style: {
          textDecoration: 'UNDERLINE',
          fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 0.5, visible: true }]
        }
      }
    ])
  })

  test('reads alignment, line height, case, and how the box follows the text', () => {
    const node = readText(
      text(
        'A',
        font('SFPro-Regular', 20, {
          paragraphStyle: {
            _class: 'paragraphStyle',
            alignment: 2,
            maximumLineHeight: 30,
            paragraphSpacing: 4
          },
          MSAttributedStringTextTransformAttribute: 1,
          textStyleVerticalAlignmentKey: 1
        }),
        { textBehaviour: 1 }
      )
    )
    expect(node).toMatchObject({
      textAlignHorizontal: 'CENTER',
      textAlignVertical: 'CENTER',
      lineHeight: { value: 30, unit: 'PIXELS' },
      paragraphSpacing: 4,
      textCase: 'UPPER',
      textAutoResize: 'HEIGHT'
    })
  })

  test('reads how a 2025 text box follows its text from which axes fit it', () => {
    // As `sketchtool migrate` rewrites text behaviours 0, 1 and 2 to format 182.
    const sized = (horizontalSizing: number, verticalSizing: number) =>
      text('A', font('SFPro-Regular', 12), {
        textBehaviour: undefined,
        horizontalSizing,
        verticalSizing
      })
    const { children } = readLayers([sized(1, 1), sized(0, 1), sized(0, 0)])
    expect(children.map((node) => node.textAutoResize)).toEqual([
      'WIDTH_AND_HEIGHT',
      'HEIGHT',
      'NONE'
    ])
  })

  test('paints its text with the layer’s fills over the runs’ colours', () => {
    const node = readText(
      text('A', font('SFPro-Regular', 12), {
        style: style({ fills: [fill({ color: color(0, 1, 0) })] })
      })
    )
    expect(node.fills).toEqual([
      {
        type: 'SOLID',
        color: { r: 0, g: 1, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        blendMode: 'NORMAL'
      }
    ])
  })
})
