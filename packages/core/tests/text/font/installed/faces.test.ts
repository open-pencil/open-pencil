import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'

import { FONT_FIXTURES } from '@open-pencil/test-support/fonts/files'

import {
  chooseInstalledFace,
  describeInstalledFace,
  hasOnlyUndrawableFaces,
  installedFaceRank,
  type InstalledFace
} from '#core/text/font/installed/faces'

type TestFace = InstalledFace<string>

function installed(face: Partial<TestFace> & Pick<TestFace, 'family' | 'style'>) {
  return {
    listed: null,
    instances: [],
    weight: 400,
    italic: false,
    normalWidth: true,
    weightAxis: null,
    drawable: true,
    handle: `${face.family}-${face.style}.ttf`,
    ...face
  } satisfies TestFace
}

/** Hiragino Sans as macOS installs it: one file per weight, each named by its weight number. */
const HIRAGINO = [
  installed({ family: 'Hiragino Sans', style: 'W3', weight: 300 }),
  installed({ family: 'Hiragino Sans', style: 'W4', weight: 400 }),
  installed({ family: 'Hiragino Sans', style: 'W6', weight: 600 })
]

describe('chooseInstalledFace', () => {
  test('picks a face by the weight its font gives it when the style only names a weight', () => {
    expect(chooseInstalledFace(HIRAGINO, 'Hiragino Sans', 'Regular')?.style).toBe('W4')
    expect(chooseInstalledFace(HIRAGINO, 'Hiragino Sans', 'SemiBold')?.style).toBe('W6')
    expect(chooseInstalledFace(HIRAGINO, 'hiragino sans', 'Semi Bold')?.style).toBe('W6')
    expect(chooseInstalledFace(HIRAGINO, 'Hiragino Sans', 'Bold')).toBeUndefined()
    expect(chooseInstalledFace(HIRAGINO, 'Hiragino Sans', 'Italic')).toBeUndefined()
  })

  test("picks a face by the font's own style name", () => {
    expect(chooseInstalledFace(HIRAGINO, 'Hiragino Sans', 'W3')?.style).toBe('W3')
    // A name of its own is that face or none, never another face of its weight.
    expect(chooseInstalledFace(HIRAGINO, 'Hiragino Sans', 'Book')).toBeUndefined()
  })

  test('prefers a normal-width face and reaches weights along a variable axis', () => {
    const faces = [
      installed({ family: 'Sans', style: 'Condensed Bold', weight: 700, normalWidth: false }),
      installed({ family: 'Sans', style: 'Bold', weight: 700 }),
      installed({ family: 'Sans', style: 'Light Italic', weight: 300, italic: true }),
      installed({ family: 'Flex', style: 'Regular', weightAxis: [100, 900], instances: ['Medium'] })
    ]
    expect(chooseInstalledFace(faces, 'Sans', 'Bold')?.style).toBe('Bold')
    expect(chooseInstalledFace(faces, 'Sans', 'Light Italic')?.style).toBe('Light Italic')
    expect(chooseInstalledFace(faces, 'Flex', 'Medium')?.style).toBe('Regular')
    expect(chooseInstalledFace(faces, 'Flex Variable', 'ExtraBold')?.style).toBe('Regular')
  })
})

describe('chooseInstalledFace with listed family names', () => {
  /** Segoe UI as Windows installs it: faces beyond regular and bold name legacy families. */
  const SEGOE = [
    installed({ family: 'Segoe UI', style: 'Regular' }),
    installed({
      family: 'Segoe UI',
      style: 'Semibold',
      weight: 600,
      listed: { family: 'Segoe UI Semibold', style: 'Regular' }
    }),
    installed({
      family: 'Segoe UI',
      style: 'Semibold Italic',
      weight: 600,
      italic: true,
      listed: { family: 'Segoe UI Semibold', style: 'Italic' }
    })
  ]

  test('finds a face under the family it is listed in', () => {
    expect(chooseInstalledFace(SEGOE, 'Segoe UI Semibold', 'Regular')?.style).toBe('Semibold')
    expect(chooseInstalledFace(SEGOE, 'Segoe UI Semibold', 'Italic')?.style).toBe('Semibold Italic')
    expect(chooseInstalledFace(SEGOE, 'Segoe UI Semibold', 'Semibold')?.style).toBe('Semibold')
  })

  test('still finds the face under the family its font names', () => {
    expect(chooseInstalledFace(SEGOE, 'Segoe UI', 'Semibold')?.style).toBe('Semibold')
    expect(chooseInstalledFace(SEGOE, 'Segoe UI', 'Regular')?.style).toBe('Regular')
  })
})

