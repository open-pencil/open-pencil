import { uniq } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import type { Paragraph } from '@open-pencil/canvaskit'
import type { SceneNode } from '@open-pencil/scene-graph'
import { styleRunAt, textLengthPixels } from '@open-pencil/scene-graph/text'
import {
  resolveNodeTextDirection,
  resolveTextDirection
} from '@open-pencil/scene-graph/text/direction'
import { appendAll, maxOf, minOf } from '@open-pencil/std/arrays'

import type { CheckboxMarker, TextLayout, TextLayoutMarker } from '#core/canvas/text/layout'
import type { ParagraphNode } from '#core/canvas/text/paragraph/inputs'
import { shownSourceIndices } from '#core/text/case'
import { candidateSources, fontAt, type StyleRun } from '#core/text/character/face'
import { CHECKBOX_GLYPH, CHECKBOX_SIZE, CHECKBOX_SOURCE } from '#core/text/checkbox'
import { ELLIPSIS } from '#core/text/ellipsis'
import { type GlyphOutlineSource, type RunShaping, type ShapedGlyph } from '#core/text/font/glyphs'
import type { ShapingFeature } from '#core/text/font/harfbuzz'
import { laidOutText } from '#core/text/keycap'
import { utf16IndicesByUtf8 } from '#core/text/utf8'

type GlyphRun = ReturnType<Paragraph['getShapedLines']>[number]['runs'][number]
type ShapedLine = ReturnType<Paragraph['getShapedLines']>[number]

/** A glyph of laid-out text where the renderer draws it, with the font its outline comes from. */
export interface LaidOutGlyph {
  /** The glyph ID the shaper chose. */
  id: number
  x: number
  /** The baseline of its line. */
  y: number
  /**
   * How far below `y` CanvasKit drew it, as it places a mark over or under its base. Saved glyphs
   * leave it out: their underlines group glyphs into lines by `y`.
   */
  markShift: number
  fontSize: number
  /** The character it draws, left out for a list marker. */
  firstCharacter?: number
  advance: number
  /** Where its line starts. */
  lineLeft: number
  /** The font that drew it, or `null` when the shaper may have used another. */
  source: GlyphOutlineSource | null
  /** Set when no font confirmed the glyph, so `source` stands in for the one that drew it. */
  substituted?: boolean
}

/**
 * The style run of each code unit of the shown text from `start` to `end`, scanning the node's
 * style runs only where one ends.
 */
function styleRunsOver(
  node: ParagraphNode,
  start: number,
  end: number,
  sourceAt: (index: number) => number
): Array<StyleRun | undefined> {
  const runs: Array<StyleRun | undefined> = []
  let current: StyleRun | undefined
  for (let index = start; index < end; index++) {
    const source = sourceAt(index)
    if (!current || source < current.start || source >= current.start + current.length)
      current = styleRunAt(node.styleRuns, source)
    runs.push(current)
  }
  return runs
}

/** The letter spacing a style run sets after each of its characters, in pixels. */
function letterSpacingOf(node: ParagraphNode, run: StyleRun | undefined): number {
  return textLengthPixels(
    run?.style.letterSpacing ?? node.letterSpacing,
    run?.style.fontSize ?? node.fontSize
  )
}

/** The features a style run shapes its characters with, as CanvasKit is given them. */
function featuresOf(node: ParagraphNode, run: StyleRun | undefined): ShapingFeature[] {
  return (run?.style.fontFeatures ?? node.fontFeatures).map((feature) => ({
    tag: feature.tag.toLowerCase(),
    value: feature.enabled ? 1 : 0
  }))
}

/** The characters of a run as the paragraph laid them out, and the features it shaped them with. */
interface RunShape {
  text: string
  runText: string
  /** The character each glyph starts at. */
  offsets: number[]
  /** Where the characters a glyph starts at end. */
  nextBoundary: Map<number, number>
  start: number
  end: number
  /** How the paragraph shaped the run, worked out when HarfBuzz shapes it. */
  shaping: () => RunShaping
}

/**
 * Whether the font drew the run. Every glyph of one character being the one the font maps it to
 * says so. A run whose features or ligatures changed glyphs ("12:30", "->", Arabic forms) is the
 * font's when HarfBuzz shapes its characters to the same glyphs in it, as CanvasKit, which
 * shapes with HarfBuzz, shaped them. One matching glyph says nothing: two files of a family, such
 * as a static instance and the variable font, number most glyphs alike.
 */
