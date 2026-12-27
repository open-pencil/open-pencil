import { describe, expect, test } from 'bun:test'

import { FigBlobTable } from '@open-pencil/fig/node-change'

describe('FigBlobTable', () => {
  test('gives bytes it holds their index, and new bytes the next one', () => {
    const table = new FigBlobTable()
    expect(table.add(new Uint8Array([1, 2]))).toBe(0)
    expect(table.add(new Uint8Array([3]))).toBe(1)
    expect(table.add(new Uint8Array([1, 2]))).toBe(0)
    expect(table.add(new Uint8Array([1, 2, 0]))).toBe(2)
    expect(table.blobs).toEqual([
      new Uint8Array([1, 2]),
      new Uint8Array([3]),
      new Uint8Array([1, 2, 0])
    ])
  })

  test('adds after the blobs it starts with and never names them', () => {
    const archive = [new Uint8Array([1, 2]), new Uint8Array(0)]
    const table = new FigBlobTable(archive)
    expect(table.add(new Uint8Array([1, 2]))).toBe(2)
    expect(table.add(new Uint8Array(0))).toBe(3)
    expect(table.blobs).toBe(archive)
    expect(archive).toHaveLength(4)
  })

  test('tells apart bytes that share a hash', () => {
    // Both hash to 0xd44349bd under 32-bit FNV-1a.
    const first = new Uint8Array([192, 202, 8, 107, 7, 184])
    const second = new Uint8Array([127, 79, 38, 155, 151, 190])
    const table = new FigBlobTable()
    expect(table.add(first)).toBe(0)
    expect(table.add(second)).toBe(1)
    expect(table.add(first.slice())).toBe(0)
    expect(table.add(second.slice())).toBe(1)
  })
})
