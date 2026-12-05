import type { FontVariation } from '@open-pencil/scene-graph'
import type { VisualBounds } from '@open-pencil/scene-graph/geometry'

import { fontManager } from '#core/text/font/manager'

import {
  fontInstance,
  glyphBox,
  glyphCommands,
  harfBuzzFont,
  harfBuzzTable,
  isHarfBuzzLoaded,
  loadHarfBuzz,
  shapeText,
  type HarfBuzzFont,
  type HarfBuzzInstance,
  type OutlineCommand,
  type ShapingOptions
} from './harfbuzz'

export type { OutlineCommand } from './harfbuzz'

/** Outline commands drawn in units of `size`, such as a keycap or checkbox, scaled to pixels. */
export function scaledOutline(commands: readonly OutlineCommand[], size: number): OutlineCommand[] {
  return commands.map((command) => {
    const scaled: OutlineCommand = { type: command.type }
    for (const key of ['x', 'y', 'x1', 'y1', 'x2', 'y2'] as const) {
      const value = command[key]
      if (value !== undefined) scaled[key] = value * size
    }
    return scaled
  })
}

export interface GlyphOutlineProbe {
  family: string
  style: string
  unitsPerEm: number
  commandCount: number
  firstGlyphCommandSample: OutlineCommand[]
}

interface ParsedFontCacheEntry {
  bytes: ArrayBuffer
  font: HarfBuzzFont | null
}

const parsedFontCache = new Map<string, ParsedFontCacheEntry>()

/** Shards of a style, read only to tell which one maps a character. */
const shardFontCache = new WeakMap<ArrayBuffer, HarfBuzzFont | null>()

/** Whether a shard of a style, one of `FontManager.shardData`'s files, maps `character`. */
export function shardCovers(data: ArrayBuffer, character: string): boolean {
  return shardGlyph(data, character) !== null
}

/** The glyph a shard of a style maps `character` to, with the shard as HarfBuzz reads it. */
function shardGlyph(
  data: ArrayBuffer,
  character: string
): { shard: HarfBuzzFont; glyph: number } | null {
  if (!isHarfBuzzLoaded()) return null
  const shard = shardFont(data)
  const glyph = shard ? glyphIndex(shard, character) : 0
  return shard && glyph !== 0 ? { shard, glyph } : null
}

function shardFont(data: ArrayBuffer): HarfBuzzFont | null {
  let parsed = shardFontCache.get(data)
  if (parsed === undefined) {
    parsed = harfBuzzFont(data)
    shardFontCache.set(data, parsed)
  }
  return parsed
}

/** A loaded face as HarfBuzz reads it, parsed once per file; null until it and HarfBuzz load. */
export function getParsedFont(family: string, style: string): HarfBuzzFont | null {
  if (!isHarfBuzzLoaded()) return null
  const key = `${family}|${style}`
  const bytes = fontManager.loadedData(family, style)
  if (!bytes) return null
  const cached = parsedFontCache.get(key)
  if (cached?.bytes === bytes) return cached.font
  const font = harfBuzzFont(bytes)
  parsedFontCache.set(key, { bytes, font })
  return font
}

/** The glyph the font maps a character to, 0 (`.notdef`) when it has none. */
export function glyphIndex(parsed: HarfBuzzFont, character: string): number {
  const codePoint = character.codePointAt(0)
  if (codePoint === undefined) return 0
  let glyph = parsed.glyphIds.get(codePoint)
  if (glyph === undefined) {
    glyph = parsed.font.glyph(codePoint) ?? 0
    parsed.glyphIds.set(codePoint, glyph)
  }
  return glyph
}

/** A glyph's advance in the font's default instance, in font units. */
function glyphAdvanceUnits(parsed: HarfBuzzFont, glyphId: number): number {
  let advance = parsed.advances.get(glyphId)
  if (advance === undefined) {
    advance = parsed.font.glyphHAdvance(glyphId)
    parsed.advances.set(glyphId, advance)
  }
  return advance
}

/**
 * A character's advance in ems from the first shard of a face that maps it, the subsets a web
 * font split by `unicode-range` holds beside the face's own file; null when none does.
 */
function shardAdvance(shards: readonly ArrayBuffer[], character: string): number | null {
  for (const data of shards) {
    const found = shardGlyph(data, character)
    if (found) return glyphAdvanceUnits(found.shard, found.glyph) / found.shard.face.upem
  }
  return null
}

