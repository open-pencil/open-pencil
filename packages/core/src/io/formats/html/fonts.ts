import { uniqBy } from 'es-toolkit'

import type { DesignDocument } from '@open-pencil/dom-css'
import type { HTMLEngine } from '@open-pencil/html-engine'
import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  CSS_GENERIC_FONT_FAMILIES,
  cssFontFamilyName,
  parseCSSFontFamilies
} from '@open-pencil/scene-graph/css'
import { appendAll } from '@open-pencil/std/arrays'

import { DEFAULT_FONT_FAMILY } from '#core/constants'
import { fontManager } from '#core/text/font/manager'
import { faceStyleName } from '#core/text/font/names'
import { collectGraphFontRequirements, collectNodeFontFaces } from '#core/text/requirements/collect'

import { designElements } from './elements'

interface EngineFonts {
  /** `family|style` of every face looked for, found or not. */
  faces: Set<string>
  /** `family|style` of the faces registered with the default family's face standing in. */
  standIns: Set<string>
  /** The files registered for each family, which aliases of it reuse. */
  files: Map<string, Uint8Array[]>
  /** `name|index` of every file registered under a name the engine does not know as generic. */
  aliases: Set<string>
}

const engineFonts = new WeakMap<HTMLEngine, EngineFonts>()

function fontsOf(engine: HTMLEngine): EngineFonts {
  const known = engineFonts.get(engine)
  if (known) return known
  const fonts: EngineFonts = {
    faces: new Set(),
    standIns: new Set(),
    files: new Map(),
    aliases: new Set()
  }
  engineFonts.set(engine, fonts)
  return fonts
}

/**
 * The face text in `family` and `style` draws with: the family's own, or, when the font manager
 * finds it nowhere, the default family's, as a layer draws a missing font.
 */
async function drawnFace(family: string, style: string, characters: string) {
  const own = await fontManager.loadFont(family, style, characters)
  if (own) return { face: own, standIn: false }
  const standIn =
    (await fontManager.loadFont(DEFAULT_FONT_FAMILY, style, characters)) ??
    (await fontManager.loadFont(DEFAULT_FONT_FAMILY, 'Regular', characters))
  return standIn ? { face: standIn, standIn: true } : null
}

function faceKey({ family, style }: { family: string; style: string }): string {
  return `${family}|${style}`
}

function faceOfKey(key: string): { family: string; style: string } {
  const at = key.lastIndexOf('|')
  return { family: key.slice(0, at), style: key.slice(at + 1) }
}

/**
 * Whether a face registered with a stand-in now has its own font, which the layers draw with.
 * The engine cannot drop one face, so its fonts are then registered again from the start.
 */
async function standInResolved(fonts: EngineFonts, characters: string): Promise<boolean> {
  for (const key of fonts.standIns) {
    const { family, style } = faceOfKey(key)
    if (await fontManager.loadFont(family, style, characters)) return true
  }
  return false
}

/**
 * Points CSS's generic families, such as `system-ui`, at the real families the importer sets their
 * text in. A name the engine does not take as generic, such as `-apple-system`, gets the family's
 * files registered under it instead.
 */
function mapGenericFamilies(engine: HTMLEngine, fonts: EngineFonts): void {
  for (const [name, family] of Object.entries(CSS_GENERIC_FONT_FAMILIES)) {
    const files = fonts.files.get(family) ?? []
    if (files.length === 0 || engine.setGenericFamily(name, [family])) continue
    for (const [index, file] of files.entries()) {
      if (fonts.aliases.has(`${name}|${index}`)) continue
      engine.addFont(file, name)
      fonts.aliases.add(`${name}|${index}`)
    }
  }
}

/**
 * Registers in the engine the faces the text layers of `graph` use, loaded through the font
 * manager, so the engine breaks lines in the fonts the layers draw with. Each face is registered
 * under the family its layers name, which also covers a face the font manager stood in for.
 * Returns whether the engine got a face it did not have, so a layout made before needs redoing.
 */
export async function registerLayerFonts(engine: HTMLEngine, graph: SceneGraph): Promise<boolean> {
  const pageIds = graph.getPages().map((page) => page.id)
  const { nodes, characters } = collectGraphFontRequirements(graph, pageIds)
  let fonts = fontsOf(engine)
  const wanted = uniqBy(nodes.flatMap(collectNodeFontFaces), faceKey)
  let reset = false
  if (await standInResolved(fonts, characters)) {
    // Every face looked for so far, so earlier documents keep laying out in theirs.
    appendAll(wanted, [...fonts.faces].map(faceOfKey))
    engine.resetFonts()
    engineFonts.delete(engine)
    fonts = fontsOf(engine)
    reset = true
  }
  let added = false
  for (const face of uniqBy(wanted, faceKey).filter((face) => !fonts.faces.has(faceKey(face)))) {
    if (await registerFace(engine, fonts, face, characters)) added = true
  }
  if (added) mapGenericFamilies(engine, fonts)
  return added || reset
}

/** Registers the face text in `face` draws with, under its family; returns whether there was one. */
async function registerFace(
  engine: HTMLEngine,
  fonts: EngineFonts,
  face: { family: string; style: string },
  characters: string
): Promise<boolean> {
  fonts.faces.add(faceKey(face))
  const drawn = await drawnFace(face.family, face.style, characters)
  if (!drawn) return false
  if (drawn.standIn) fonts.standIns.add(faceKey(face))
  // A web font split by `unicode-range` lays out with every file it has, as its text draws.
  const shards = drawn.standIn ? [] : fontManager.shardData(face.family, face.style)
  for (const data of [drawn.face, ...shards]) {
    const file = new Uint8Array(data)
    engine.addFont(file, face.family)
    fonts.files.set(face.family, [...(fonts.files.get(face.family) ?? []), file])
  }
  return true
}

