import { isEqual } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { DerivedTextGlyph } from '@open-pencil/scene-graph'
import { transformGeometryBlob } from '@open-pencil/scene-graph/copy'
import {
  GeometryCommand,
  geometryBlobBounds,
  readGeometryBlob
} from '@open-pencil/scene-graph/geometry'

import type { NoteLoss } from './fields'
import { blob, list, number, record, string, validPath } from './wire'

export type VerifyOutline = (face: RuntimeMessage, outline: Uint8Array, scalar: number) => boolean
const SPACE = Uint8Array.of(GeometryCommand.CLOSE)

// A saved layout can count Unicode scalars instead of UTF-16 units. Only switch
// when the end of its last line establishes the other indexing convention.
function scalarOffsets(text: string, lines: RuntimeValue[]): number[] | undefined | null {
  const end = number(record(lines.at(-1))?.endCharacter)
  if (end === undefined || end === text.length) return undefined
  const offsets: number[] = []
  let offset = 0
  for (const char of text) {
    offsets.push(offset)
    offset += char.length
  }
  return end === offsets.length ? offsets : null
}

function cluster(glyph: RuntimeMessage, text: string, offsets?: number[]) {
  const index = number(glyph.blobIndex),
    first = number(glyph.firstCharacter)
  if (index === undefined || first === undefined || first < 0 || !Number.isInteger(first))
    return undefined
  const start = offsets ? offsets.at(first) : first
  if (start === undefined) return undefined
  const char = text.codePointAt(start)
  if (char === undefined || (char >= 0xdc00 && char <= 0xdfff)) return undefined
  return { index, start, char }
}

// Native and imported layouts can coexist in one archive. Compare the two
// advance units against the measured lines, never the enclosing layer width.
function resolveAdvances(glyphs: DerivedTextGlyph[], lines: RuntimeValue[]) {
  let width = 0,
    pixels = 0,
    ems = 0
  for (const line of lines) width += number(record(line)?.width) ?? 0
  for (const glyph of glyphs) {
    pixels += glyph.advance ?? 0
    ems += (glyph.advance ?? 0) * glyph.fontSize
  }
  if (width > 0 && Math.abs(width - pixels) <= Math.abs(width - ems)) return
  for (const glyph of glyphs) {
    if (width <= 0) delete glyph.advance
    else if (glyph.advance !== undefined) glyph.advance *= glyph.fontSize
  }
}

function isStaleTextLayout(layout: RuntimeMessage, text: string) {
  return layout.isDirty || (layout.characters && layout.characters !== text)
}

/** The placed box, unlike the outlines, is available even with a missing font.
 * Retain it through fallback until the editor invalidates the text layout. */
export function savedTextBox(
  size: RuntimeValue,
  layout: RuntimeMessage | null | undefined,
  text: string
) {
  if (!layout || isStaleTextLayout(layout, text)) return null
  const bounds = record(size)
  const width = number(bounds?.x),
    height = number(bounds?.y)
  return width !== undefined && height !== undefined && width >= 0 && height >= 0
    ? { width, height }
    : null
}

function unsupportedLayout(data: RuntimeMessage) {
  return (number(data.truncationStartIndex) ?? -1) >= 0 || list(data.glyphPoses).length > 0
}

/** Tabular and proportional glyphs can differ by a constant horizontal bearing.
 * Compare every command and Y coordinate, rounding only the subtraction of two
 * float32 X coordinates to millionths of an em. Keep the actual placed outline. */
function silhouette(bytes: Uint8Array) {
  const shape: number[] = []
  let origin: number | undefined
  readGeometryBlob(bytes, (command, coords) => {
    shape.push(command)
    for (let i = 0; i < coords.length; i += 2) {
      origin ??= coords[i]
      shape.push(Math.round((coords[i] - origin) * 1e6), coords[i + 1])
    }
  })
  return shape.join(',')
}

function singleFace(data: RuntimeMessage) {
  const faces = list(data.fontMetaData)
  if (faces.length !== 1 || list(data.characterStyleIDs).some((id) => id !== 0)) return undefined
  return record(faces[0])
}

function compatibleFaces(source: RuntimeMessage, layout: RuntimeMessage, fontName: RuntimeValue) {
  const from = singleFace(source),
    to = singleFace(layout)
  const font = record(fontName),
    placed = record(to?.key)
  return !!(
    from &&
    to &&
    font?.family &&
    font.style &&
    placed &&
    font.family === placed.family &&
    font.style === placed.style &&
    number(from.fontWeight) &&
    from.fontWeight === to.fontWeight &&
    from.fontStyle &&
    from.fontStyle === to.fontStyle
  )
}