/** A glyph's advance in the font's default instance, at `fontSize`. */
function glyphAdvanceWidth(parsed: HarfBuzzFont, glyphId: number, fontSize: number): number {
  return (glyphAdvanceUnits(parsed, glyphId) * fontSize) / parsed.face.upem
}

/**
 * True when the font is available AND parseable for glyph-outline extraction —
 * i.e. getGlyphOutlineMetricsSync can produce outlines for it. Availability is
 * currently local (fontManager), but the contract is provider-agnostic so a
 * future remote source can satisfy it. Path-text editing needs this to reflow;
 * without it the text is a baked graphic.
 */
export function hasGlyphOutlines(family: string, style: string): boolean {
  return getParsedFont(family, style) !== null
}

interface LineMetrics {
  ascender: number
  descender: number
  lineGap: number
}

const lineMetricsCache = new WeakMap<HarfBuzzFont, LineMetrics>()

/** The line metrics the font's `hhea` and `OS/2` tables declare, in font units, read once. */
function lineMetrics(parsed: HarfBuzzFont): LineMetrics {
  const cached = lineMetricsCache.get(parsed)
  if (cached) return cached
  const hhea = harfBuzzTable(parsed.face, 'hhea')
  const os2 = harfBuzzTable(parsed.face, 'OS/2')
  const hasHhea = hhea !== null && hhea.byteLength >= 8
  const metrics = {
    ascender: hasHhea ? hhea.getInt16(4) : 0,
    descender: hasHhea ? hhea.getInt16(6) : 0,
    lineGap: os2 && os2.byteLength >= 74 ? os2.getInt16(72) : 0
  }
  lineMetricsCache.set(parsed, metrics)
  return metrics
}

/** A cap height most Latin fonts are near, in ems, for text whose font cannot be read. */
export const TYPICAL_CAP_HEIGHT_EMS = 0.7

export interface MeasuredTextLines {
  width: number
  lines: number
  lineHeight: number
}

/**
 * Lines a paragraph `singleLineWidth` wide takes when it wraps at `maxWidth`: as many as its
 * width fills, each `maxWidth` wide; a paragraph that fits stays one line, rounded up to a pixel.
 */
export function wrappedLines(
  singleLineWidth: number,
  maxWidth: number | undefined,
  lineHeight: number
): MeasuredTextLines {
  if (maxWidth && maxWidth > 0 && singleLineWidth > maxWidth) {
    return { width: maxWidth, lines: Math.ceil(singleLineWidth / maxWidth), lineHeight }
  }
  return { width: Math.ceil(singleLineWidth), lines: 1, lineHeight }
}

export function measureTextWithFont(
  text: string,
  fontSize: number,
  family: string,
  style: string,
  maxWidth?: number,
  lineHeight?: number
): MeasuredTextLines | null {
  const parsed = getParsedFont(family, style)
  if (!parsed) return null

  const scale = fontSize / parsed.face.upem
  const { ascender, descender, lineGap } = lineMetrics(parsed)
  const lineH = lineHeight ?? Math.ceil((ascender - descender + lineGap) * scale)

  // The face's own glyphs in its units, scaled once; a character only a shard holds, in ems.
  const shards = fontManager.shardData(family, style)
  let units = 0
  let shardEms = 0
  for (const character of text) {
    const own = glyphIndex(parsed, character)
    const shard = own === 0 ? shardAdvance(shards, character) : null
    if (shard === null) units += glyphAdvanceUnits(parsed, own)
    else shardEms += shard
  }
  const singleLineWidth = units * scale + shardEms * fontSize

  return wrappedLines(singleLineWidth, maxWidth, lineH)
}

/**
 * Where a font draws its underline and strikethrough, in ems: each line's top edge below the
 * baseline (negative above it) and its thickness. Figma places an underline's top half its
 * thickness below the font's underline position, and a strikethrough's top at its strikeout
 * position.
 */
export interface FontDecorationMetrics {
  underlineTop: number
  underlineThickness: number
  strikethroughTop: number
  strikethroughThickness: number
}

/** The decoration metrics of a loaded font, or `null` when it is not loaded or lacks them. */
export function fontDecorationMetricsSync(
  family: string,
  style: string
): FontDecorationMetrics | null {
  const parsed = getParsedFont(family, style)
  if (!parsed) return null
  const { MetricsTag } = parsed.hb
  const underlinePosition = parsed.font.getMetricPosition(MetricsTag.UNDERLINE_OFFSET)
  const underlineThickness = parsed.font.getMetricPosition(MetricsTag.UNDERLINE_SIZE)
  const strikeoutPosition = parsed.font.getMetricPosition(MetricsTag.STRIKEOUT_OFFSET)
  const strikeoutSize = parsed.font.getMetricPosition(MetricsTag.STRIKEOUT_SIZE)
  if (
    underlinePosition === undefined ||
    !underlineThickness ||
    strikeoutPosition === undefined ||
    !strikeoutSize
  )
    return null
  const em = parsed.face.upem
  return {
    underlineTop: (underlineThickness / 2 - underlinePosition) / em,
    underlineThickness: underlineThickness / em,
    strikethroughTop: -strikeoutPosition / em,
    strikethroughThickness: strikeoutSize / em
  }
}