/**
 * Gives the engine the default family as its generic families before it lays a page out, as a
 * browser always has a font to fall back to. The engine sets no line without a font, so a page
 * whose text names none it has would otherwise lose its inline boxes and images along with it.
 */
export async function registerFallbackFont(engine: HTMLEngine): Promise<void> {
  const fonts = fontsOf(engine)
  const face = { family: DEFAULT_FONT_FAMILY, style: 'Regular' }
  if (fonts.faces.has(faceKey(face))) return
  if (await registerFace(engine, fonts, face, '')) mapGenericFamilies(engine, fonts)
}

function textOf(styled: DesignDocument): string {
  const parts: string[] = []
  const walk = (nodes: DesignDocument['children']) => {
    for (const node of nodes) {
      if (node.type === 'text') parts.push(node.text)
      else walk(node.children)
    }
  }
  walk(styled.children)
  return parts.join('')
}

/**
 * The family the platform draws a CSS generic family in, given a name of a `font-family` list
 * that a browser may read as one, such as `sans-serif` or `-apple-system`; null for a family's own
 * name, and for a generic the platform names no family for. A host whose engine sees the system's
 * fonts answers it as that engine picks, as the desktop app does through fontique.
 */
export type GenericFontFamily = (name: string) => Promise<string | null>

/** Looks families up once each. */
interface FamilyLookups {
  available: Map<string, Promise<boolean>>
  generics: Map<string, Promise<string | null>>
}

function genericOf(
  name: string,
  genericFamily: GenericFontFamily,
  { generics }: FamilyLookups
): Promise<string | null> {
  let family = generics.get(name)
  if (!family) {
    family = genericFamily(name)
    generics.set(name, family)
  }
  return family
}

function hasFace(
  family: string,
  { weight, italic }: RequestedFace,
  characters: string,
  { available }: FamilyLookups
): Promise<boolean> {
  const style = faceStyleName(family, weight, italic)
  let found = available.get(`${family}|${style}`)
  if (!found) {
    found = fontManager.loadFont(family, style, characters).then((face) => face !== null)
    available.set(`${family}|${style}`, found)
  }
  return found
}

/**
 * The family a `font-family` list sets text in, as a browser picks it: the first one there is a
 * font for, the page's own first. With `genericFamily`, generic families are the ones the platform
 * draws them in, taken as they are, as the engine drew the page in them, and a list with none
 * there is a font for falls to the platform's `sans-serif`, as Blitz's does. Without it, they
 * are the importer's own (`CSS_GENERIC_FONT_FAMILIES`), and the last resort the default family,
 * so text names a font that loads, which the engine lays out in.
 */
async function availableFamily(
  face: RequestedFace,
  characters: string,
  lookups: FamilyLookups,
  pageFamilies: PageFontFamilies,
  genericFamily: GenericFontFamily | undefined
): Promise<string> {
  for (const candidate of parseCSSFontFamilies(face.list)) {
    if (genericFamily && !candidate.quoted) {
      const generic = await genericOf(candidate.name, genericFamily, lookups)
      if (generic) return generic
    }
    const family = genericFamily ? candidate.name : cssFontFamilyName(candidate)
    // CSS matches family names without regard to ASCII case.
    const declared = pageFamilies.get(family.toLowerCase())
    if (declared) return declared
    if (await hasFace(family, face, characters, lookups)) return family
  }
  const fallback = genericFamily && (await genericOf('sans-serif', genericFamily, lookups))
  return fallback || DEFAULT_FONT_FAMILY
}

/** A text's `font-family` list and the face it asks for from it. */
interface RequestedFace {
  list: string
  weight: number
  italic: boolean
}

/** The families a page's `@font-face` rules declare, by their lowercase names. */
export type PageFontFamilies = ReadonlyMap<string, string>

function requestedFace(style: Record<string, string>, list: string): RequestedFace {
  const weight = Number.parseFloat(style['font-weight'] ?? '')
  return {
    list,
    weight: Number.isFinite(weight) ? weight : 400,
    italic: /italic|oblique/i.test(style['font-style'] ?? '')
  }
}

/** A family name as a quoted CSS string. */
function quotedFamily(family: string): string {
  return `"${family.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

/**
 * Sets each element's computed `font-family` to the one family its text is set in, as
 * `availableFamily` picks it, so the layers built from the document name fonts that load.
 */
export async function resolvePageFontFamilies(
  styled: DesignDocument,
  pageFamilies: PageFontFamilies = new Map(),
  genericFamily?: GenericFontFamily
): Promise<void> {
  const elements = designElements(styled.children).filter(
    (element) => element.computedStyle?.['font-family'] !== undefined
  )
  const characters = textOf(styled)
  const lookups: FamilyLookups = { available: new Map(), generics: new Map() }
  const resolved = new Map<string, Promise<string>>()
  for (const element of elements) {
    const style = element.computedStyle
    const list = style?.['font-family']
    if (!style || list === undefined) continue
    const face = requestedFace(style, list)
    const key = `${list}|${face.weight}|${face.italic}`
    let family = resolved.get(key)
    if (!family) {
      family = availableFamily(face, characters, lookups, pageFamilies, genericFamily)
      resolved.set(key, family)
    }
    style['font-family'] = quotedFamily(await family)
  }
}
