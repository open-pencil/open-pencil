import { describe, expect, test } from 'bun:test'

import {
  readZipCentralDirectory,
  readZipDirectory,
  zipEntryContents,
  zipEntryStoredBytes
} from '#fig/zip/directory'
import { zipSync } from 'fflate'

describe('readZipDirectory', () => {
  const stored = new Uint8Array([1, 2, 3, 4])
  const text = new TextEncoder().encode('deflated '.repeat(20))
  const archive = zipSync({ 'images/a': [stored, { level: 0 }], 'meta.json': text })

  test('lists the entries an archive holds', () => {
    expect(
      readZipDirectory(archive)?.map(({ name, method, size }) => ({ name, method, size }))
    ).toEqual([
      { name: 'images/a', method: 0, size: 4 },
      { name: 'meta.json', method: 8, size: text.byteLength }
    ])
  })

  test('reads a stored entry as a view of the archive and inflates a deflated one', () => {
    const [image, meta] = readZipDirectory(archive) ?? []
    const contents = zipEntryContents(archive, image)

    expect(contents).toEqual(stored)
    expect(contents.buffer).toBe(archive.buffer)
    expect(zipEntryContents(archive, meta)).toEqual(text)
    expect(zipEntryStoredBytes(archive, meta).byteLength).toBe(meta.compressedSize)
  })

  test('is null for bytes that are not a ZIP archive', () => {
    expect(readZipDirectory(new TextEncoder().encode('fig-kiwi'))).toBeNull()
    expect(readZipDirectory(new Uint8Array())).toBeNull()
  })
})

describe('readZipCentralDirectory', () => {
  const archive = zipSync({ 'images/a': new Uint8Array([1]), 'images/b': new Uint8Array([2]) })
  const END_ENTRY_COUNT = 10
  const END_DIRECTORY_SIZE = 12

  function withEndRecord(edit: (end: DataView) => void): Uint8Array {
    const edited = archive.slice()
    edit(new DataView(edited.buffer, edited.byteLength - 22))
    return edited
  }

  function countedEntries(end: DataView): number {
    return end.getUint16(END_ENTRY_COUNT, true)
  }

  test('finds a directory that ends at its end record and holds every counted entry', () => {
    expect(readZipCentralDirectory(archive)?.endsAtEndRecordWithEveryCountedEntry).toBe(true)
  })

  test.each([
    [
      'counts more entries than it holds',
      (end: DataView) => end.setUint16(END_ENTRY_COUNT, countedEntries(end) + 1, true)
    ],
    [
      'counts fewer entries than it holds',
      (end: DataView) => end.setUint16(END_ENTRY_COUNT, countedEntries(end) - 1, true)
    ],
    [
      'gives a size short of the end record',
      (end: DataView) => end.setUint32(END_DIRECTORY_SIZE, 0, true)
    ]
  ])('flags a directory whose end record %s', (_, edit) => {
    expect(readZipCentralDirectory(withEndRecord(edit))?.endsAtEndRecordWithEveryCountedEntry).toBe(
      false
    )
  })
})
