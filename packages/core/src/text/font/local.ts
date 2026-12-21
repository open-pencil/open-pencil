import { compact, differenceWith, groupBy, uniqBy } from 'es-toolkit'
import { createNanoEvents } from 'nanoevents'

import { normalizeFontFamily, styleSpelling } from '@open-pencil/scene-graph/font-style'

import { IS_BROWSER } from '#core/constants'
import type { FamilyFace } from '#core/text/font/faces'
import {
  describeInstalledFace,
  installedFaceRank,
  installedFaceStyles,
  variableFamilyRank,
  type InstalledFaceTraits
} from '#core/text/font/installed/faces'
import { SharedReads } from '#core/text/font/reads'
import type { FontInfo, LocalFontAccessState } from '#core/text/font/sources'
import { listedLocalFont } from '#core/text/font/style'
import {
  fontFaceName,
  namedInstances,
  statNamer,
  type NamedInstance
} from '#core/text/font/variation'

/** The fonts installed in the browser's system, read through the Local Font Access API. */
export class LocalFonts {
  private fonts: FontInfo[] | null = null
  private state: LocalFontAccessState = IS_BROWSER ? 'prompt' : 'unsupported'
  private readonly requests = new SharedReads()
  private readonly ownNames = new OwnFaceNames()

  accessState(): LocalFontAccessState {
    return this.state
  }

  /** The installed fonts, once access was asked for; `null` before. */
  list(): FontInfo[] | null {
    return this.fonts
  }

  /** Asks for access and lists the installed fonts, one entry per family and style. */
  async requestAccess(): Promise<FontInfo[]> {
    if (!IS_BROWSER || !window.queryLocalFonts) {
      this.state = 'unsupported'
      this.fonts = []
      return []
    }
    try {
      const fonts = await window.queryLocalFonts()
      const seen = new Set<string>()
      const result: FontInfo[] = []
      for (const f of fonts) {
        const key = `${f.family}|${f.style}`
        if (seen.has(key)) continue
        seen.add(key)
        result.push({
          family: f.family,
          fullName: f.fullName,
          style: f.style,
          postscriptName: f.postscriptName
        })
      }
      this.fonts = result
      this.state = 'granted'
      return result
    } catch {
      this.fonts = []
      this.state = 'denied'
      return []
    }
  }

  /**
   * The family and style the font of a face read for `family` and `style` names it with, as
   * Figma names it: Windows lists Segoe UI Variable's "Bold Display" as "Segoe UI Variable
   * Display" / "Display Bold". `undefined` until that face is read.
   */
  ownFace(family: string, style: string): OwnFace | undefined {
    return this.ownNames.ownFace(family, style)
  }

  /** The families the fonts read so far name themselves, where they are listed under others. */
  ownFamilies(): string[] {
    return this.ownNames.families()
  }

  /** The faces of a family the fonts read so far name themselves; `null` for none. */
  ownFamilyFaces(family: string): FamilyFace[] | null {
    return this.ownNames.familyFaces(family)
  }

  /** Calls the listener whenever a font read names a family or face not known before. */
  onOwnFamiliesChanged(listener: () => void): () => void {
    return this.ownNames.onChange(listener)
  }

  /**
   * Lists the installed fonts again, once access is granted, as after a font was installed
   * meanwhile; whether the list changed. Listing reads no font files.
   */
  async refresh(): Promise<boolean> {
    if (this.state !== 'granted') return false
    const listed = (fonts: readonly FontInfo[] | null) =>
      (fonts ?? []).map((font) => `${font.family}|${font.style}`).join('\n')
    const before = listed(this.fonts)
    const changed = listed(await this.requestAccess()) !== before
    // A font removed or replaced takes the names it taught with it.
    if (changed) this.ownNames.forget()
    return changed
  }