function drewRun(source: GlyphOutlineSource, run: GlyphRun, shape: RunShape): boolean {
  const mapped = Array.from(run.glyphs).every((glyph, index) => {
    const from = shape.offsets[index]
    const character = shape.text.slice(from, shape.nextBoundary.get(from))
    // A glyph for a ligature or a cluster does not map from one character.
    const codePoint = character.codePointAt(0)
    if (codePoint === undefined || String.fromCodePoint(codePoint) !== character) return false
    // The missing glyph, like whitespace, says nothing about which font drew it.
    return glyph === 0 || /\s/.test(character) || source.glyphOf(character) === glyph
  })
  if (mapped) return true
  const glyphs = source.shape(shape.runText, shape.shaping())
  return (
    glyphs.length === run.glyphs.length && glyphs.every(({ id }, index) => id === run.glyphs[index])
  )
}

/** Characters a shaper draws as nothing, such as variation selectors and joiners, whatever the font. */
const DRAWN_AS_NOTHING = /[\s\p{Default_Ignorable_Code_Point}]/u

/**
 * The characters a run draws with glyphs of its font, leaving out whitespace and characters the
 * shaper draws as nothing. A character no font has is shaped as the run font's missing glyph
 * (ID 0), which says nothing about which font that is, so it does not count against the font
 * the run's other characters confirm.
 */
function drawnCharacters(run: GlyphRun, shape: RunShape): string {
  const { text, offsets, nextBoundary, start, end } = shape
  const missing = new Set<number>()
  for (const [index, glyph] of run.glyphs.entries()) {
    if (glyph !== 0) continue
    const from = offsets[index]
    const to = nextBoundary.get(from) ?? end
    for (let character = from; character < to; character++) missing.add(character)
  }
  let characters = ''
  for (let index = start; index < end;) {
    const codePoint = text.codePointAt(index) ?? 0
    const character = String.fromCodePoint(codePoint)
    if (!missing.has(index) && !DRAWN_AS_NOTHING.test(character)) characters += character
    index += character.length
  }
  return characters
}

/**
 * The font a run's outlines come from, and the glyphs to save when it shaped them itself:
 * HarfBuzz's, from the run's first character, with the letter spacing of each code unit's style.
 */
type RunOutline =
  | { source: GlyphOutlineSource; glyphs?: undefined }
  | { source: GlyphOutlineSource; glyphs: ShapedGlyph[]; start: number; letterSpacing: number[] }

/**
 * The font a run was shaped with. CanvasKit leaves `GlyphRun.typeface` null, so the run's font
 * is found as the paragraph falls back: the first of the fonts it lists, the style's own then
 * its fallbacks, that has every character of the run, confirmed by the glyphs it chose. When no
 * font confirms them their IDs name no outline, so the text keeps its characters in the first
 * font that has them all, shaped by HarfBuzz as the paragraph would shape them in it.
 * The paragraph asks each family for a face it has loaded, so CanvasKit never fakes one.
 */
function runOutline(
  node: ParagraphNode,
  shaped: string,
  run: GlyphRun,
  indices: RunIndices
): RunOutline | null {
  const { characterAt, sourceAt } = indices
  if (run.glyphs.length === 0) return null
  const offsets = Array.from(run.offsets, characterAt)
  const glyphOffsets = offsets.slice(0, run.glyphs.length)
  const start = minOf(glyphOffsets)
  const end = runEnd(offsets, run.glyphs.length, indices.lineBoundaries)
  // A glyph covers the characters up to the next greater offset in the run, whatever its
  // direction; the sorted offsets give that once for every glyph.
  const boundaries = uniq([...glyphOffsets, end]).sort((a, b) => a - b)
  const nextBoundary = new Map(
    boundaries.map((offset, index) => [offset, boundaries[index + 1] ?? end])
  )
  const font = fontAt(node, sourceAt(start))
  let styles: Array<StyleRun | undefined> | undefined
  const stylesOver = () => (styles ??= styleRunsOver(node, start, end, sourceAt))
  let shaping: RunShaping | undefined
  const shape: RunShape = {
    text: shaped,
    runText: shaped.slice(start, end),
    offsets,
    nextBoundary,
    start,
    end,
    shaping: () => (shaping ??= runShaping(node, run, offsets, stylesOver()))
  }
  const characters = drawnCharacters(run, shape)
  let primary: GlyphOutlineSource | null = null
  for (const source of candidateSources(font)) {
    if (!source.covers(characters)) continue
    if (characters === '' || drewRun(source, run, shape)) return { source }
    primary ??= source
  }
  if (!primary) return null
  return {
    source: primary,
    glyphs: primary.shape(shape.runText, shape.shaping()),
    start,
    letterSpacing: stylesOver().map((style) => letterSpacingOf(node, style))
  }
}

