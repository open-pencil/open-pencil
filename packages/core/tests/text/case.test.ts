import { describe, expect, test } from 'bun:test'

import type { StyleRun, TextCase } from '@open-pencil/scene-graph'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'

import { shownCharacters, shownText, shownTextSlice } from '#core/text/case'

function text(characters: string, styleRuns: StyleRun[], textCase: TextCase = 'ORIGINAL') {
  return createDefaultNode(() => 'text', 'TEXT', { text: characters, styleRuns, textCase })
}

describe('text case by range', () => {
  test('show each range in its own case and the rest in the text case', () => {
    const node = text('upper then lower', [{ start: 0, length: 5, style: { textCase: 'UPPER' } }])
    expect(shownText(node)).toBe('UPPER then lower')
    expect(shownTextSlice(node, 3, 8)).toBe('ER th')

    const cased = text(
      'LOUD AND quiet',
      [{ start: 9, length: 5, style: { textCase: 'LOWER' } }],
      'UPPER'
    )
    expect(shownText(cased)).toBe('LOUD AND quiet')
  })

  test('capitalize only words a title-cased range starts', () => {
    const node = text('midword and more', [
      { start: 3, length: 4, style: { textCase: 'TITLE' } },
      { start: 8, length: 8, style: { textCase: 'TITLE' } }
    ])
    expect(shownText(node)).toBe('midword And More')

    const marked = text('a\u0301bc de', [{ start: 1, length: 6, style: { textCase: 'TITLE' } }])
    expect(shownText(marked)).toBe('a\u0301bc De')
  })

  test('map every shown character back to the character it comes from', () => {
    const node = text('aß b', [{ start: 0, length: 2, style: { textCase: 'UPPER' } }])
    expect(shownText(node)).toBe('ASS b')
    expect(shownCharacters(node).map((shown) => shown.sourceIndex)).toEqual([0, 1, 1, 2, 3])
  })

  test('show each character as its whole word is cased, final sigma and astral letters too', () => {
    const greek = text('AΟΣ', [{ start: 0, length: 3, style: { textCase: 'TITLE' } }])
    expect(shownText(greek)).toBe('Aος')
    expect(
      shownCharacters(greek)
        .map((shown) => shown.character)
        .join('')
    ).toBe('Aος')

    const deseret = text('𐐨𐐨', [{ start: 0, length: 4, style: { textCase: 'TITLE' } }])
    expect(shownText(deseret)).toBe('𐐀𐐨')
    expect(shownCharacters(deseret).map((shown) => shown.sourceIndex)).toEqual([0, 2])
  })
})

describe('text case in the text language', () => {
  function inLanguage(characters: string, textCase: TextCase, textLanguage: string | null) {
    return createDefaultNode(() => 'text', 'TEXT', { text: characters, textCase, textLanguage })
  }

  test('case letters as the text language cases them', () => {
    expect(shownText(inLanguage('istanbul', 'UPPER', 'tr'))).toBe('İSTANBUL')
    expect(shownText(inLanguage('ISPARTA', 'LOWER', 'tr'))).toBe('ısparta')
    expect(shownText(inLanguage('izmir ılgın', 'TITLE', 'tr'))).toBe('İzmir Ilgın')
    expect(shownText(inLanguage('file', 'UPPER', 'en'))).toBe('FILE')
  })

  test('case a text without a language the same on every machine', () => {
    expect(shownText(inLanguage('file', 'UPPER', null))).toBe('FILE')
    expect(shownText(inLanguage('FILE', 'LOWER', null))).toBe('file')
    expect(shownText(inLanguage('straße', 'UPPER', null))).toBe('STRASSE')
  })

  test('case a range in its own language', () => {
    const node = createDefaultNode(() => 'text', 'TEXT', {
      text: 'file istanbul',
      textCase: 'UPPER',
      textLanguage: 'en',
      styleRuns: [{ start: 5, length: 8, style: { textLanguage: 'tr' } }]
    })
    expect(shownText(node)).toBe('FILE İSTANBUL')
    expect(shownTextSlice(node, 3, 7)).toBe('E İS')
  })

  test('cut a cased text anywhere and still show the letters its neighbors decide', () => {
    const sigma = text('ΟΔΟΣ', [{ start: 3, length: 1, style: { fontSize: 20 } }], 'LOWER')
    expect(shownText(sigma)).toBe('οδος')
    expect(shownTextSlice(sigma, 0, 3) + shownTextSlice(sigma, 3, 4)).toBe('οδος')

    const dotted = inLanguage('I\u0307stanbul', 'LOWER', 'tr')
    const characters = shownCharacters(dotted)
    expect(characters.map(({ character }) => character).join('')).toBe(shownText(dotted))
    expect(characters[0]).toEqual({ character: 'i', sourceIndex: 0 })
    expect(shownTextSlice(dotted, 0, 2)).toBe('i')
  })

  test('map each shown character to its source when a stretch both drops and adds characters', () => {
    const node = inLanguage('I\u0307SS straße', 'LOWER', 'tr')
    const characters = shownCharacters(node)
    expect(characters.map(({ character }) => character).join('')).toBe(shownText(node))
    expect(characters.slice(0, 3)).toEqual([
      { character: 'i', sourceIndex: 0 },
      { character: 's', sourceIndex: 2 },
      { character: 's', sourceIndex: 3 }
    ])
    const upper = inLanguage('I\u0307 straße', 'UPPER', 'tr')
    expect(shownCharacters(upper).filter(({ sourceIndex }) => sourceIndex === 7)).toEqual([
      { character: 'S', sourceIndex: 7 },
      { character: 'S', sourceIndex: 7 }
    ])
  })

  test('keep the source of a mark that stays when casing drops another mark of its letter', () => {
    const node = inLanguage('İ́x', 'LOWER', 'tr')
    expect(shownText(node)).toBe('íx')
    expect(shownCharacters(node)).toEqual([
      { character: 'i', sourceIndex: 0 },
      { character: '́', sourceIndex: 2 },
      { character: 'x', sourceIndex: 3 }
    ])
    expect(shownTextSlice(node, 2, 3)).toBe('́')
    expect(shownTextSlice(node, 0, 2)).toBe('i')
  })

  test('case a text whose language tag is not valid as one without a language', () => {
    expect(shownText(inLanguage('file', 'UPPER', 'en_US'))).toBe('FILE')
    expect(shownText(inLanguage('file', 'UPPER', 'not a tag'))).toBe('FILE')
  })
})