/** How far a loaded font reaches above and below the baseline, in ems; null when not loaded. */
export function fontVerticalMetricsSync(
  family: string,
  style: string
): { ascent: number; descent: number } | null {
  const parsed = getParsedFont(family, style)
  if (!parsed) return null
  const { ascender, descender } = lineMetrics(parsed)
  return { ascent: ascender / parsed.face.upem, descent: -descender / parsed.face.upem }
}

/** A shaped glyph: its outline relative to the pen at `x`, where shaping placed it, and its advance. */
export interface GlyphOutlineMetrics {
  commands: OutlineCommand[]
  x: number
  advance: number
  /** The UTF-16 index in the shaped text the glyph starts at. */
  cluster: number
}

export type FontGlyphCoverage = 'has' | 'missing' | 'unknown'

export function fontGlyphCoverageSync(
  family: string,
  style: string,
  char: string
): FontGlyphCoverage {
  const parsed = getParsedFont(family, style)
  if (!parsed) return 'unknown'
  return glyphIndex(parsed, char) !== 0 ? 'has' : 'missing'
}

export function fontHasGlyphSync(family: string, style: string, char: string): boolean {
  return fontGlyphCoverageSync(family, style, char) === 'has'
}

/**
 * Each glyph HarfBuzz shapes `text` into, with its outline, pen position, and advance. A variable
 * font shapes and draws the instance at `variations`.
 */
export function getGlyphOutlineMetricsSync(
  family: string,
  style: string,
  text: string,
  fontSize: number,
  variations: readonly FontVariation[] = []
): GlyphOutlineMetrics[] | null {
  const parsed = getParsedFont(family, style)
  if (!parsed) return null
  const scale = fontSize / parsed.face.upem
  const instance = fontInstance(parsed, variations)
  let pen = 0
  return shapeText(parsed, text, { instance }).map((glyph) => {
    // Shaping moves some glyphs off the pen, such as marks onto their base letter.
    const offsetX = (glyph.xOffset ?? 0) * scale
    // y runs down; subtracting keeps an unmoved glyph's baseline 0 rather than -0.
    const baseline = 0 - (glyph.yOffset ?? 0) * scale
    const metrics = {
      commands: glyphCommands(parsed, instance, glyph.codepoint, fontSize, baseline, offsetX),
      x: pen,
      advance: (glyph.xAdvance ?? 0) * scale,
      cluster: glyph.cluster
    }
    pen += metrics.advance
    return metrics
  })
}

/**
 * The advance of each glyph HarfBuzz shapes `text` into and the UTF-16 index it starts at, at
 * `fontSize` and, in a variable font, the instance at `variations`.
 */
export function shapedAdvancesSync(
  family: string,
  style: string,
  text: string,
  fontSize: number,
  variations: readonly FontVariation[] = []
): { cluster: number; advance: number }[] | null {
  const parsed = getParsedFont(family, style)
  if (!parsed) return null
  const scale = fontSize / parsed.face.upem
  const instance = fontInstance(parsed, variations)
  return shapeText(parsed, text, { instance }).map((glyph) => ({
    cluster: glyph.cluster,
    advance: (glyph.xAdvance ?? 0) * scale
  }))
}

/** Outlines of one loaded font, addressed by the glyph IDs a shaper produced. */
/** A glyph HarfBuzz shaped text into: its ID, the UTF-16 index it starts at, and its advance in em. */
export interface ShapedGlyph {
  id: number
  cluster: number
  advance: number
  /** How far HarfBuzz moved it from the pen, in em, such as a mark onto its base; y runs up. */
  xOffset: number
  yOffset: number
}

/** How a run is shaped, apart from the font and its axes. */
export type RunShaping = Omit<ShapingOptions, 'instance'>