/**
 * How the paragraph shaped a run: with the features of each style run in it, as CanvasKit gives
 * them for blocks it shapes as one run; in the direction its glyphs, in visual order, show by
 * their characters, the paragraph's for one glyph; and in its style's language.
 */
function runShaping(
  node: ParagraphNode,
  run: GlyphRun,
  offsets: readonly number[],
  styles: ReadonlyArray<StyleRun | undefined>
): RunShaping {
  const glyphCount = run.glyphs.length
  const ranges: Array<{ start: number; features: ShapingFeature[] }> = []
  for (const [index, style] of styles.entries()) {
    if (index > 0 && style === styles[index - 1]) continue
    const features = featuresOf(node, style)
    if (!isEqual(ranges.at(-1)?.features, features)) ranges.push({ start: index, features })
  }
  const features =
    ranges.length === 1
      ? ranges[0].features
      : ranges.flatMap((range, index) =>
          range.features.map((feature) => ({
            ...feature,
            start: range.start,
            end: ranges.at(index + 1)?.start ?? styles.length
          }))
        )
  const rtl =
    glyphCount > 1 && offsets[0] !== offsets[glyphCount - 1]
      ? offsets[0] > offsets[glyphCount - 1]
      : resolveNodeTextDirection(node) === 'RTL'
  const style = styles.at(0)?.style
  const language =
    (style?.textLanguage !== undefined ? style.textLanguage : node.textLanguage) ?? undefined
  return { features, rtl, language }
}

/**
 * The font of the ellipsis that ends truncated text, when the run is that ellipsis: the
 * paragraph adds it after the last characters shown, from the first font that maps it.
 */
function ellipsisSource(
  node: SceneNode,
  run: GlyphRun,
  characterAt: (offset: number) => number,
  sourceAt: (index: number) => number
): GlyphOutlineSource | null {
  if (run.glyphs.length !== 1) return null
  for (const source of candidateSources(fontAt(node, sourceAt(characterAt(run.offsets[0]))))) {
    if (source.glyphOf(ELLIPSIS) === run.glyphs[0]) return source
  }
  return null
}

interface RunIndices {
  characterAt: (offset: number) => number
  sourceAt: (index: number) => number
  /** Where each run of the line starts, and where the line ends, in the shown text. */
  lineBoundaries: readonly number[]
}

/**
 * Where a run's characters end. CanvasKit gives a run one offset past its glyphs: its end when
 * it runs left to right, but not when it runs right to left, so such a run ends where the next
 * run of its line starts, or where the line ends.
 */
function runEnd(
  offsets: readonly number[],
  glyphCount: number,
  lineBoundaries: readonly number[]
): number {
  const lastStart = maxOf(offsets.slice(0, glyphCount))
  const trailing = offsets.at(glyphCount)
  if (trailing !== undefined && trailing > lastStart) {
    return trailing
  }
  return lineBoundaries.find((boundary) => boundary > lastStart) ?? lastStart
}

/** The line's own end comes from its metrics: CanvasKit derives `textRange` from the same offsets. */
function lineRunBoundaries(
  line: ShapedLine,
  lineEnd: number,
  characterAt: (offset: number) => number
): number[] {
  const runStarts = line.runs.map((run) =>
    minOf(Array.from(run.offsets.slice(0, run.glyphs.length), characterAt))
  )
  return [...runStarts, lineEnd].sort((a, b) => a - b)
}

/**
 * The run at the end of the last line, where truncation adds its ellipsis: runs come in visual
 * order, so it is the leftmost of a paragraph that reads right to left. Paragraphs laid out apart
 * each read in the direction of their own text.
 */
