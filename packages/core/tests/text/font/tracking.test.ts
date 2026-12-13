import { describe, expect, test } from 'bun:test'

import { fontTracking } from '#core/text/font/tracking'

const UNITS_PER_EM = 2048

/** A font of only `tables`, by tag, as the readers find them. */
function fontWithTables(tables: Record<string, Uint8Array>): ArrayBuffer {
  const entries = Object.entries(tables)
  const directory = 12 + entries.length * 16
  const size = entries.reduce((total, [, table]) => total + table.byteLength, directory)
  const font = new Uint8Array(size)
  const view = new DataView(font.buffer)
  view.setUint32(0, 0x00010000)
  view.setUint16(4, entries.length)
  let offset = directory
  for (const [index, [tag, table]] of entries.entries()) {
    const record = 12 + index * 16
    font.set(new TextEncoder().encode(tag), record)
    view.setUint32(record + 8, offset)
    view.setUint32(record + 12, table.byteLength)
    font.set(table, offset)
    offset += table.byteLength
  }
  return font.buffer
}

function head(): Uint8Array {
  const table = new Uint8Array(54)
  new DataView(table.buffer).setUint16(18, UNITS_PER_EM)
  return table
}

/** A `trak` table whose horizontal tracks hold a value at each of `sizes`. */
function trak(sizes: number[], tracks: [number, number[]][]): Uint8Array {
  const data = 12
  const records = data + 8
  const sizeTable = records + tracks.length * 8
  const values = sizeTable + sizes.length * 4
  const table = new Uint8Array(values + tracks.length * sizes.length * 2)
  const view = new DataView(table.buffer)
  view.setUint32(0, 0x00010000)
  view.setUint16(6, data)
  view.setUint16(data, tracks.length)
  view.setUint16(data + 2, sizes.length)
  view.setUint32(data + 4, sizeTable)
  for (const [index, size] of sizes.entries()) view.setInt32(sizeTable + index * 4, size * 0x10000)
  for (const [index, [track, trackValues]] of tracks.entries()) {
    const at = values + index * sizes.length * 2
    view.setInt32(records + index * 8, track * 0x10000)
    view.setUint16(records + index * 8 + 6, at)
    for (const [i, value] of trackValues.entries()) view.setInt16(at + i * 2, value)
  }
  return table
}

/** SF Pro's tight, normal, and loose tracks at some of the sizes it lists. */
const SF_TRACKS = trak(
  [12, 13, 28, 80],
  [
    [-1, [-28, -40, 0, 0]],
    [0, [0, -12, 28, 0]],
    [1, [28, 16, 56, 0]]
  ]
)

describe('fontTracking', () => {
  test('reads the normal track at a size the font lists, as a fraction of the em', () => {
    const font = fontWithTables({ head: head(), trak: SF_TRACKS })
    expect(fontTracking(font, 13)).toBe(-12 / UNITS_PER_EM)
    expect(fontTracking(font, 80)).toBe(0)
  })

  test('takes a size between two listed ones in proportion', () => {
    const font = fontWithTables({ head: head(), trak: SF_TRACKS })
    // A third of the way from 13 (−12) to 28 (28).
    expect(fontTracking(font, 18)).toBeCloseTo((-12 + 40 / 3) / UNITS_PER_EM, 10)
  })

  test('holds the nearest listed size beyond the ones the font lists', () => {
    const font = fontWithTables({ head: head(), trak: SF_TRACKS })
    expect(fontTracking(font, 6)).toBe(0)
    expect(fontTracking(font, 200)).toBe(0)
  })

  test('reads none from a font without a trak table or a normal track', () => {
    expect(fontTracking(fontWithTables({ head: head() }), 13)).toBeNull()
    const looseOnly = trak([12], [[1, [28]]])
    expect(fontTracking(fontWithTables({ head: head(), trak: looseOnly }), 13)).toBeNull()
  })

  test('reads none from a trak table whose offsets run past its end', () => {
    const damaged = SF_TRACKS.slice(0, 30)
    expect(fontTracking(fontWithTables({ head: head(), trak: damaged }), 13)).toBeNull()
  })
})
