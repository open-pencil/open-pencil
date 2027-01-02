/**
 * Installed faces by the names and traits their own fonts give them, and the one rule that picks
 * the face a document's family and style ask for, whichever host lists the fonts.
 */

import { sortBy, uniq } from 'es-toolkit'

import {
  type FontFaceStyle,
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
  fontFamilyNames,
  fontLegacyFaceName,
  fontPostScriptName,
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
  /** The PostScript name the instance is known by, as `namedInstances` gives it. */
  postscriptName: string
  weight: number
}

/** A face an installed font draws, by the names and traits its font gives it. */
export interface InstalledFaceTraits {
  family: string
  /**
   * The family's other names in the font, on other platforms and in other languages, which a
   * document may name it by: macOS knows SF's system font as `.SF NS`, its Windows name being
   * "System Font".
   */
  aliases: string[]
  style: string
  /** The PostScript name the font gives the face, which design files name faces by. */
  postscriptName: string | null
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
    aliases: fontFamilyNames(data).filter((name) => !isFamily(name, names.family)),
    style: names.style,
    postscriptName: fontPostScriptName(data),
    listed: legacy && legacy.family !== names.family ? legacy : null,
    instances: namedInstances(data).map((instance) => ({
      name: instance.name,
      postscriptName: instance.postscriptName,
      weight: instance.variations.find(({ axis }) => axis === 'wght')?.value ?? weight
    })),
    weight,
    // Some italic files set none of the italic bits and say so only by name: macOS'
    // `SFNSMonoItalic.ttf` marks itself regular and names its faces "Light Italic" and so on.
    italic:
      (selection & (SELECTION_ITALIC | SELECTION_OBLIQUE)) !== 0 ||
      (macStyle & MAC_STYLE_ITALIC) !== 0 ||
      parseFontStyle(names.style).italic,
    normalWidth:
      uint16At(os2, OS2_WIDTH, NORMAL_WIDTH) === NORMAL_WIDTH && !namesWidth(names.style),
    weightAxis: weightAxis ? [weightAxis.min, weightAxis.max] : null
  }
}

/**
 * The drawable installed face a PostScript name names, as `loadInstalledFace` loads it, with
 * the weight and slant it draws at: a face's own, or a variable font's named instance, which is
 * italic where its face is; `null` when none is it.
 */
export function installedPostScriptFace<Handle>(
  installed: readonly InstalledFace<Handle>[],
  postscriptName: string
): FontFaceStyle | null {
  // A face whose outlines cannot be drawn leaves the name to a bundled face that can.
  const faces = installed.filter((face) => face.drawable)
  for (const face of faces) {
    const instance = face.instances.find((named) => named.postscriptName === postscriptName)
    if (instance) {
      const italic = face.italic || parseFontStyle(instance.name).italic
      return { family: face.family, style: instance.name, weight: instance.weight, italic }
    }
  }
  const face = faces.find((candidate) => candidate.postscriptName === postscriptName)
  return face
    ? { family: face.family, style: face.style, weight: face.weight, italic: face.italic }
    : null
}

/** The standard weight nearest to `weight`; a tie goes to the lighter one. */
function namedWeight(weight: number): number {
  return Math.min(900, Math.max(100, Math.ceil(weight / 100 - 0.5) * 100))
}

function ownNames(face: InstalledFaceTraits): string[] {
  return [face.style, ...face.instances.map((instance) => instance.name)]
}

function listedNames(face: InstalledFaceTraits): string[] {
  return [face.listed?.style ?? '', ...ownNames(face)]
}

/** Ranks for a face whose weight is the style's, or whose weight axis reaches it. */
const DRAWS_WEIGHT = 1
const ON_WEIGHT_AXIS = 2
/** Added for a face at another width, which only stands in when no normal-width face does. */
const OTHER_WIDTH = 2

/**
 * How closely a face is `style`, lower being closer, by the rule every host picks installed
 * faces by; `null` when it is not that style at all. A face its font names so, by its own
 * style or a named instance (`names`), ranks first: for a style that names a weight and slant,
 * only in that slant, as an italic file may name an instance "Bold". Else, for such a style,
 * a face of that slant whose weight is the style's, then one whose weight axis reaches it,
 * each at normal width before another width. A face named apart from its weight ("Book",
 * "Condensed Bold") is that style or none.
 */