function endRun(
  node: SceneNode,
  layout: TextLayout,
  text: string,
  line: ShapedLine
): GlyphRun | undefined {
  const block = layout.blocks.findLast(({ visible }) => visible)
  if (!block) return undefined
  const paragraph = text.slice(block.start, block.start + block.length)
  const rtl = resolveTextDirection(node.textDirection, paragraph) === 'RTL'
  return line.runs.at(rtl ? 0 : -1)
}

/**
 * The outline of a run of a line, and whether the run is the ellipsis that ends truncated text.
 * The last run of truncated text that no font confirms may be an ellipsis, which keeps its glyph
 * unoutlined: shaping it again would save the characters its offsets point at instead.
 */
function lineRunOutline(
  node: SceneNode,
  shaped: string,
  run: GlyphRun,
  endsTruncated: boolean,
  indices: RunIndices
): { outline: RunOutline | null; ellipsis: boolean } {
  const { characterAt, sourceAt } = indices
  const ellipsis = endsTruncated ? ellipsisSource(node, run, characterAt, sourceAt) : null
  if (ellipsis) return { outline: { source: ellipsis }, ellipsis: true }
  const outline = runOutline(node, shaped, run, indices)
  return { outline: endsTruncated && outline?.glyphs ? null : outline, ellipsis: false }
}

/**
 * The character of the node's own text each character of the shown `text` comes from, which
 * its style run is found by: a case can show one character as several, as `ß` upper-cases to
 * `SS`.
 */
function sourceIndices(node: SceneNode, text: string): (index: number) => number {
  if (text === node.text) return (index) => index
  const indices = shownSourceIndices(node)
  return (index) => indices.at(index) ?? index
}

/** Whether HarfBuzz shaped the run to glyphs of the same characters as CanvasKit's. */
function sameClusters(
  run: GlyphRun,
  outline: Extract<RunOutline, { glyphs: ShapedGlyph[] }>,
  characterAt: (offset: number) => number
): boolean {
  return (
    outline.glyphs.length === run.glyphs.length &&
    outline.glyphs.every(
      (glyph, index) => outline.start + glyph.cluster === characterAt(run.offsets[index])
    )
  )
}

/**
 * The glyphs HarfBuzz shaped for a run, when they are not as many as CanvasKit's or stand for
 * other characters: placed one after another from where the run starts.
 */
function reshapedGlyphs(
  run: GlyphRun,
  outline: Extract<RunOutline, { glyphs: ShapedGlyph[] }>,
  lineLeft: number,
  y: number
): LaidOutGlyph[] {
  let x = run.positions[0]
  return outline.glyphs.map((glyph, index) => {
    // Spacing follows a character once, after its last glyph, so marks stay on their base.
    const endsCharacter = outline.glyphs.at(index + 1)?.cluster !== glyph.cluster
    const spacing = endsCharacter ? (outline.letterSpacing.at(glyph.cluster) ?? 0) : 0
    const advance = glyph.advance * run.size + spacing
    const placed: LaidOutGlyph = {
      id: glyph.id,
      x: x + glyph.xOffset * run.size,
      y: y - glyph.yOffset * run.size,
      markShift: 0,
      fontSize: run.size,
      firstCharacter: outline.start + glyph.cluster,
      advance,
      lineLeft,
      source: outline.source,
      substituted: true
    }
    x += advance
    return placed
  })
}

interface RunPlace {
  /** Where the run's line starts, and the baseline its glyphs are saved on. */
  lineLeft: number
  y: number
  /** The line's baseline as its runs place glyphs on it. */
  runBaseline: number
}

/** A run's glyphs: the shaper's, or the ones HarfBuzz shaped when they stand for other characters. */
function runGlyphs(
  run: GlyphRun,
  outline: RunOutline | null,
  characterAt: (offset: number) => number,
  { lineLeft, y, runBaseline }: RunPlace
): LaidOutGlyph[] {
  if (outline?.glyphs && !sameClusters(run, outline, characterAt))
    return reshapedGlyphs(run, outline, lineLeft, y)
  return Array.from(run.glyphs, (glyph, index) => {
    const x = run.positions[index * 2]
    return {
      id: outline?.glyphs?.[index].id ?? glyph,
      x,
      y,
      markShift: run.positions[index * 2 + 1] - runBaseline,
      fontSize: run.size,
      firstCharacter: characterAt(run.offsets[index]),
      advance: run.positions[(index + 1) * 2] - x,
      lineLeft,
      source: outline?.source ?? null,
      ...(outline?.glyphs ? { substituted: true } : {})
    }
  })
}

