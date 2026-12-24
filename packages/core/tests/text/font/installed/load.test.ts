import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'

import { FONT_FIXTURES, fontCollection } from '@open-pencil/test-support/fonts/files'

import { describeInstalledFace, type InstalledFace } from '#core/text/font/installed/faces'
import { loadInstalledFace, readInstalledFaces } from '#core/text/font/installed/load'
import { memoryFontReader } from '#core/text/font/installed/sfnt'
import { UnsupportedFontFormatError } from '#core/text/font/sources'
import { fontFaceName } from '#core/text/font/variation'

/** The faces of a two-face collection, each handled by its place in the file. */
async function collectionFaces() {
  const data = await fontCollection([FONT_FIXTURES.interSemiBold, FONT_FIXTURES.naskh])
  const described = await Promise.all(
    [FONT_FIXTURES.interSemiBold, FONT_FIXTURES.naskh].map(async (path) =>
      describeInstalledFace((await readFile(path)).buffer)
    )
  )
  const faces = described.flatMap((traits, index) =>
    traits ? [{ ...traits, drawable: true, handle: index }] : []
  ) satisfies InstalledFace<number>[]
  return { data, faces }
}

describe('loadInstalledFace', () => {
  test('loads a variable font by the family a .fig file saves', async () => {
    const data = new Uint8Array(await readFile(FONT_FIXTURES.interVariable))
    const faces = await readInstalledFaces(memoryFontReader(data), (face) => face.index)
    const loaded = await loadInstalledFace(faces, 'Inter', 'Bold', async (index) => ({
      data,
      index
    }))
    expect(loaded && fontFaceName(loaded)?.family).toBe('Inter Variable')
  })

  test('stands the chosen face of a collection alone, at the place its handle reads', async () => {
    const { data, faces } = await collectionFaces()
    const read = async (index: number) => ({ data, index })
    const naskh = await loadInstalledFace(faces, 'Noto Naskh Arabic', 'Regular', read)
    expect(naskh && fontFaceName(naskh)).toEqual({ family: 'Noto Naskh Arabic', style: 'Regular' })
    const inter = await loadInstalledFace(faces, 'Inter', 'SemiBold', read)
    expect(inter && fontFaceName(inter)).toEqual({ family: 'Inter', style: 'SemiBold' })
  })

  test('loads nothing for a face not installed or a file gone since it was listed', async () => {
    const { faces } = await collectionFaces()
    expect(await loadInstalledFace(faces, 'Missing Sans', 'Regular', async () => null)).toBeNull()
    expect(await loadInstalledFace(faces, 'Inter', 'SemiBold', async () => null)).toBeNull()
  })

  test('reports a family installed only in outlines the renderer cannot draw', async () => {
    const { faces } = await collectionFaces()
    const undrawable = faces.map((face) => ({ ...face, drawable: false }))
    await expect(
      loadInstalledFace(undrawable, 'Inter', 'SemiBold', async () => null)
    ).rejects.toBeInstanceOf(UnsupportedFontFormatError)
  })
})

describe('loadInstalledFace, for a file replaced since it was listed', () => {
  test('loads nothing when the face at that place is another', async () => {
    const { data, faces } = await collectionFaces()
    const swapped = await fontCollection([FONT_FIXTURES.naskh, FONT_FIXTURES.interSemiBold])
    const read = async (index: number) => ({ data: index === 1 ? swapped : data, index })
    await expect(loadInstalledFace(faces, 'Noto Naskh Arabic', 'Regular', read)).resolves.toBeNull()
    expect(await loadInstalledFace(faces, 'Inter', 'SemiBold', read)).not.toBeNull()
  })
})

describe('readInstalledFaces', () => {
  test('describes each face of a file with the handle made for its place', async () => {
    const data = await fontCollection([FONT_FIXTURES.interSemiBold, FONT_FIXTURES.naskh])
    const faces = await readInstalledFaces(memoryFontReader(data), (face) => face.index)
    expect(faces.map(({ family, handle, drawable }) => ({ family, handle, drawable }))).toEqual([
      { family: 'Inter', handle: 0, drawable: true },
      { family: 'Noto Naskh Arabic', handle: 1, drawable: true }
    ])
  })

  test('reads nothing from a file that is not a font', async () => {
    const reader = memoryFontReader(new TextEncoder().encode('not a font at all'))
    await expect(readInstalledFaces(reader, (face) => face.index)).resolves.toEqual([])
  })
})
