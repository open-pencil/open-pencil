/**
 * Installed faces by the names and traits their own fonts give them, and the one rule that picks
 * the face a document's family and style ask for, whichever host lists the fonts.
 */

import { sortBy, uniq } from 'es-toolkit'

import {
  type FontFamilyStyle,
  namesWeight,
  namesWidth,
  normalizeFontFamily,
  parseFontStyle,
  styleSpelling
} from '@open-pencil/scene-graph/font-style'

import type { HostFontFamily } from '#core/text/font/catalog'
import type { FamilyFace } from '#core/text/font/faces'
import {
  fontAxes,
  fontFaceName,
  fontLegacyFaceName,
  fontTableView,
  namedInstances
} from '#core/text/font/variation'

/** The tables `describeInstalledFace` reads, for a host that reads only some of a font's tables. */
export const FACE_DESCRIPTION_TABLES = ['name', 'OS/2', 'head', 'fvar'] as const

const OS2_WEIGHT = 4
const OS2_WIDTH = 6
const OS2_SELECTION = 62
const NORMAL_WIDTH = 5
const SELECTION_ITALIC = 1
const SELECTION_OBLIQUE = 1 << 9
const HEAD_MAC_STYLE = 44
const MAC_STYLE_BOLD = 1
const MAC_STYLE_ITALIC = 1 << 1

/** A named instance of a variable font: its name, and its `wght` value or the face's weight. */
export interface InstalledInstance {
  name: string
  weight: number
}

/** A face an installed font draws, by the names and traits its font gives it. */
export interface InstalledFaceTraits {
  family: string
  style: string
  /**
   * The family and style the face is listed under, where they name another family: Windows
   * lists a face beyond regular, bold, and italic as a family of its own, as "Segoe UI Semibold"
   * "Regular". A host without the platform's listing takes them from the font's legacy names.
   */
  listed: FontFamilyStyle | null
  /** A variable font's named instances, each a face of its own. */
  instances: InstalledInstance[]
  /** The weight the font's `OS/2` table gives, so Hiragino Sans' `W3` is 300. */
  weight: number
  italic: boolean
  normalWidth: boolean
  /** The range of a variable font's `wght` axis. */
  weightAxis: [number, number] | null
}

/** An installed face a host can load: its traits, whether its outlines draw, and its handle. */
export interface InstalledFace<Handle> extends InstalledFaceTraits {
  drawable: boolean
  handle: Handle
}

/** A 16-bit field of a table, or `fallback` when the table is missing or too short for it. */
function uint16At(table: DataView | null, offset: number, fallback: number): number {
  return table && table.byteLength >= offset + 2 ? table.getUint16(offset) : fallback
}

/**
 * The traits of the face in `data`, a whole font or one of `FACE_DESCRIPTION_TABLES` only;
 * `null` when it names no family.
 */
export function describeInstalledFace(data: ArrayBuffer): InstalledFaceTraits | null {
  const names = fontFaceName(data)
  if (!names) return null
  const legacy = fontLegacyFaceName(data)
  const os2 = fontTableView(data, 'OS/2')
  const selection = uint16At(os2, OS2_SELECTION, 0)
  const macStyle = uint16At(fontTableView(data, 'head'), HEAD_MAC_STYLE, 0)
  const weightAxis = fontAxes(data)?.find((axis) => axis.tag === 'wght')
  // A font without an `OS/2` table, as old Mac fonts such as Courier are, gives its weight only
  // by `head`'s bold bit, which is how the platform's font lists read it.
  const weight = uint16At(os2, OS2_WEIGHT, (macStyle & MAC_STYLE_BOLD) !== 0 ? 700 : 400)
  return {
    family: names.family,
    style: names.style,
    listed: legacy && legacy.family !== names.family ? legacy : null,
    instances: namedInstances(data).map((instance) => ({
      name: instance.name,
      weight: instance.variations.find(({ axis }) => axis === 'wght')?.value ?? weight
    })),
    weight,
    italic:
      (selection & (SELECTION_ITALIC | SELECTION_OBLIQUE)) !== 0 ||
      (macStyle & MAC_STYLE_ITALIC) !== 0,
    normalWidth:
      uint16At(os2, OS2_WIDTH, NORMAL_WIDTH) === NORMAL_WIDTH && !namesWidth(names.style),
    weightAxis: weightAxis ? [weightAxis.min, weightAxis.max] : null
  }
}

/** The standard weight nearest to `weight`; a tie goes to the lighter one. */
function namedWeight(weight: number): number {
  return Math.min(900, Math.max(100, Math.ceil(weight / 100 - 0.5) * 100))
}

/** Whether the face draws `weight` in that slant: by its own weight, or along its weight axis. */
function drawsWeight(face: InstalledFaceTraits, weight: number, italic: boolean): boolean {
  if (face.italic !== italic) return false
  if (namedWeight(face.weight) === weight) return true
  return face.weightAxis !== null && face.weightAxis[0] <= weight && weight <= face.weightAxis[1]
}

function chooseByWeight<Face extends InstalledFaceTraits>(
  faces: readonly Face[],
  weight: number,
  italic: boolean
): Face | undefined {
  const sameSlant = faces.filter((face) => face.italic === italic)
  return (
    sameSlant.find((face) => namedWeight(face.weight) === weight) ??
    sameSlant.find((face) => drawsWeight(face, weight, italic))
  )
}