  /** A face's bytes, once access is granted. */
  read(family: string, style?: string): Promise<ArrayBuffer | null> {
    if (!IS_BROWSER || !window.queryLocalFonts) return Promise.resolve(null)
    if (this.state !== 'granted') return Promise.resolve(null)
    // A query answers with a new blob, and so new bytes, every time; the face decides the match.
    return this.requests.read(`${family}|${style ?? ''}`, () => this.query(family, style))
  }

  private async query(family: string, style?: string): Promise<ArrayBuffer | null> {
    try {
      const fonts = await window.queryLocalFonts?.()
      if (!fonts) return null
      return await readLocalFace(fonts, family, style, this.ownNames)
    } catch (e) {
      console.warn(`Local font access failed for "${family}" ${style ?? ''}:`, e)
      return null
    }
  }
}

async function fontBytes(font: FontData): Promise<ArrayBuffer> {
  return (await font.blob()).arrayBuffer()
}

/**
 * The bytes of the local face for a family and style: the face listed under the family, else
 * the face whose font names itself that family and style, else the face listed under the name
 * the family normalizes to ("Inter Variable" → "Inter"). The font's own names come before the
 * normalized name, since "Segoe UI Variable" is a family of its own, not Segoe UI.
 */
export async function readLocalFace(
  fonts: FontData[],
  family: string,
  style?: string,
  ownNames = new OwnFaceNames()
): Promise<ArrayBuffer | null> {
  const read = async (font: FontData) => {
    const generation = ownNames.generation
    const data = await fontBytes(font)
    await ownNames.learnFamily(fonts, font, data, { family, style, listed: true }, generation)
    return data
  }
  const listed = listedLocalFont(fonts, family, style)
  if (listed) return read(listed)
  const named = style ? await ownNames.find(fonts, family, style) : null
  if (named) return named
  const normalized = normalizeFontFamily(family)
  const fallback = normalized === family ? undefined : listedLocalFont(fonts, normalized, style)
  return fallback ? read(fallback) : null
}

/** The family and style a face was read for, and whether a listed face had those names. */
interface LocalFaceRequest {
  family: string
  style?: string
  listed: boolean
}

/** A face by the family and style its own font names it with. */
export interface OwnFace {
  family: string
  style: string
}

function faceKey(family: string, style: string): string {
  return `${styleSpelling(family)}|${styleSpelling(style)}`
}

/**
 * The named instance a variable font's listed face stands for: the one of its name, else the
 * one whose STAT name it is, as Windows names instances ("Display Bold" for "Bold Display").
 */
function listedInstance(data: ArrayBuffer, style: string): NamedInstance | undefined {
  const instances = namedInstances(data)
  const wanted = styleSpelling(style)
  const named = instances.find((instance) => styleSpelling(instance.name) === wanted)
  if (named) return named
  const statName = statNamer(data)
  return statName
    ? instances.find((instance) => styleSpelling(statName(instance.variations)) === wanted)
    : undefined
}

/** The faces a font file names, by its own names, as every host lists installed faces. */
function ownFaces(data: ArrayBuffer): FamilyFace[] {
  const traits = describeInstalledFace(data)
  return traits ? installedFaceStyles(traits) : []
}

/**
 * Finds a face by the names its own font gives it, for a face the platform lists under other
 * names. Windows groups families by weight, width, and slant alone, so it lists Segoe UI
 * Variable's optical sizes as families of their own ("Segoe UI Variable Display"), with styles
 * in another order ("Display Bold" for the font's "Bold Display"), and Sitka's as "Sitka Banner"
 * and the rest, while the font, and Figma, name the family "Segoe UI Variable" and "Sitka".
 * Remembered names let the reader skip faces that cannot improve the match.
 */
export class OwnFaceNames {
  private readonly names = new Map<string, InstalledFaceTraits | null>()
  private readonly ownFaces = new Map<string, OwnFace>()
  private readonly ownFamilies = new Map<string, { family: string; faces: FamilyFace[] }>()
  private readonly events = createNanoEvents<{ change: () => void }>()
  private learned = 0

  /** Counts `forget` calls: what was read before the last one is not learned. */
  get generation(): number {
    return this.learned
  }