export interface GlyphOutlineSource {
  /** Whether the font has a glyph for every code point, so a shaper used it rather than a fallback. */
  covers(text: string): boolean
  /** The glyph the font maps `character` to, to check a shaper's glyph IDs are this font's. */
  glyphOf(character: string): number
  /** The glyphs HarfBuzz shapes `text` into in this font, at its axes and as `shaping` asks. */
  shape(text: string, shaping: RunShaping): ShapedGlyph[]
  outline(glyphId: number, fontSize: number): OutlineCommand[] | null
  /**
   * The box around `glyphId`'s outline at `fontSize`, y down from the baseline, as the font
   * measures it at its axes; `null` for a glyph that draws nothing.
   */
  extents(glyphId: number, fontSize: number): VisualBounds | null
  /** The cap height at the font's axes, in ems; HarfBuzz measures `H` when no table declares it. */
  capHeight(): number
}

/**
 * Glyph outlines by glyph ID for a loaded font, or `null` when it is not loaded or cannot be
 * parsed. A variable font draws the instance at `variations`, the axis values the shaper used.
 */
export function glyphOutlineSourceSync(
  family: string,
  style: string,
  variations: readonly FontVariation[] = []
): GlyphOutlineSource | null {
  const parsed = getParsedFont(family, style)
  return parsed ? outlineSource(parsed, variations) : null
}

/**
 * Glyph outlines of each shard of a loaded style, the files `FontManager.shardData` lists for
 * the characters its own file lacks, at `variations`.
 */
export function shardOutlineSources(
  family: string,
  style: string,
  variations: readonly FontVariation[] = []
): GlyphOutlineSource[] {
  if (!isHarfBuzzLoaded()) return []
  return fontManager.shardData(family, style).flatMap((data) => {
    const parsed = shardFont(data)
    return parsed ? [outlineSource(parsed, variations)] : []
  })
}

function outlineSource(
  parsed: HarfBuzzFont,
  variations: readonly FontVariation[]
): GlyphOutlineSource {
  const instance = fontInstance(parsed, variations)
  return {
    covers: (text) => Array.from(text).every((char) => glyphIndex(parsed, char) !== 0),
    glyphOf: (character) => glyphIndex(parsed, character),
    shape: (text, shaping) =>
      shapeText(parsed, text, { ...shaping, instance }).map((glyph) => ({
        id: glyph.codepoint,
        cluster: glyph.cluster,
        advance: (glyph.xAdvance ?? 0) / parsed.face.upem,
        xOffset: (glyph.xOffset ?? 0) / parsed.face.upem,
        yOffset: (glyph.yOffset ?? 0) / parsed.face.upem
      })),
    outline: (glyphId, fontSize) =>
      glyphId < parsed.glyphCount ? glyphCommands(parsed, instance, glyphId, fontSize) : null,
    extents: (glyphId, fontSize) =>
      glyphId < parsed.glyphCount ? glyphBox(parsed, instance, glyphId, fontSize) : null,
    capHeight: () => instanceCapHeight(parsed, instance)
  }
}

const capHeights = new WeakMap<HarfBuzzInstance, number>()

function instanceCapHeight(parsed: HarfBuzzFont, instance: HarfBuzzInstance): number {
  let capHeight = capHeights.get(instance)
  if (capHeight === undefined) {
    const units = instance.font.getMetricPositionWithFallback(parsed.hb.MetricsTag.CAP_HEIGHT)
    capHeight =
      Number.isFinite(units) && units > 0 ? units / parsed.face.upem : TYPICAL_CAP_HEIGHT_EMS
    capHeights.set(instance, capHeight)
  }
  return capHeight
}

/** The advance of glyph `glyphId` of a loaded font at `fontSize`, or `null` when it has none. */
export function glyphAdvanceSync(
  family: string,
  style: string,
  glyphId: number,
  fontSize: number
): number | null {
  const parsed = getParsedFont(family, style)
  if (!parsed || glyphId >= parsed.glyphCount) return null
  return glyphAdvanceWidth(parsed, glyphId, fontSize)
}

export async function probeGlyphOutlineCommands(
  family: string,
  style: string,
  text: string,
  fontSize: number
): Promise<GlyphOutlineProbe | null> {
  const bytes = fontManager.loadedData(family, style)
  if (!bytes) return null
  await loadHarfBuzz()
  const parsed = harfBuzzFont(bytes)
  if (!parsed) return null
  const outlines = Array.from(text, (character) =>
    glyphCommands(parsed, fontInstance(parsed, []), glyphIndex(parsed, character), fontSize)
  )
  const first = outlines.find((commands) => commands.length > 0) ?? []

  return {
    family,
    style,
    unitsPerEm: parsed.face.upem,
    commandCount: first.length,
    firstGlyphCommandSample: first.slice(0, 12)
  }
}