describe('describeInstalledFace', () => {
  async function describe_(path: string) {
    return describeInstalledFace((await readFile(path)).buffer)
  }

  test("reads a face's names, weight, and variation axis from its font", async () => {
    const variable = await describe_(FONT_FIXTURES.interVariable)
    expect(variable).toMatchObject({
      family: 'Inter Variable',
      style: 'Regular',
      weight: 400,
      italic: false,
      normalWidth: true,
      weightAxis: [100, 900],
      listed: null
    })
    expect(variable?.instances).toContain('SemiBold')
  })

  test('lists a face under its legacy family where that names another one', async () => {
    expect(await describe_(FONT_FIXTURES.interSemiBold)).toMatchObject({
      family: 'Inter',
      style: 'SemiBold',
      weight: 600,
      listed: { family: 'Inter SemiBold', style: 'Regular' }
    })
  })

  test('describes nothing in bytes that are not a font', () => {
    expect(describeInstalledFace(new ArrayBuffer(40))).toBeNull()
  })
})

describe('installedFaceRank', () => {
  test('is the face its font names, or one drawing the weight a style names', () => {
    const [w3] = HIRAGINO
    if (!w3) throw new Error('Hiragino has a W3 face')
    expect(installedFaceRank(w3, 'W3')).toBe(0)
    expect(installedFaceRank(w3, 'Light')).not.toBeNull()
    expect(installedFaceRank(w3, 'Regular')).toBeNull()
    expect(installedFaceRank(w3, 'Book')).toBeNull()
  })

  test('reaches weights along a variable axis, and other widths only after normal width', () => {
    const flex = installed({ family: 'Flex', style: 'Regular', weightAxis: [100, 900] })
    const regular = installed({ family: 'Sans', style: 'Book' })
    const condensed = installed({ family: 'Sans', style: 'Condensed', normalWidth: false })
    expect(installedFaceRank(flex, 'ExtraBold')).not.toBeNull()
    expect(installedFaceRank(flex, 'Bold Italic')).toBeNull()
    const normal = installedFaceRank(regular, 'Regular')
    const other = installedFaceRank(condensed, 'Regular')
    expect(normal !== null && other !== null && normal < other).toBe(true)
  })

  test('takes a name that only gives a weight in its own slant', () => {
    const italic = installed({
      family: 'Flex',
      style: 'Italic',
      italic: true,
      weightAxis: [100, 900],
      instances: ['Bold']
    })
    expect(installedFaceRank(italic, 'Bold')).toBeNull()
    expect(installedFaceRank(italic, 'Bold Italic')).not.toBeNull()
  })

  test('picks the upright face for a weight even when an italic file names it first', () => {
    const faces = [
      installed({ family: 'Flex', style: 'Italic', italic: true, instances: ['Bold'] }),
      installed({ family: 'Flex', style: 'Bold', weight: 700 })
    ]
    expect(chooseInstalledFace(faces, 'Flex', 'Bold')?.italic).toBe(false)
  })
})

describe('hasOnlyUndrawableFaces', () => {
  test('tells a family drawn in outlines the renderer lacks from one not installed', () => {
    const faces = [installed({ family: 'PingFang SC', style: 'Regular', drawable: false })]
    expect(hasOnlyUndrawableFaces(faces, 'PingFang SC')).toBe(true)
    expect(hasOnlyUndrawableFaces(faces, 'Missing Sans')).toBe(false)
    expect(hasOnlyUndrawableFaces([...faces, ...HIRAGINO], 'Hiragino Sans')).toBe(false)
  })
})
