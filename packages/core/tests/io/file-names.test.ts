import { describe, expect, test } from 'bun:test'

import { fileName, fileNameKey, fileNameStem } from '#core/io/file-names'

const bytes = (text: string) => new TextEncoder().encode(text).byteLength

describe('file names', () => {
  test('replace what Windows refuses and keep the rest of the name', () => {
    expect(fileName('Q1/Q2: plan?', { tail: '.fig' })).toBe('Q1_Q2_ plan_.fig')
    expect(fileName('a\\b|c', { tail: '.png', replacement: '-' })).toBe('a-b-c.png')
    expect(fileName('Café \u{1f44b}\u{1f3fd}', { tail: '.svg' })).toBe(
      'Café \u{1f44b}\u{1f3fd}.svg'
    )
  })

  test('add to Windows device names, also when shortening or dropping dots exposes one', () => {
    expect(fileName('CON', { tail: '.fig' })).toBe('CON_.fig')
    expect(fileName('nul', { tail: '.tokens.json' })).toBe('nul_.tokens.json')
    expect(fileName(`Report.${' '.repeat(80)}CON`, { tail: '.fig' })).toBe(
      `Report.${' '.repeat(80)}CON.fig`
    )
    expect(fileName(`...CON`, { tail: '.fig' })).toBe('CON_.fig')
    expect(fileName(`CON${'x'.repeat(300)}`, { tail: '.fig' })).toMatch(/^CONx+\.fig$/)
  })

  test('never start a name with a dot nor end its stem with one', () => {
    expect(fileName('../.env', { tail: '.txt' })).toBe('_.env.txt')
    expect(fileName('Retro.', { tail: '.deck' })).toBe('Retro.deck')
    expect(fileName('...', { tail: '.fig' })).toBe('Untitled.fig')
  })

  test('fit the stem, its tail, and a duplicate suffix in 255 UTF-8 bytes', () => {
    const tail = '@1.23456789x.png'
    for (const name of [
      '界'.repeat(100),
      `x.${'界'.repeat(100)}`,
      'a'.repeat(300),
      `\u{1f44b}\u{1f3fd}`.repeat(60)
    ]) {
      const stem = fileNameStem(name, { tail })
      expect(bytes(`${stem} (99999)${tail}`)).toBeLessThanOrEqual(255)
      expect(stem.length).toBeGreaterThan(0)
    }
    // A grapheme is never split, so an emoji keeps its skin tone.
    expect(fileNameStem(`\u{1f44b}\u{1f3fd}`.repeat(60)).length % 4).toBe(0)
  })

  test('keep a name that fits as it is, so naming it again changes nothing', () => {
    const named = fileName('界'.repeat(100), { tail: '@2x.png' })
    expect(fileName(named.slice(0, -'.png'.length), { tail: '.png' })).toBe(named)
  })

  test('fall back when nothing of the name is left', () => {
    expect(fileName(`q${'́'.repeat(255)}`, { tail: '.svg', fallback: 'Export' })).toBe('Export.svg')
    expect(fileName('', { tail: '.fig' })).toBe('Untitled.fig')
  })
})

describe('file name keys', () => {
  test('join names a case-insensitive file system takes for one', () => {
    const same = [
      ['Logo.png', 'LOGO.PNG'],
      ['ß', 'ss'],
      ['ẞ', 'ß'],
      ['ς', 'σ'],
      ['İ', 'i̇'],
      ['Café', 'Café']
    ]
    for (const [a, b] of same) expect(fileNameKey(a)).toBe(fileNameKey(b))
    expect(fileNameKey('Logo')).not.toBe(fileNameKey('Logo 2'))
  })
})