function sameSlots(source: RuntimeMessage, data: RuntimeMessage, text: string) {
  if (source.characters !== text || source.isDirty || unsupportedLayout(source)) return false
  const saved = list(data.glyphs),
    original = list(source.glyphs)
  if (original.length !== saved.length || saved.length < 2) return false
  const offsets = scalarOffsets(text, list(source.baselines))
  if (offsets === null || !isEqual(offsets, scalarOffsets(text, list(data.baselines)))) return false
  return original.every((entry, i) => {
    const a = record(entry),
      b = record(saved[i])
    return (
      a &&
      b &&
      a.firstCharacter === b.firstCharacter &&
      a.fontSize === b.fontSize &&
      a.styleID === b.styleID
    )
  })
}

// Never draw a partial run in place of editable text. Newlines need no ink.
function coversText(text: string, covered: Set<number>) {
  let offset = 0
  for (const char of text) {
    if (!covered.has(offset) && !/\s/u.test(char)) return false
    offset += char.length
  }
  return true
}

/** Archive-local outlines shared across placements, not a second source of text. */
export class PixsoGlyphs {
  private readonly outlines = new Map<number, Uint8Array>()
  private readonly characters = new Map<number, Set<number>>()
  private silhouettes?: Map<string, number | null>

  constructor(
    private readonly blobs: readonly RuntimeValue[],
    nodes: RuntimeValue[],
    private readonly verifyOutline?: VerifyOutline
  ) {
    // Derived rows normally omit the string. Learn which characters an outline
    // actually represents from this archive's clean, authored text records only.
    for (const value of nodes) {
      const node = record(value)
      if (node?.type !== 'TEXT' || node.phase === 'REMOVED') continue
      const data = record(node.textData),
        text = string(data?.characters)
      if (!data || !text || data.isDirty || unsupportedLayout(data)) continue
      const offsets = scalarOffsets(text, list(data.baselines))
      if (offsets === null) continue
      for (const entry of list(data.glyphs)) {
        const glyph = record(entry),
          key = glyph && cluster(glyph, text, offsets)
        if (!key) continue
        const chars = this.characters.get(key.index) ?? new Set<number>()
        chars.add(key.char)
        this.characters.set(key.index, chars)
      }
    }
  }

  private outline(index: number): Uint8Array | undefined {
    const known = this.outlines.get(index)
    if (known) return known
    const bytes = blob(this.blobs, index)
    if (!bytes) return undefined
    if (!bytes.length) return SPACE
    if (bytes[0] !== GeometryCommand.MOVE || !validPath(bytes, true)) return undefined
    // Pixso stores down-positive em coordinates; the graph uses font space.
    const path = transformGeometryBlob(bytes, 1, 0, 0, -1)
    this.outlines.set(index, path)
    return path
  }

  private matches(index: number, bytes: Uint8Array, char: number) {
    const known = this.characters.get(index)
    if (known) return known.has(char)
    if (!this.silhouettes) {
      this.silhouettes = new Map()
      for (const [id, chars] of this.characters) {
        const outline = this.outline(id)
        if (!outline || outline === SPACE) continue
        const key = silhouette(outline)
        const previous = this.silhouettes.get(key)
        const [only] = chars
        this.silhouettes.set(
          key,
          chars.size === 1 && (previous === undefined || previous === only) ? only : null
        )
      }
    }
    const match = this.silhouettes.get(silhouette(bytes))
    this.characters.set(index, new Set(match == null ? [] : [match]))
    return match === char
  }

  private placed(
    entry: RuntimeValue,
    text: string,
    offsets: number[] | undefined,
    anonymous: boolean
  ): DerivedTextGlyph | string {
    const glyph = record(entry)
    if (!glyph) return 'invalid'
    const key = cluster(glyph, text, offsets),
      pos = record(glyph.position)
    const x = number(pos?.x),
      y = number(pos?.y),
      fontSize = number(glyph.fontSize)
    if (!key || x === undefined || y === undefined || fontSize === undefined || fontSize <= 0)
      return 'invalid'
    const commandsBlob = this.outline(key.index)
    if (!commandsBlob) return 'invalid'
    if (commandsBlob === SPACE) {
      if (!/\s/u.test(String.fromCodePoint(key.char))) return 'missing-ink'
    } else if (anonymous && !this.matches(key.index, commandsBlob, key.char)) return 'unverified'
    return {
      commandsBlob,
      x,
      y,
      fontSize,
      firstCharacter: key.start,
      advance: number(glyph.advance)
    }
  }