  /**
   * Records what the font of a face read for a request names it and its family's faces, then
   * reads one listed face of each other file the family lists, so its faces are all known: an
   * italic file is listed apart from its roman one, as Sitka's two are. A file that fails to
   * read is skipped; nothing read before the names were last forgotten (`generation`) is kept.
   */
  async learnFamily(
    fonts: FontData[],
    font: FontData,
    data: ArrayBuffer,
    request: LocalFaceRequest,
    generation: number
  ): Promise<void> {
    if (generation !== this.learned) return
    const family = this.learn(fonts, font, data, request)
    if (family === null) return
    for (const sibling of candidatesFor(fonts, family, '')) {
      if (this.names.has(sibling.postscriptName) || this.ownFace(sibling.family, sibling.style)) {
        continue
      }
      const bytes = await fontBytes(sibling).catch(() => null)
      if (generation !== this.learned) return
      if (!bytes) continue
      this.remember(sibling, bytes)
      const listed = { family: sibling.family, style: sibling.style, listed: true }
      this.learn(fonts, sibling, bytes, listed)
    }
  }

  /**
   * Records the names the font of a face read for a request gives the face, where they differ
   * from the listed ones, and, where it names a family other than the one it is listed under,
   * that family's faces in the file and the names of the listed faces the file holds. The
   * request takes the listed face's names when the face was found by them (`listed`), else
   * only a named instance of the request's own name: a face found by its weight axis is not it.
   * Returns the family the font names when it is listed under another.
   */
  private learn(
    fonts: FontData[],
    font: FontData,
    data: ArrayBuffer,
    request: LocalFaceRequest
  ): string | null {
    const own = fontFaceName(data)
    if (!own) return null
    const face = { family: own.family, style: listedInstance(data, font.style)?.name ?? own.style }
    this.translate(font.family, font.style, face)
    const { family, style } = request
    if (style !== undefined) {
      const named = listedInstance(data, style)?.name
      if (named) this.translate(family, style, { family: own.family, style: named })
      else if (request.listed) this.translate(family, style, face)
    }
    if (styleSpelling(own.family) === styleSpelling(font.family)) return null

    // The file's other instances the platform lists, by the full name it gives each: the
    // font's family and the instance's STAT name ("Segoe UI Variable Display Bold"). A family
    // that only begins with the font's, as Inter Tight begins with Inter, has other names. A
    // full name two instances share, as STAT names an instance without a value of its own,
    // places the listed face in this file without naming which instance it is.
    const statName = statNamer(data)
    const fullNames = new Map(
      Object.entries(
        groupBy(
          namedInstances(data).flatMap((instance) =>
            uniqBy(
              compact([instance.name, statName?.(instance.variations)]).map((name) => ({
                fullName: styleSpelling(`${own.family} ${name}`),
                instance
              })),
              (entry) => entry.fullName
            )
          ),
          (entry) => entry.fullName
        )
      )
    )
    for (const sibling of candidatesFor(fonts, own.family, '')) {
      const named = fullNames.get(styleSpelling(sibling.fullName))
      if (!named || sibling === font) continue
      if (!this.names.has(sibling.postscriptName)) this.remember(sibling, data)
      if (named.length > 1) continue
      const style = named[0].instance.name
      this.translate(sibling.family, sibling.style, { family: own.family, style })
    }

    const known = this.ownFamilies.get(styleSpelling(own.family)) ?? {
      family: own.family,
      faces: []
    }
    const added = differenceWith(
      ownFaces(data),
      known.faces,
      (candidate, face) =>
        styleSpelling(candidate.style) === styleSpelling(face.style) &&
        candidate.italic === face.italic
    )
    if (added.length > 0) {
      for (const face of added) known.faces.push(face)
      this.ownFamilies.set(styleSpelling(own.family), known)
      this.events.emit('change')
    }
    return own.family
  }

