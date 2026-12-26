import { describe, expect, spyOn, test } from 'bun:test'

import {
  buildNodeDerivedTextData,
  convertFigmaDerivedTextGlyphs,
  type DerivedTextBuildContext,
  FigBlobTable,
  nodeChangeToProps,
  type ShapedText,
  type TextDecorationRecord
} from '#fig/node-change/index'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

const SQUARE = [
  { type: 'M', x: 0, y: 0 },
  { type: 'L', x: 8, y: 0 },
  { type: 'L', x: 8, y: -8 },
  { type: 'Z' }
]

function textNode(props: Partial<SceneNode> = {}): SceneNode {
  const graph = new SceneGraph()
  return graph.createNode('TEXT', graph.getPages()[0].id, {
    text: 'Ab c',
    width: 20,
    height: 32,
    fontSize: 16,
    ...props
  })
}

function context(
  shaped: ShapedText | null,
  decorations: TextDecorationRecord[] = []
): DerivedTextBuildContext {
  return {
    digestMap: new Map(),
    blobs: new FigBlobTable(),
    shapeText: () => shaped,
    textDecorations: () => decorations
  }
}

function twoLines(commands: ShapedText['glyphs'][number]['commands']): ShapedText {
  return {
    glyphs: [
      { commands, x: 0, y: 12, fontSize: 16, firstCharacter: 0, advance: 8 },
      { commands, x: 8, y: 12, fontSize: 16, firstCharacter: 1, advance: 8 },
      { commands: commands && [], x: 16, y: 12, fontSize: 16, firstCharacter: 2, advance: 4 },
      { commands, x: 0, y: 28, fontSize: 16, firstCharacter: 3, advance: 8 }
    ],
    baselines: [
      {
        firstCharacter: 0,
        endCharacter: 3,
        position: { x: 0, y: 12 },
        width: 20,
        lineY: 0,
        lineHeight: 16,
        lineAscent: 12
      },
      {
        firstCharacter: 3,
        endCharacter: 4,
        position: { x: 0, y: 28 },
        width: 8,
        lineY: 16,
        lineHeight: 16,
        lineAscent: 12
      }
    ],
    logicalIndexToCharacterOffsetMap: [0, 8, 16, 0]
  }
}