/**
 * A list marker's glyphs as Figma saves them: placed beside their item and drawing no
 * character of the text.
 */
/** A checklist item's box as the one glyph it draws, of no font, on its item's baseline. */
function checkboxGlyph(marker: CheckboxMarker, offsetY: number): LaidOutGlyph {
  return {
    id: marker.checked ? CHECKBOX_GLYPH.checked : CHECKBOX_GLYPH.open,
    x: marker.x,
    y: marker.y + offsetY,
    markShift: 0,
    fontSize: marker.em,
    advance: CHECKBOX_SIZE * marker.em,
    lineLeft: marker.x,
    source: CHECKBOX_SOURCE
  }
}

function markerGlyphs(marker: TextLayoutMarker, offsetY: number): LaidOutGlyph[] {
  if (marker.kind === 'checkbox') return [checkboxGlyph(marker, offsetY)]
  const { node, paragraph } = marker
  const characterAt = utf16IndicesByUtf8(node.text)
  const baseline = paragraph.getLineMetrics().at(0)?.baseline ?? 0
  const y = marker.y + baseline + offsetY
  return paragraph.getShapedLines().flatMap((line) => {
    const lineBoundaries = lineRunBoundaries(line, node.text.length, characterAt)
    const indices = { characterAt, sourceAt: (index: number) => index, lineBoundaries }
    const place = { lineLeft: 0, y, runBaseline: line.baseline }
    return line.runs.flatMap((run) =>
      runGlyphs(run, runOutline(node, node.text, run, indices), characterAt, place).map(
        (glyph) => ({
          ...glyph,
          x: marker.x + glyph.x,
          lineLeft: marker.x,
          firstCharacter: undefined
        })
      )
    )
  })
}

/**
 * Every glyph of laid-out `text`, `offsetY` below the layout's top, in drawing order: an item's
 * marker before the glyphs of its first line, as Figma saves them. Returns `null` when the
 * layout's lines do not match its shaped lines.
 */
export function laidOutGlyphs(
  node: SceneNode,
  layout: TextLayout,
  text: string,
  offsetY: number
): LaidOutGlyph[] | null {
  const lines = layout.getShapedLines()
  const metrics = layout.getLineMetrics()
  if (lines.length === 0 || lines.length !== metrics.length) return null
  const characterAt = utf16IndicesByUtf8(text)
  // The runs drew the text as laid out, a keycap mark as a zero-width space.
  const shaped = laidOutText(text)
  const sourceAt = sourceIndices(node, text)
  const markers = new Map(layout.getMarkers().map((marker) => [marker.lineNumber, marker]))
  const glyphs: LaidOutGlyph[] = []
  for (const [lineIndex, line] of lines.entries()) {
    const marker = markers.get(lineIndex)
    if (marker) appendAll(glyphs, markerGlyphs(marker, offsetY))
    const { left, baseline, endIndex } = metrics[lineIndex]
    const lineBoundaries = lineRunBoundaries(line, endIndex, characterAt)
    const ending = lineIndex === lines.length - 1 ? endRun(node, layout, text, line) : undefined
    // Run positions round the baseline to whole pixels; line metrics keep it exact.
    const place = { lineLeft: left, y: baseline + offsetY, runBaseline: line.baseline }
    for (const run of line.runs) {
      const endsTruncated = run === ending && layout.didExceedMaxLines()
      const { outline, ellipsis } = lineRunOutline(node, shaped, run, endsTruncated, {
        characterAt,
        sourceAt,
        lineBoundaries
      })
      const drawn = runGlyphs(run, outline, characterAt, place)
      // The ellipsis truncation adds draws no character, as Figma saves it.
      appendAll(
        glyphs,
        ellipsis ? drawn.map((glyph) => ({ ...glyph, firstCharacter: undefined })) : drawn
      )
    }
  }
  return glyphs
}