  /** Records a listed family and style's own names, where they differ. */
  private translate(family: string, style: string, own: OwnFace): void {
    if (faceKey(family, style) !== faceKey(own.family, own.style)) {
      this.ownFaces.set(faceKey(family, style), own)
    }
  }

  /** Forgets every name learned, as after the installed fonts changed. */
  forget(): void {
    this.learned++
    this.names.clear()
    this.ownFaces.clear()
    const had = this.ownFamilies.size > 0
    this.ownFamilies.clear()
    if (had) this.events.emit('change')
  }

  ownFace(family: string, style: string): OwnFace | undefined {
    return this.ownFaces.get(faceKey(family, style))
  }

  families(): string[] {
    return [...this.ownFamilies.values()].map((known) => known.family)
  }

  familyFaces(family: string): FamilyFace[] | null {
    const known = this.ownFamilies.get(styleSpelling(family))
    return known ? [...known.faces] : null
  }

  onChange(listener: () => void): () => void {
    return this.events.on('change', listener)
  }

  /**
   * The face of the family closest to `style` by `installedFaceRank`, as every host picks one:
   * the faces are read one at a time, and the first named so ends the search. A face that cannot
   * be read is passed over; the error of the first is thrown only when no face was found.
   */
  async find(fonts: FontData[], family: string, style: string): Promise<ArrayBuffer | null> {
    const generation = this.learned
    let closest: { font: FontData; data: ArrayBuffer; rank: number } | null = null
    let unread: { error: unknown } | null = null
    for (const font of candidatesFor(fonts, family, style)) {
      const known = this.names.get(font.postscriptName)
      if (known === null) continue
      if (known) {
        const rank = faceRank(known, font, family, style)
        if (rank === null || (closest && rank >= closest.rank)) continue
      }
      let data: ArrayBuffer
      try {
        data = await fontBytes(font)
      } catch (error) {
        unread ??= { error }
        continue
      }
      // A replacement can keep the listed names and PostScript name but lose its weight axis.
      // Rank the bytes we will return, even when cached traits suggested this face.
      const names =
        generation === this.learned ? this.remember(font, data) : describeInstalledFace(data)
      const rank = names && faceRank(names, font, family, style)
      if (rank === null || (closest && rank >= closest.rank)) continue
      closest = { font, data, rank }
      if (rank === 0) break
    }
    if (!closest) {
      if (unread) throw unread.error
      return null
    }
    const request = { family, style, listed: false }
    await this.learnFamily(fonts, closest.font, closest.data, request, generation)
    return closest.data
  }

  private remember(font: FontData, data: ArrayBuffer): InstalledFaceTraits | null {
    const names = describeInstalledFace(data)
    this.names.set(font.postscriptName, names)
    return names
  }
}

/**
 * The faces that may be the family's: those listed under it or under a longer name that starts
 * with it, as Windows extends a family's name with the names of its optical sizes. A face whose
 * full name holds the family's and style's words goes first, only so fewer files are read; the
 * font's own names decide the match.
 */
function candidatesFor(fonts: FontData[], family: string, style: string): FontData[] {
  const wanted = styleSpelling(family)
  const words = nameWords(`${family} ${style}`)
  return fonts
    .filter((font) => styleSpelling(font.family).startsWith(wanted))
    .toSorted(
      (a, b) => Number(nameWords(b.fullName) === words) - Number(nameWords(a.fullName) === words)
    )
}

function nameWords(name: string): string {
  return compact(name.toLowerCase().split(/\s+/u)).toSorted().join(' ')
}

/**
 * How closely the face is `style` of the family. A name a .fig file gives a variable
 * font comes after the listed and actual family names.
 */
function faceRank(
  names: InstalledFaceTraits,
  font: FontData,
  family: string,
  style: string
): number | null {
  const wanted = styleSpelling(family)
  return styleSpelling(font.family) === wanted || styleSpelling(names.family) === wanted
    ? installedFaceRank(names, style)
    : variableFamilyRank(names, family, style)
}