function ownNames(face: InstalledFaceTraits): string[] {
  return [face.style, ...face.instances.map((instance) => instance.name)]
}

function listedNames(face: InstalledFaceTraits): string[] {
  return [face.listed?.style ?? '', ...ownNames(face)]
}

/**
 * Whether the face is `style`: its font names it so, by its own style or a named instance, or,
 * for a style that only names a weight and slant, it draws that weight in that slant, a static
 * face at normal width. A face named apart from its weight ("Book", "Condensed Bold") is that
 * face or none. It is `chooseInstalledFace`'s rule for a host that reads faces one at a time.
 */
export function isInstalledFaceStyle(face: InstalledFaceTraits, style: string): boolean {
  const wanted = styleSpelling(style)
  if (ownNames(face).some((name) => styleSpelling(name) === wanted)) return true
  if (!namesWeight(style)) return false
  const { weight, italic } = parseFontStyle(style)
  return (face.normalWidth || face.weightAxis !== null) && drawsWeight(face, weight, italic)
}

function namedFace<Face extends InstalledFaceTraits>(
  faces: readonly Face[],
  style: string,
  names: (face: Face) => string[]
): Face | undefined {
  const wanted = styleSpelling(style)
  const named = faces.find((face) => names(face).some((name) => styleSpelling(name) === wanted))
  if (named || !namesWeight(style)) return named
  const { weight, italic } = parseFontStyle(style)
  return (
    chooseByWeight(
      faces.filter((face) => face.normalWidth),
      weight,
      italic
    ) ?? chooseByWeight(faces, weight, italic)
  )
}

function isFamily(name: string, wanted: string): boolean {
  return styleSpelling(name) === styleSpelling(wanted)
}

/** The faces of `family`: those whose font names it, and those listed under it. */
function familyFaces<Face extends InstalledFaceTraits>(faces: readonly Face[], family: string) {
  return {
    own: faces.filter((face) => isFamily(face.family, family)),
    listed: faces.filter((face) => face.listed && isFamily(face.listed.family, family))
  }
}

function familyNames(family: string): string[] {
  return uniq([family, normalizeFontFamily(family)])
}

/**
 * The installed face for a family and style, in the order the faces are given: a face or named
 * instance of that name, else, for a style that only names a weight and slant, the face of that
 * weight and slant, preferring normal width, or a variable face whose weight axis reaches it.
 * A family listed apart, such as "Segoe UI Semibold", finds its faces by the names they are
 * listed under, its style among them ("Regular"). Names compare without case or spaces.
 */
export function chooseInstalledFace<Face extends InstalledFaceTraits>(
  faces: readonly Face[],
  family: string,
  style: string
): Face | undefined {
  for (const name of familyNames(family)) {
    const { own, listed } = familyFaces(faces, name)
    const found = namedFace(own, style, ownNames) ?? namedFace(listed, style, listedNames)
    if (found) return found
  }
  return undefined
}

/** Whether `family` is installed only in faces whose outlines the renderer cannot draw. */
export function hasOnlyUndrawableFaces(
  faces: readonly InstalledFace<unknown>[],
  family: string
): boolean {
  const listed = familyNames(family).flatMap((name) => {
    const { own, listed } = familyFaces(faces, name)
    return [...own, ...listed]
  })
  return listed.length > 0 && listed.every((face) => !face.drawable)
}

/**
 * The faces an installed face lists, by its font's names: each named instance of a variable
 * font at its weight, and the face's own style unless an instance has its name. An instance
 * is italic when the face is or its name says so.
 */
export function installedFaceStyles(face: InstalledFaceTraits): FamilyFace[] {
  const styles: FamilyFace[] = face.instances.map((instance) => ({
    style: instance.name,
    weight: instance.weight,
    italic: face.italic || parseFontStyle(instance.name).italic
  }))
  const own = styleSpelling(face.style)
  if (!styles.some((listed) => styleSpelling(listed.style) === own)) {
    styles.push({ style: face.style, weight: face.weight, italic: face.italic })
  }
  return styles
}

/**
 * The families installed faces list for the font picker, by the family each font names,
 * sorted, with each style and slant once: an upright and an italic file may each name an
 * instance "Bold". Families whose name starts with a dot are the platform's own (macOS'
 * `.SF NS`) and are left out, as the platform's font menus leave them out.
 */
export function installedFamilies(faces: readonly InstalledFaceTraits[]): HostFontFamily[] {
  const families = new Map<string, { family: string; faces: FamilyFace[] }>()
  for (const face of faces) {
    if (face.family.startsWith('.')) continue
    const key = styleSpelling(face.family)
    let family = families.get(key)
    if (!family) {
      family = { family: face.family, faces: [] }
      families.set(key, family)
    }
    for (const style of installedFaceStyles(face)) {
      const listed = family.faces.some(
        (other) =>
          styleSpelling(other.style) === styleSpelling(style.style) && other.italic === style.italic
      )
      if (!listed) family.faces.push(style)
    }
  }
  return sortBy([...families.values()], [(family) => family.family])
}
