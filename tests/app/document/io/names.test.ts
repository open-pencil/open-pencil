import { describe, expect, test } from 'bun:test'

import {
  documentFileName,
  documentNameFromFigPath,
  downloadNameFromPath,
  figDownloadName
} from '@/app/document/io/names'

describe('document names from paths', () => {
  test('take the last segment of POSIX and Windows paths alike', () => {
    expect(documentNameFromFigPath('/Users/me/Landing page.fig')).toBe('Landing page')
    expect(documentNameFromFigPath('C:\\Users\\me\\Landing page.FIG')).toBe('Landing page')
    expect(downloadNameFromPath('C:\\Users\\me\\Landing page.fig')).toBe('Landing page.fig')
  })

  test('fall back to Untitled for a path with no file name', () => {
    expect(documentNameFromFigPath('')).toBe('Untitled')
    expect(downloadNameFromPath('')).toBe('Untitled.fig')
  })

  test('save a document read from another format under a .fig name', () => {
    expect(figDownloadName('Landing.fig', 'fig')).toBe('Landing.fig')
    expect(figDownloadName('Landing.pen', 'pen')).toBe('Landing.fig')
    expect(figDownloadName('Landing', 'html')).toBe('Landing.fig')
  })
})

describe('document file names', () => {
  test('name a document so every desktop system can save it', () => {
    expect(documentFileName('Q1/Q2: plan?', 'design')).toBe('Q1_Q2_ plan_.fig')
    expect(documentFileName('CON', 'board')).toBe('CON_.jam')
    expect(documentFileName('Retro.', 'slides')).toBe('Retro.deck')
    expect(documentFileName('...', 'design')).toBe('Untitled.fig')
  })

  test('shorten a long name to what every file system holds, and never hide it', () => {
    const long = documentFileName('\u754c'.repeat(100), 'design')
    expect(new TextEncoder().encode(long).byteLength).toBeLessThanOrEqual(255)
    expect(long).toEndWith('.fig')
    expect(documentFileName(`Report.${'a'.repeat(80)}`, 'design')).not.toStartWith('.')
    expect(documentFileName(`q${'\u0301'.repeat(255)}`, 'design')).toBe('Untitled.fig')
  })
})
