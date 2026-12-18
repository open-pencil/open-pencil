import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { corePackagePath } from '#core-tests/helpers/paths'

import { fontFaceName, fontLegacyFaceName } from '#core/text/font/variation'

function asset(name: string): ArrayBuffer {
  return Uint8Array.from(readFileSync(corePackagePath('assets', name))).buffer
}

describe('fontLegacyFaceName', () => {
  test('reads the legacy family a face beyond regular and bold names apart', () => {
    const semiBold = asset('Inter-SemiBold.ttf')
    expect(fontFaceName(semiBold)).toEqual({ family: 'Inter', style: 'SemiBold' })
    expect(fontLegacyFaceName(semiBold)).toEqual({ family: 'Inter SemiBold', style: 'Regular' })
  })

  test('reads the same names as the typographic ones for a regular face', () => {
    expect(fontLegacyFaceName(asset('NotoNaskhArabic-Regular.ttf'))).toEqual({
      family: 'Noto Naskh Arabic',
      style: 'Regular'
    })
  })

  test('reads nothing from data without a name table', () => {
    expect(fontLegacyFaceName(new ArrayBuffer(12))).toBeNull()
  })
})

/** A name record: platform, encoding, language, name ID, and the string's bytes. */
type NameRecord = [number, number, number, number, Uint8Array]

function utf16(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length * 2)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i))
  return bytes
}

/** A font of only a name table holding `records`, in the order given. */
function fontWithNames(records: NameRecord[]): ArrayBuffer {
  const stringsAt = 6 + records.length * 12
  const strings = records.reduce((size, record) => size + record[4].byteLength, 0)
  const table = new Uint8Array(stringsAt + strings)
  const view = new DataView(table.buffer)
  view.setUint16(2, records.length)
  view.setUint16(4, stringsAt)
  let offset = 0
  for (const [i, [platform, encoding, language, nameId, bytes]] of records.entries()) {
    const record = 6 + i * 12
    view.setUint16(record, platform)
    view.setUint16(record + 2, encoding)
    view.setUint16(record + 4, language)
    view.setUint16(record + 6, nameId)
    view.setUint16(record + 8, bytes.byteLength)
    view.setUint16(record + 10, offset)
    table.set(bytes, stringsAt + offset)
    offset += bytes.byteLength
  }
  const font = new Uint8Array(12 + 16 + table.byteLength)
  const header = new DataView(font.buffer)
  header.setUint32(0, 0x00010000)
  header.setUint16(4, 1)
  font.set(new TextEncoder().encode('name'), 12)
  header.setUint32(12 + 8, 28)
  header.setUint32(12 + 12, table.byteLength)
  font.set(table, 28)
  return font.buffer
}

describe('fontFaceName name records', () => {
  const WINDOWS_ENGLISH = [3, 1, 0x409] as const
  const WINDOWS_GERMAN = [3, 1, 0x407] as const
  const MAC_ENGLISH = [1, 0, 0] as const
  const UNICODE = [0, 4, 0] as const

  test('reads another record when the Windows English one is blank', () => {
    const font = fontWithNames([
      [...MAC_ENGLISH, 1, new TextEncoder().encode('Mac Sans')],
      [...WINDOWS_ENGLISH, 1, utf16('  ')]
    ])
    expect(fontFaceName(font)?.family).toBe('Mac Sans')
  })

  test('reads Mac English before another language', () => {
    const font = fontWithNames([
      [...MAC_ENGLISH, 1, new TextEncoder().encode('English Sans')],
      [...WINDOWS_GERMAN, 1, utf16('Deutsche Sans')]
    ])
    expect(fontFaceName(font)?.family).toBe('English Sans')
  })

  test('reads a font that names itself only on the Unicode platform', () => {
    const font = fontWithNames([
      [...UNICODE, 1, utf16('Unicode Sans')],
      [...UNICODE, 2, utf16('Bold')]
    ])
    expect(fontFaceName(font)).toEqual({ family: 'Unicode Sans', style: 'Bold' })
  })
})
