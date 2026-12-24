import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'

import { faceStyleKey } from '@open-pencil/scene-graph/font-style'
import { FONT_FIXTURES } from '@open-pencil/test-support/fonts/files'

import {
  chooseInstalledFace,
  describeInstalledFace,
  hasOnlyUndrawableFaces,
  installedFaceRank,
  installedFaceStyles,
  installedFamilies,
  installedPostScriptFace,
  type InstalledFace
} from '#core/text/font/installed/faces'
import { memoryFontReader, readSfntFaces, readTableSubset } from '#core/text/font/installed/sfnt'
import { fontTableView } from '#core/text/font/variation'

type TestFace = InstalledFace<string>

const FAMILY = 1
const TYPOGRAPHIC_FAMILY = 16

/** Each name record of the font's `name` table, with where it lies, as `visit` sees it. */
function eachNameRecord(
  data: ArrayBuffer,
  visit: (view: DataView, record: number, text: () => string, at: number) => void
) {
  const name = fontTableView(data, 'name')
  if (!name) throw new Error('the fixture has a name table')
  const strings = name.getUint16(4)
  for (let i = 0; i < name.getUint16(2); i++) {
    const record = 6 + i * 12
    const at = strings + name.getUint16(record + 10)
    const length = name.getUint16(record + 8)
    const text = () =>
      new TextDecoder('utf-16be').decode(new Uint8Array(name.buffer, name.byteOffset + at, length))
    visit(name, record, text, at)
  }
}

/** Writes `to` over every name string `from`, padded with spaces, which names are read without. */
function rewriteName(data: ArrayBuffer, from: string, to: string) {
  eachNameRecord(data, (name, _record, text, at) => {
    if (text() !== from) return
    Array.from(to.padEnd(from.length), (character, index) =>
      name.setUint16(at + index * 2, character.charCodeAt(0))
    )
  })
}

/** Moves the Windows record of `nameId` to the Unicode platform under `toNameId`. */
function movePlatformRecord(data: ArrayBuffer, nameId: number, toNameId: number) {
  eachNameRecord(data, (name, record) => {
    if (name.getUint16(record + 6) !== nameId) return
    name.setUint16(record, 0)
    name.setUint16(record + 2, 3)
    name.setUint16(record + 4, 0)
    name.setUint16(record + 6, toNameId)
  })
}

function installed(face: Partial<TestFace> & Pick<TestFace, 'family' | 'style'>) {
  return {
    postscriptName: null,
    aliases: [],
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
      installed({
        family: 'Flex',
        style: 'Regular',
        weightAxis: [100, 900],
        instances: [{ name: 'Medium', postscriptName: 'Flex-Medium', weight: 500 }]
      })
    ]
    expect(chooseInstalledFace(faces, 'Sans', 'Bold')?.style).toBe('Bold')
    expect(chooseInstalledFace(faces, 'Sans', 'Light Italic')?.style).toBe('Light Italic')
    expect(chooseInstalledFace(faces, 'Flex', 'Medium')?.style).toBe('Regular')
    expect(chooseInstalledFace(faces, 'Flex Variable', 'ExtraBold')?.style).toBe('Regular')
  })
})