describe('derived text writer', () => {
  test('writes shaped lines with em advances and deduplicated outlines', () => {
    const writer = context(twoLines(SQUARE))
    const data = expectDefined(buildNodeDerivedTextData(textNode(), writer), 'derived text')
    const glyphs = expectDefined(data.glyphs, 'glyphs')

    expect(data.baselines).toHaveLength(2)
    expect(glyphs.map((glyph) => glyph.position.y)).toEqual([12, 12, 12, 28])
    expect(glyphs[0].advance).toBe(0.5)
    expect(data.logicalIndexToCharacterOffsetMap).toEqual([0, 8, 16, 0])
    expect(glyphs[0].commandsBlob).toBe(glyphs[1].commandsBlob)
    // Figma writes whitespace as a lone close command.
    expect([...writer.blobs.blobs[expectDefined(glyphs[2].commandsBlob, 'space blob')]]).toEqual([
      0
    ])
    expect(writer.blobs.blobs).toHaveLength(2)
  })

  test('writes no derived text when the shaper has no outlines', () => {
    const writer = context(twoLines(null))

    expect(buildNodeDerivedTextData(textNode(), writer)).toBeUndefined()
    expect(writer.blobs.blobs).toHaveLength(0)
  })

  test('writes no derived text when any shaped glyph has no outline', () => {
    // Figma draws baselines without outlines as blank text, whether the glyphs lack outlines or
    // are left out; without derivedTextData it lays the text out itself.
    const shaped = twoLines(SQUARE)
    shaped.glyphs[1] = { ...shaped.glyphs[1], commands: null }
    const writer = context(shaped)

    expect(buildNodeDerivedTextData(textNode(), writer)).toBeUndefined()
    expect(writer.blobs.blobs).toHaveLength(0)
  })

  test('writes decorations by the style of the characters they decorate', () => {
    // Figma draws saved text's underlines and strikethroughs from these rects only.
    const node = textNode({
      textDecoration: 'UNDERLINE',
      styleRuns: [{ start: 3, length: 1, style: { textDecoration: 'STRIKETHROUGH' } }]
    })
    const rect = { x: 0, y: 14, width: 16, height: 1 }
    const writer = context(twoLines(SQUARE), [
      { firstCharacter: 0, ...rect },
      { firstCharacter: 3, ...rect, y: 22 }
    ])
    const data = expectDefined(buildNodeDerivedTextData(node, writer), 'derived text')

    expect(data.decorations).toEqual([
      { rects: [{ x: 0, y: 14, w: 16, h: 1 }], styleID: 0 },
      { rects: [{ x: 0, y: 22, w: 16, h: 1 }], styleID: 1 }
    ])
  })

  test('writes no glyphs for text that could not be shaped', () => {
    const data = expectDefined(buildNodeDerivedTextData(textNode(), context(null)), 'derived')

    expect(data.glyphs).toEqual([])
    expect(data.baselines).toEqual([])
    expect(data.layoutSize).toEqual({ x: 20, y: 32 })
  })

  test('writes no glyphs, rather than failing, when the shaper throws', () => {
    const writer = context(null)
    writer.shapeText = () => {
      throw new Error('shaper failed')
    }
    const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const data = expectDefined(buildNodeDerivedTextData(textNode(), writer), 'derived text')

      expect(data.glyphs).toEqual([])
      expect(warn).toHaveBeenCalledTimes(1)
    } finally {
      warn.mockRestore()
    }
  })

  test('keeps saved glyphs on the lines they were placed on', () => {
    const blob = new Uint8Array([0])
    const node = textNode({
      derivedTextGlyphs: [
        { commandsBlob: blob, x: 0, y: 12, fontSize: 16, firstCharacter: 0 },
        { commandsBlob: blob, x: 8, y: 12, fontSize: 16, firstCharacter: 1 },
        { commandsBlob: blob, x: 2, y: 28, fontSize: 16, firstCharacter: 3 }
      ]
    })
    const data = expectDefined(buildNodeDerivedTextData(node, context(null)), 'derived text')

    expect(data.baselines?.map((line) => [line.firstCharacter, line.endCharacter])).toEqual([
      [0, 3],
      [3, 4]
    ])
    expect(data.baselines?.[1].position).toEqual({ x: 2, y: 28 })
    expect(data.logicalIndexToCharacterOffsetMap).toEqual([0, 8, 0, 0])
    expect(data.glyphs?.map((glyph) => glyph.advance)).toEqual([0.5, 0, 0])
  })

  test('keeps list markers without characters, also for empty items', () => {
    const blob = new Uint8Array([0])
    const item = { listType: 'UNORDERED' as const, indentation: 1 }
    const marker = (y: number) => ({ commandsBlob: blob, x: 7.5, y, fontSize: 16, advance: 9 })
    // "A", an empty item, then "B": the empty item shows only its marker.
    const node = textNode({
      text: 'A\n\nB',
      textParagraphs: [item, item, item],
      derivedTextGlyphs: [
        marker(12),
        { commandsBlob: blob, x: 24, y: 12, fontSize: 16, firstCharacter: 0 },
        marker(28),
        marker(44),
        { commandsBlob: blob, x: 24, y: 44, fontSize: 16, firstCharacter: 3 }
      ]
    })
    const data = expectDefined(buildNodeDerivedTextData(node, context(null)), 'derived text')

    expect(data.glyphs?.map((glyph) => glyph.firstCharacter)).toEqual([
      undefined,
      0,
      undefined,
      undefined,
      3
    ])
    expect(data.baselines?.map((line) => [line.firstCharacter, line.endCharacter])).toEqual([
      [0, 2],
      [2, 3],
      [3, 4]
    ])
    expect(data.baselines?.[0].position.x).toBe(24)

    const onlyMarkers = textNode({
      text: '\n',
      textParagraphs: [item, item],
      derivedTextGlyphs: [marker(12), marker(28)]
    })
    const markers = expectDefined(buildNodeDerivedTextData(onlyMarkers, context(null)), 'markers')
    expect(markers.glyphs?.map((glyph) => glyph.firstCharacter)).toEqual([undefined, undefined])
  })

  test('names font styles as Figma does', () => {
    const data = buildNodeDerivedTextData(
      textNode({ fontFamily: 'Inter', fontWeight: 600 }),
      context(null)
    )

    expect(data?.fontMetaData?.[0].key.style).toBe('Semi Bold')
  })
})

