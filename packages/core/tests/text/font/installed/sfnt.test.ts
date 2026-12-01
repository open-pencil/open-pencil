import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'

import { FONT_FIXTURES, fontCollection } from '@open-pencil/test-support/fonts/files'

import {
  type FontFileReader,
  headReader,
  hasDrawableOutlines,
  memoryFontReader,
  readSfntFaces,
  readTableSubset,
  standaloneFace,
  type SfntFace
} from '#core/text/font/installed/sfnt'
import { fontFaceName } from '#core/text/font/variation'

async function fixture(path: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await readFile(path))
}

function facesOf(data: Uint8Array<ArrayBuffer>): Promise<SfntFace[]> {
  return readSfntFaces(memoryFontReader(data))
}

function face(tags: string[]): SfntFace {
  return { index: 0, offset: 0, tables: tags.map((tag) => ({ tag, offset: 0, length: 0 })) }
}

describe('readSfntFaces', () => {
  test('reads a single font as one face with its tables', async () => {
    const [only, ...rest] = await facesOf(await fixture(FONT_FIXTURES.interSemiBold))
    expect(rest).toEqual([])
    expect(only?.offset).toBe(0)
    expect(only?.tables.map((table) => table.tag)).toContain('name')
  })

  test('reads each face of a collection', async () => {
    const faces = await facesOf(
      await fontCollection([FONT_FIXTURES.interSemiBold, FONT_FIXTURES.naskh])
    )
    expect(faces.map((entry) => entry.index)).toEqual([0, 1])
    expect(faces[1]?.offset).toBeGreaterThan(0)
  })

  test('reads no face from a file that is not a font', async () => {
    expect(await facesOf(new Uint8Array(6))).toEqual([])
    const woff = await fixture(FONT_FIXTURES.naskh)
    woff.set(new TextEncoder().encode('wOFF'))
    expect(await facesOf(woff)).toEqual([])
    const collection = new Uint8Array(12)
    collection.set(new TextEncoder().encode('ttcf'))
    new DataView(collection.buffer).setUint32(8, 3)
    expect(await facesOf(collection)).toEqual([])
  })

  test('reads no face whose tables reach past the end of the file', async () => {
    const font = await fixture(FONT_FIXTURES.naskh)
    // The first table claims four gigabytes, which a buffer sized by it could not hold.
    new DataView(font.buffer).setUint32(12 + 12, 0xffffffff)
    expect(await facesOf(font)).toEqual([])
  })

  test('reads no face that lists a table twice', async () => {
    const font = await fixture(FONT_FIXTURES.naskh)
    const view = new DataView(font.buffer)
    // The second record repeats the first's tag, as a malformed font listing one table many
    // times would, each copy read into the subset again.
    for (let c = 0; c < 4; c++) view.setUint8(12 + 16 + c, view.getUint8(12 + c))
    expect(await facesOf(font)).toEqual([])
  })

  test('reads no face of a collection whose directory lies inside its header', async () => {
    const collection = await fontCollection([FONT_FIXTURES.interSemiBold, FONT_FIXTURES.naskh])
    new DataView(collection.buffer).setUint32(12, 0)
    expect(await facesOf(collection)).toEqual([])
  })
})

describe('readTableSubset', () => {
  test('keeps the names of the face it reads', async () => {
    const reader = memoryFontReader(
      await fontCollection([FONT_FIXTURES.interSemiBold, FONT_FIXTURES.naskh])
    )
    const names = await Promise.all(
      (await readSfntFaces(reader)).map(async (entry) => {
        const subset = await readTableSubset(reader, entry, ['name', 'OS/2'])
        return subset && fontFaceName(subset)
      })
    )
    expect(names).toEqual([
      { family: 'Inter', style: 'SemiBold' },
      { family: 'Noto Naskh Arabic', style: 'Regular' }
    ])
  })
})

describe('standaloneFace', () => {
  test('moves a collection face to the front, leaving the tables in place', async () => {
    const data = await fontCollection([FONT_FIXTURES.interSemiBold, FONT_FIXTURES.naskh])
    const faces = await facesOf(data)
    const second = faces[1]
    if (!second) throw new Error('the collection has two faces')
    const standalone = standaloneFace(new Uint8Array(data), second)
    expect(standalone?.byteLength).toBe(data.byteLength)
    expect(standalone && fontFaceName(standalone.buffer)).toEqual({
      family: 'Noto Naskh Arabic',
      style: 'Regular'
    })
  })

  test("keeps a collection's first face where it is, standing alone already", async () => {
    const data = await fontCollection([FONT_FIXTURES.interSemiBold, FONT_FIXTURES.naskh])
    const [first] = await facesOf(data)
    if (!first) throw new Error('the collection has a face')
    const standalone = standaloneFace(new Uint8Array(data), first)
    expect(standalone && fontFaceName(standalone.buffer)).toEqual({
      family: 'Inter',
      style: 'SemiBold'
    })
  })

  test('refuses a face whose tables the moved directory would overwrite', () => {
    const data = new Uint8Array(64)
    const face: SfntFace = { index: 1, offset: 32, tables: [{ tag: 'name', offset: 8, length: 4 }] }
    expect(standaloneFace(data, face)).toBeNull()
  })

  test('keeps a single font as it is', async () => {
    const data = await fixture(FONT_FIXTURES.naskh)
    const [only] = await facesOf(data)
    if (!only) throw new Error('the font has a face')
    expect(standaloneFace(data, only)).toBe(data)
  })
})

describe('hasDrawableOutlines', () => {
  test('draws TrueType and CFF outlines but not Apple hvgl ones', () => {
    expect(hasDrawableOutlines(face(['cmap', 'glyf', 'loca']))).toBe(true)
    expect(hasDrawableOutlines(face(['CFF ', 'cmap']))).toBe(true)
    expect(hasDrawableOutlines(face(['CFF2', 'cmap']))).toBe(true)
    expect(hasDrawableOutlines(face(['cmap', 'fvar', 'hvgl', 'name']))).toBe(false)
  })
})

describe('headReader', () => {
  test("reads a file's faces and tables from one read of its head", async () => {
    const data = await fontCollection([FONT_FIXTURES.interSemiBold, FONT_FIXTURES.naskh])
    const reads: [number, number][] = []
    const counted: FontFileReader = {
      size: data.byteLength,
      async read(position, length) {
        reads.push([position, length])
        return memoryFontReader(data).read(position, length)
      }
    }
    const reader = headReader(counted)
    const faces = await readSfntFaces(reader)
    const names = await Promise.all(
      faces.map(async (face) => {
        const subset = await readTableSubset(reader, face, ['name'])
        return subset && fontFaceName(subset)?.family
      })
    )

    expect(names).toEqual(['Inter', 'Noto Naskh Arabic'])
    // The head, then each table beyond it.
    expect(reads[0]).toEqual([0, Math.min(data.byteLength, 64 * 1024)])
    expect(reads.slice(1).every(([position]) => position >= 64 * 1024)).toBe(true)
    expect(await reader.read(data.byteLength - 4, 8)).toBeNull()
  })
})