export function installedFaceRank(
  face: InstalledFaceTraits,
  style: string,
  names: readonly string[] = ownNames(face)
): number | null {
  const wanted = styleSpelling(style)
  const weightOnly = namesWeight(style)
  const { weight, italic } = parseFontStyle(style)
  const named = names.some(
    (name) =>
      styleSpelling(name) === wanted &&
      (!weightOnly || (face.italic || parseFontStyle(name).italic) === italic)
  )
  if (named) return 0
  if (!weightOnly || face.italic !== italic) return null
  const width = face.normalWidth ? 0 : OTHER_WIDTH
  if (namedWeight(face.weight) === weight) return DRAWS_WEIGHT + width
  const axis = face.weightAxis
  return axis && axis[0] <= weight && weight <= axis[1] ? ON_WEIGHT_AXIS + width : null
}

/** The face that ranks closest to `style`, the first given of those that rank alike. */
function closestFace<Face extends InstalledFaceTraits>(
  faces: readonly Face[],
  style: string,
  names: (face: Face) => string[]
): Face | undefined {
  let closest: { face: Face; rank: number } | undefined
  for (const face of faces) {
    const rank = installedFaceRank(face, style, names(face))
    if (rank !== null && (!closest || rank < closest.rank)) closest = { face, rank }
  }
  return closest?.face
}

function isFamily(name: string, wanted: string): boolean {
  return styleSpelling(name) === styleSpelling(wanted)
}

/**
 * The faces of `family`: those whose font names it, those whose font gives it as another name
 * of their family, and those listed under it.
 */
function familyFaces<Face extends InstalledFaceTraits>(faces: readonly Face[], family: string) {
  return {
    own: faces.filter((face) => isFamily(face.family, family)),
    aliased: faces.filter((face) => face.aliases.some((alias) => isFamily(alias, family))),
    listed: faces.filter((face) => face.listed && isFamily(face.listed.family, family))
  }
}

function familyNames(family: string): string[] {
  return uniq([family, normalizeFontFamily(family)])
}

/** A .fig file drops the separate "Variable" suffix. An optical size is not that suffix. */
function variableFamily(face: InstalledFaceTraits, family: string): boolean {
  return (
    face.weightAxis !== null &&
    /\sVariable$/iu.test(face.family) &&
    isFamily(normalizeFontFamily(face.family), family)
  )
}

/** A browser reads one face at a time. Even a named variable instance ranks after an exact family. */
export function variableFamilyRank(
  face: InstalledFaceTraits,
  family: string,
  style: string
): number | null {
  if (!variableFamily(face, family)) return null
  const rank = installedFaceRank(face, style)
  return rank === null ? null : ON_WEIGHT_AXIS + OTHER_WIDTH + 1 + rank
}

/** A platform's short list for a family, or the complete set of installed faces. */
export type InstalledFaceScope = 'family' | 'catalog'

/**
 * The installed face for a family and style, the closest by `installedFaceRank`, in the order
 * the faces are given. Faces whose font names the family come first, then those whose font gives
 * it as another name, as macOS names SF `.SF NS`. A family listed apart, such as "Segoe UI
 * Semibold", finds its faces by the names they are listed under, its style among them
 * ("Regular"). Only then try a variable font by the name a .fig file gives it.
 * Names compare without case or spaces.
 */
export function chooseInstalledFace<Face extends InstalledFaceTraits>(
  faces: readonly Face[],
  family: string,
  style: string,
  scope: InstalledFaceScope = 'catalog'
): Face | undefined {
  for (const name of familyNames(family)) {
    const { own, aliased, listed } = familyFaces(faces, name)
    const found =
      closestFace(own, style, ownNames) ??
      closestFace(aliased, style, ownNames) ??
      closestFace(listed, style, listedNames)
    if (found) return found
  }
  // A file listed under a different family can still name the requested family exactly.
  if (scope === 'family') return undefined
  return closestFace(
    faces.filter((face) => variableFamily(face, family)),
    style,
    ownNames
  )
}

/** Whether `family` is installed only in faces whose outlines the renderer cannot draw. */
export function hasOnlyUndrawableFaces(
  faces: readonly InstalledFace<unknown>[],
  family: string,
  scope: InstalledFaceScope = 'catalog'
): boolean {
  const listed = familyNames(family).flatMap((name) => {
    const { own, aliased, listed } = familyFaces(faces, name)
    return [...own, ...aliased, ...listed]
  })
  if (scope === 'catalog') {
    for (const face of faces) if (variableFamily(face, family)) listed.push(face)
  }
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
 * instance "Bold". Families with a name that starts with a dot are the platform's own (macOS'
 * `.SF NS`, whose Windows name is "System Font") and are left out, as its font menus leave them.
 */
export function installedFamilies(faces: readonly InstalledFaceTraits[]): HostFontFamily[] {
  const families = new Map<string, { family: string; faces: FamilyFace[] }>()
  for (const face of faces) {
    if ([face.family, ...face.aliases].some((name) => name.startsWith('.'))) continue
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
