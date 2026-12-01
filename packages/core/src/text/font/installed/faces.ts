/**
 * Installed faces by the names and traits their own fonts give them, and the one rule that picks
 * the face a document's family and style ask for, whichever host lists the fonts.
 */

import { uniq } from 'es-toolkit'

import {
  type FontFamilyStyle,
  namesWeight,
  namesWidth,
  normalizeFontFamily,
  parseFontStyle,
  styleSpelling
} from '@open-pencil/scene-graph/font-style'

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
const MAC_STYLE_ITALIC = 1 << 1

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
  instances: string[]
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
  return {
    family: names.family,
    style: names.style,
    listed: legacy && legacy.family !== names.family ? legacy : null,
    instances: namedInstances(data).map((instance) => instance.name),
    weight: uint16At(os2, OS2_WEIGHT, 400),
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

function ownNames(face: InstalledFaceTraits): string[] {
  return [face.style, ...face.instances]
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
 * The installed face for a family and style, the closest by `installedFaceRank`, in the order
 * the faces are given. A family listed apart, such as "Segoe UI Semibold", finds its faces by the names they are
 * listed under, its style among them ("Regular"). Names compare without case or spaces.
 */
export function chooseInstalledFace<Face extends InstalledFaceTraits>(
  faces: readonly Face[],
  family: string,
  style: string
): Face | undefined {
  for (const name of familyNames(family)) {
    const { own, listed } = familyFaces(faces, name)
    const found = closestFace(own, style, ownNames) ?? closestFace(listed, style, listedNames)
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