  // A different face can have a new outline for one character. Never certify it
  // from its bounds. Use the layer's own named glyph instead, and only in the
  // same measured slot of an otherwise verified single-face placement.
  private authoredGlyph(raw: RuntimeMessage, data: RuntimeMessage, index: number, text: string) {
    const source = record(raw.textData)
    if (!source || !compatibleFaces(source, data, raw.fontName) || !sameSlots(source, data, text))
      return undefined
    const placed = record(list(data.glyphs)[index]),
      own = record(list(source.glyphs)[index])
    if (
      !placed ||
      !own ||
      number(own.advance) === undefined ||
      own.advance !== placed.advance ||
      !isEqual(own.position, placed.position)
    )
      return undefined
    const key = number(placed.blobIndex),
      id = number(own.blobIndex)
    if (key === undefined || id === undefined || this.characters.get(key)?.size !== 0)
      return undefined
    const unknown = this.outline(key),
      known = this.outline(id)
    if (!known || known === SPACE || !unknown || this.silhouettes?.has(silhouette(unknown)))
      return undefined
    const bounds = (commandsBlob: Uint8Array) => geometryBlobBounds([{ commandsBlob }])
    return isEqual(bounds(known), bounds(unknown)) ? own : undefined
  }

  private localProofFace(data: RuntimeMessage) {
    if (this.verifyOutline && !data.characters && !list(data.fallbackFonts).length)
      return singleFace(data)
    return undefined
  }

  private verifyLocalGlyph(
    face: RuntimeMessage | undefined,
    name: RuntimeMessage | undefined,
    placedName: RuntimeMessage | undefined,
    value: RuntimeValue,
    text: string,
    offsets: number[] | undefined
  ) {
    if (
      !face ||
      !name?.family ||
      !name.style ||
      name.family !== placedName?.family ||
      name.style !== placedName.style
    )
      return false
    const row = record(value)
    const key = row && cluster(row, text, offsets)
    if (!key || this.characters.get(key.index)?.size) return false
    const bytes = this.outline(key.index)
    return (
      !!bytes &&
      bytes !== SPACE &&
      this.verifyOutline?.(structuredClone(face), bytes.slice(), key.char) === true
    )
  }

  read(
    data: RuntimeMessage | null | undefined,
    text: string,
    note: NoteLoss,
    raw: RuntimeMessage
  ): DerivedTextGlyph[] | null {
    const saved = list(data?.glyphs)
    if (!data || !text || !saved.length) return null
    const reject = (reason: string) => {
      note(`text-glyphs-${reason}`)
      return null
    }
    if (isStaleTextLayout(data, text)) return reject('stale')
    if (unsupportedLayout(data)) return reject('unsupported-layout')
    const lines = list(data.baselines),
      offsets = scalarOffsets(text, lines)
    if (offsets === null) return reject('stale')
    const glyphs: DerivedTextGlyph[] = []
    const covered = new Set<number>()
    let fallback = false
    let locallyVerified = false
    const face = this.localProofFace(data)
    const name = record(raw.fontName),
      placedName = record(face?.key)
    for (const value of saved) {
      let glyph = this.placed(value, text, offsets, !data.characters)
      if (glyph === 'unverified' && !fallback) {
        const own = this.authoredGlyph(raw, data, glyphs.length, text)
        if (own) {
          glyph = this.placed(own, text, offsets, true)
          fallback = true
        }
      }
      if (
        glyph === 'unverified' &&
        this.verifyLocalGlyph(face, name, placedName, value, text, offsets)
      ) {
        glyph = this.placed(value, text, offsets, false)
        locallyVerified = true
      }
      if (typeof glyph === 'string') return reject(glyph)
      if (glyph.firstCharacter !== undefined) covered.add(glyph.firstCharacter)
      glyphs.push(glyph)
    }
    if (!coversText(text, covered)) return reject('incomplete')
    if (fallback) note('text-glyph-authored-fallback')
    if (locallyVerified) note('text-glyphs-local-proof')
    resolveAdvances(glyphs, lines)
    return glyphs
  }
}