type DerivedTextData = NonNullable<NodeChange['derivedTextData']>

function earlierOpenPencilData(characters: string, lineHeight: number): DerivedTextData {
  return {
    baselines: [
      {
        firstCharacter: 0,
        endCharacter: characters.length - 1,
        position: { x: 0, y: lineHeight },
        width: 230,
        lineHeight,
        lineAscent: lineHeight - 2.6
      }
    ],
    glyphs: Array.from(characters, (_, index) => ({
      commandsBlob: 0,
      position: { x: index * 7, y: lineHeight },
      fontSize: 13,
      firstCharacter: index,
      advance: 7,
      rotation: 0
    })),
    logicalIndexToCharacterOffsetMap: Array.from(
      { length: characters.length + 1 },
      (_, index) => index * 7
    )
  }
}

describe('derived text reader', () => {
  const blobs = [new Uint8Array([0])]

  test('keeps explicit native direction when saving imported Arabic glyphs', () => {
    const characters = '\u0645\u0631\u062d\u0628\u0627'
    const data = earlierOpenPencilData(characters, 16)
    data.logicalIndexToCharacterOffsetMap = data.logicalIndexToCharacterOffsetMap?.slice(0, -1)
    data.derivedLines = [{ directionality: 'LTR' }]
    const props = nodeChangeToProps(
      {
        type: 'TEXT',
        textData: { characters, lines: [{ sourceDirectionality: 'LTR' }] },
        derivedTextData: data
      },
      blobs
    )
    const node = textNode(props)
    expect(node.derivedTextGlyphs?.length).toBe(characters.length)
    expect(node.textDirection).toBe('LTR')
    const saved = expectDefined(buildNodeDerivedTextData(node, context(null)), 'derived text')
    expect(saved.derivedLines).toEqual([{ directionality: 'LTR' }])
    expect(saved.glyphs?.length).toBe(characters.length)
  })

  test('uses native direction only when all paragraphs agree, and prefers plugin data', () => {
    const read = (directions: string[], pluginDirection?: string) =>
      nodeChangeToProps(
        {
          type: 'TEXT',
          textData: {
            characters: directions.map(() => 'x').join('\n'),
            lines: directions.map((sourceDirectionality) => ({ sourceDirectionality }))
          },
          pluginData: pluginDirection
            ? [{ pluginID: 'open-pencil', key: 'textDirection', value: pluginDirection }]
            : undefined
        },
        []
      ).textDirection
    expect(read(['RTL', 'RTL'])).toBe('RTL')
    expect(read(['LTR', 'RTL'])).toBe('AUTO')
    expect(read(['RTL', 'AUTO'])).toBe('AUTO')
    expect(read(['INVALID'])).toBe('AUTO')
    expect(read([])).toBe('AUTO')
    expect(read(['LTR'], 'RTL')).toBe('RTL')
    expect(read(['LTR'], 'AUTO')).toBe('AUTO')
  })

  test('leaves out the glyphs Figma hides past the ellipsis of truncated text', () => {
    // Figma lays truncated text out whole and puts an ellipsis, with no character, where it is
    // cut; the glyphs after it, from `truncationStartIndex`, are not drawn.
    const characters = 'Long label'
    const data = earlierOpenPencilData(characters, 16)
    data.logicalIndexToCharacterOffsetMap = data.logicalIndexToCharacterOffsetMap?.slice(0, -1)
    const glyphs = data.glyphs ?? []
    glyphs.splice(4, 0, { ...glyphs[4], firstCharacter: undefined })
    data.truncationStartIndex = 5

    const read = convertFigmaDerivedTextGlyphs(data, blobs, characters)
    expect(read.map((glyph) => glyph.firstCharacter)).toEqual([0, 1, 2, 3, undefined])
  })

  test("keeps a glyph's own advance through reading and saving", () => {
    const characters = 'Table item'
    const data = earlierOpenPencilData(characters, 16)
    // One offset per character, as Figma writes, so the reader keeps the glyphs.
    data.logicalIndexToCharacterOffsetMap = data.logicalIndexToCharacterOffsetMap?.slice(0, -1)
    for (const glyph of data.glyphs ?? []) glyph.advance = 0.5

    const glyphs = convertFigmaDerivedTextGlyphs(data, blobs, characters)
    expect(glyphs.at(-1)?.advance).toBe(6.5)
    const saved = expectDefined(
      buildNodeDerivedTextData(
        textNode({ text: characters, derivedTextGlyphs: glyphs }),
        context(null)
      ),
      'derived text'
    )
    expect(saved.glyphs?.at(-1)?.advance).toBe(0.5)
  })

  test('drops one-line glyphs an earlier OpenPencil wrote without shaping (#914)', () => {
    const characters = 'A sentence long enough that it has to wrap onto a second line.'

    expect(
      convertFigmaDerivedTextGlyphs(earlierOpenPencilData(characters, 16), blobs, characters)
    ).toEqual([])
  })

  test('keeps Figma glyphs, whose offset map has one entry per character', () => {
    const characters = 'Table item'
    const data = earlierOpenPencilData(characters, 16)
    data.logicalIndexToCharacterOffsetMap = data.logicalIndexToCharacterOffsetMap?.slice(0, -1)

    expect(convertFigmaDerivedTextGlyphs(data, blobs, characters)).toHaveLength(characters.length)
  })

  test('keeps Figma glyphs an earlier OpenPencil carried over', () => {
    const characters = 'Table item'
    const data = earlierOpenPencilData(characters, 20)
    for (const glyph of data.glyphs ?? []) glyph.position.y = 15.09

    expect(convertFigmaDerivedTextGlyphs(data, blobs, characters)).toHaveLength(characters.length)
  })

  test('drops glyphs when any of them has no outline', () => {
    const characters = 'Hi'
    const data: DerivedTextData = {
      glyphs: [
        {
          commandsBlob: 0,
          position: { x: 0, y: 12 },
          fontSize: 16,
          firstCharacter: 0,
          advance: 0.5
        },
        { position: { x: 8, y: 12 }, fontSize: 16, firstCharacter: 1, advance: 0.5 }
      ],
      logicalIndexToCharacterOffsetMap: [0, 8]
    }

    expect(convertFigmaDerivedTextGlyphs(data, blobs, characters)).toEqual([])
  })
  /**
   * Figma saves an emoji as a placeholder square with the emoji's code points, measured in
   * Figma desktop, and draws the emoji over the square; without the code points it draws the
   * square, so they survive reading and saving.
   */
  test("keeps an emoji glyph's code points and image set through reading and saving", () => {
    const characters = 'H🖥️👍🏽'
    const data: DerivedTextData = {
      glyphs: [
        {
          commandsBlob: 0,
          position: { x: 0, y: 97 },
          fontSize: 100,
          firstCharacter: 0,
          advance: 0.74
        },
        {
          commandsBlob: 0,
          position: { x: 74, y: 97 },
          fontSize: 100,
          firstCharacter: 1,
          advance: 1,
          emojiCodePoints: [0x1f5a5, 0xfe0f]
        },
        {
          commandsBlob: 0,
          position: { x: 174, y: 97 },
          fontSize: 100,
          firstCharacter: 4,
          advance: 1,
          emojiCodePoints: [0x1f44d, 0x1f3fd],
          emojiImageSet: 'NOTO'
        }
      ],
      logicalIndexToCharacterOffsetMap: [0, 74, 74, 74, 174, 174, 174, 174]
    }

    const glyphs = convertFigmaDerivedTextGlyphs(data, blobs, characters)
    expect(glyphs.map((glyph) => glyph.emojiCodePoints)).toEqual([
      undefined,
      [0x1f5a5, 0xfe0f],
      [0x1f44d, 0x1f3fd]
    ])
    expect(glyphs.map((glyph) => glyph.emojiImageSet)).toEqual([undefined, undefined, 'NOTO'])
    const saved = expectDefined(
      buildNodeDerivedTextData(
        textNode({ text: characters, derivedTextGlyphs: glyphs }),
        context(null)
      ),
      'derived text'
    )
    expect(saved.glyphs?.map((glyph) => glyph.emojiCodePoints)).toEqual([
      undefined,
      [0x1f5a5, 0xfe0f],
      [0x1f44d, 0x1f3fd]
    ])
    expect(saved.glyphs?.map((glyph) => glyph.emojiImageSet)).toEqual([
      undefined,
      undefined,
      'NOTO'
    ])
  })
})