describe('chooseInstalledFace by the family names a font gives', () => {
  test('tries the variable family last and only for a style its font can draw', () => {
    const variable = installed({
      family: 'Satoshi Variable',
      style: 'Regular',
      weightAxis: [300, 900]
    })
    const exact = installed({ family: 'Satoshi', style: 'Bold', weight: 700 })
    expect(chooseInstalledFace([variable, exact], 'Satoshi', 'Bold')).toBe(exact)
    expect(chooseInstalledFace([variable], 'Satoshi', 'Medium')).toBe(variable)
    expect(chooseInstalledFace([variable], 'Satoshi', 'Italic')).toBeUndefined()
    expect(chooseInstalledFace([variable], 'Satoshi', 'Thin')).toBeUndefined()
    expect(chooseInstalledFace([variable], 'Sat', 'Regular')).toBeUndefined()
    expect(hasOnlyUndrawableFaces([{ ...variable, drawable: false }], 'Satoshi')).toBe(true)
    const staticFace = installed({ family: 'Satoshi Variable', style: 'Regular' })
    expect(chooseInstalledFace([staticFace], 'Satoshi', 'Regular')).toBeUndefined()
  })

  test('does not infer a family from a name without the saved Variable suffix', () => {
    for (const family of ['SatoshiVariable', 'Satoshi 9pt']) {
      const face = installed({ family, style: 'Regular', weightAxis: [100, 900] })
      expect(chooseInstalledFace([face], 'Satoshi', 'Regular')).toBeUndefined()
    }
  })

  test("finds a face by its family's name on another platform", () => {
    // macOS names SF by its Unicode-platform name; its Windows English one is "System Font".
    const sf = [installed({ family: 'System Font', aliases: ['.SF NS'], style: 'Regular' })]
    expect(chooseInstalledFace(sf, '.SF NS', 'Regular')?.family).toBe('System Font')
    expect(chooseInstalledFace(sf, 'System Font', 'Regular')?.family).toBe('System Font')
    expect(chooseInstalledFace(sf, '.SF NS Mono', 'Regular')).toBeUndefined()
  })

  test('prefers a face whose font names the family over one that gives it as another name', () => {
    const faces = [
      installed({ family: 'Inter', aliases: ['Inter SemiBold'], style: 'SemiBold', weight: 600 }),
      installed({ family: 'Inter SemiBold', style: 'Regular' })
    ]
    expect(chooseInstalledFace(faces, 'Inter SemiBold', 'Regular')?.family).toBe('Inter SemiBold')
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

  test("takes the weight of a font without an OS/2 table from head's bold bit", async () => {
    const reader = memoryFontReader(new Uint8Array(await readFile(FONT_FIXTURES.interSemiBold)))
    const [face] = await readSfntFaces(reader)
    const font = await readTableSubset(reader, face, ['name', 'head'])
    const head = font && fontTableView(font, 'head')
    if (!font || !head) throw new Error('the fixture has name and head tables')
    expect(describeInstalledFace(font)?.weight).toBe(400)
    head.setUint16(44, head.getUint16(44) | 1)
    expect(describeInstalledFace(font)?.weight).toBe(700)
  })

  test("reads a face's names, weight, and variation axis from its font", async () => {
    const variable = await describe_(FONT_FIXTURES.interVariable)
    expect(variable).toMatchObject({
      family: 'Inter Variable',
      style: 'Regular',
      weight: 400,
      italic: false,
      normalWidth: true,
      weightAxis: [100, 900],
      listed: null,
      postscriptName: 'InterVariable'
    })
    expect(variable?.instances).toContainEqual({
      name: 'SemiBold',
      postscriptName: 'InterVariable-SemiBold',
      weight: 600
    })
  })

  test('names an instance as Adobe Technote 5902 does where its font gives it no name', async () => {
    const symbols = await describe_(FONT_FIXTURES.materialSymbols)
    expect(symbols?.postscriptName).toBe('MaterialSymbolsRounded-Regular')
    expect(symbols?.instances).toContainEqual({
      name: 'Thin',
      postscriptName: 'MaterialSymbolsRounded-Thin',
      weight: 100
    })
  })

  test('lists a face under its legacy family where that names another one', async () => {
    expect(await describe_(FONT_FIXTURES.interSemiBold)).toMatchObject({
      family: 'Inter',
      style: 'SemiBold',
      weight: 600,
      listed: { family: 'Inter SemiBold', style: 'Regular' }
    })
  })

  test('takes a face as italic by its style name when its font sets no italic bit', async () => {
    // macOS' SFNSMonoItalic.ttf marks itself regular and says it is italic only by name.
    const font = new Uint8Array(await readFile(FONT_FIXTURES.interSemiBold))
    rewriteName(font.buffer, 'SemiBold', 'Italic')
    expect(describeInstalledFace(font.buffer)).toMatchObject({ style: 'Italic', italic: true })
  })

  test('gives the family names the font holds besides the one it is described by', async () => {
    const font = new Uint8Array(await readFile(FONT_FIXTURES.interSemiBold))
    expect((await describe_(FONT_FIXTURES.interSemiBold))?.aliases).toEqual(['Inter SemiBold'])
    // Move the typographic family to a Unicode-platform legacy record, as SF keeps `.SF NS`.
    movePlatformRecord(font.buffer, TYPOGRAPHIC_FAMILY, FAMILY)
    expect(describeInstalledFace(font.buffer)).toMatchObject({
      family: 'Inter SemiBold',
      aliases: ['Inter']
    })
  })

  test('describes nothing in bytes that are not a font', () => {
    expect(describeInstalledFace(new ArrayBuffer(40))).toBeNull()
  })
})

describe('installedPostScriptFace', () => {
  async function faces() {
    const read = await Promise.all(
      [FONT_FIXTURES.interVariable, FONT_FIXTURES.interSemiBold].map(async (path) =>
        describeInstalledFace((await readFile(path)).buffer)
      )
    )
    return read
      .filter((face) => face !== null)
      .map((face) => ({ ...face, drawable: true, handle: face.family }))
  }

  test("finds a variable font's named instance by its PostScript name", async () => {
    expect(installedPostScriptFace(await faces(), 'InterVariable-SemiBold')).toEqual({
      family: 'Inter Variable',
      style: 'SemiBold',
      weight: 600,
      italic: false
    })
  })

  test('finds a static face by the PostScript name its font gives it', async () => {
    expect(installedPostScriptFace(await faces(), 'Inter-SemiBold')).toEqual({
      family: 'Inter',
      style: 'SemiBold',
      weight: 600,
      italic: false
    })
  })

  test("gives an italic font's instances its slant, whatever their names say", () => {
    const italic = installed({
      family: 'Flex',
      style: 'Italic',
      italic: true,
      weightAxis: [100, 900],
      instances: [
        { name: 'Regular', postscriptName: 'Flex-Italic', weight: 400 },
        { name: 'Bold', postscriptName: 'Flex-BoldItalic', weight: 700 },
        { name: 'Bold Display', postscriptName: 'Flex-BoldDisplayItalic', weight: 700 }
      ]
    })
    expect(installedPostScriptFace([italic], 'Flex-BoldItalic')).toEqual({
      family: 'Flex',
      style: 'Bold',
      weight: 700,
      italic: true
    })
    expect(installedPostScriptFace([italic], 'Flex-BoldDisplayItalic')).toEqual({
      family: 'Flex',
      style: 'Bold Display',
      weight: 700,
      italic: true
    })
    // Text set in them loads them by the keys drawing asks for.
    const key = (fontStyle: string) => faceStyleKey({ fontWeight: 700, italic: true, fontStyle })
    expect(installedFaceRank(italic, key('Bold'))).not.toBeNull()
    expect(installedFaceRank(italic, key('Bold Display'))).not.toBeNull()
  })

  test('leaves a name to other fonts where the installed face cannot be drawn', () => {
    const undrawable = installed({
      family: 'Inter',
      style: 'SemiBold',
      postscriptName: 'Inter-SemiBold',
      drawable: false
    })
    expect(installedPostScriptFace([undrawable], 'Inter-SemiBold')).toBeNull()
  })

  test('finds nothing for a name no installed face has', async () => {
    expect(installedPostScriptFace(await faces(), 'Helvetica-Light')).toBeNull()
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
      instances: [{ name: 'Bold', postscriptName: 'Flex-Bold', weight: 700 }]
    })
    expect(installedFaceRank(italic, 'Bold')).toBeNull()
    expect(installedFaceRank(italic, 'Bold Italic')).not.toBeNull()
  })

  test('picks the upright face for a weight even when an italic file names it first', () => {
    const faces = [
      installed({
        family: 'Flex',
        style: 'Italic',
        italic: true,
        instances: [{ name: 'Bold', postscriptName: 'Flex-Bold', weight: 700 }]
      }),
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

describe('installedFaceStyles', () => {
  test('lists a variable face by its instances and a static one by its name', () => {
    const variable = installed({
      family: 'Retina Sans',
      style: 'Retina',
      instances: [{ name: 'Retina', postscriptName: 'Flex-Retina', weight: 450 }]
    })
    expect(installedFaceStyles(variable)).toEqual([{ style: 'Retina', weight: 450, italic: false }])
    expect(installedFaceStyles(installed({ family: 'Plain', style: 'Book', weight: 350 }))).toEqual(
      [{ style: 'Book', weight: 350, italic: false }]
    )
  })

  test("keeps a variable face's own style when no instance names it", () => {
    const variable = installed({
      family: 'Optical',
      style: 'Text',
      instances: [{ name: 'Display', postscriptName: 'Flex-Display', weight: 400 }]
    })
    expect(installedFaceStyles(variable).map((face) => face.style)).toEqual(['Display', 'Text'])
  })

  test('takes an instance as italic when the face is or its name says so', () => {
    const roman = installed({
      family: 'Flex',
      style: 'Regular',
      instances: [{ name: 'Bold Italic', postscriptName: 'Flex-BoldItalic', weight: 700 }]
    })
    expect(installedFaceStyles(roman)[0]).toEqual({
      style: 'Bold Italic',
      weight: 700,
      italic: true
    })
  })
})

describe('installedFamilies', () => {
  test('lists faces under the family their font names, each style and slant once', () => {
    // Windows lists each optical size of Segoe UI Variable as a family; the font names one.
    const segoe = (style: string) =>
      installed({
        family: 'Segoe UI Variable',
        style,
        listed: { family: `Segoe UI Variable ${style}`, style: 'Regular' },
        instances: ['Bold Display', 'Regular', 'Light Small'].map((name) => ({
          name,
          postscriptName: `SegoeUIVariable-${name.replaceAll(' ', '')}`,
          weight: 400
        }))
      })
    const families = installedFamilies([
      segoe('Display'),
      installed({ family: 'Plain Sans', style: 'Book' }),
      segoe('Text'),
      installed({ family: 'Plain Sans', style: 'Bold', weight: 700 }),
      installed({ family: 'Plain Sans', style: 'Bold', weight: 700, italic: true })
    ])
    expect(families.map(({ family, faces }) => [family, faces.map((face) => face.style)])).toEqual([
      ['Plain Sans', ['Book', 'Bold', 'Bold']],
      ['Segoe UI Variable', ['Bold Display', 'Regular', 'Light Small', 'Display', 'Text']]
    ])
  })

  test("leaves out the platform's own dot-named families", () => {
    const families = installedFamilies([
      installed({ family: '.SF NS', style: 'Regular' }),
      installed({ family: 'System Font', aliases: ['.SF NS'], style: 'Bold', weight: 700 }),
      installed({ family: 'Arial', style: 'Regular' })
    ])
    expect(families.map((family) => family.family)).toEqual(['Arial'])
  })
})
