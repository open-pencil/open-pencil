import type { Paragraph } from '@open-pencil/canvaskit'
import type { CharacterStyleOverride, StyleRun } from '@open-pencil/scene-graph'
import { rangeFontStyle } from '@open-pencil/scene-graph/shared-styles'
import {
  hasParagraphSpacing,
  hasTextList,
  paragraphSpacingAt,
  paragraphStyleAt,
  styleRunAt,
  textListItems,
  textParagraphRanges,
  lineStepPixels,
  topLevelNumberDigits,
  type TextListItem,
  type TextParagraphRange
} from '@open-pencil/scene-graph/text'
import { resolveNodeTextDirection } from '@open-pencil/scene-graph/text/direction'

import {
  TextLayout,
  type LineCapHeight,
  type TextLayoutBlock,
  type TextLayoutMarker
} from '#core/canvas/text/layout'
import type { LineHeightRun, TextLayoutBlockLines } from '#core/canvas/text/layout/lines'
import { deleteMarker } from '#core/canvas/text/layout/types'
import type { ParagraphBuildOptions } from '#core/canvas/text/paint'
import {
  buildSkParagraph,
  buildTruncateOpts,
  resolveParagraphLayoutWidth,
  styleRunColor,
  type ParagraphBlockOptions
} from '#core/canvas/text/paragraph'
import type { ParagraphNode } from '#core/canvas/text/paragraph/inputs'
import type { TextRenderer } from '#core/canvas/text/renderer'
import { DEFAULT_FONT_FAMILY, DEFAULT_FONT_SIZE } from '#core/constants'
import { autoWidthWrapWidth } from '#core/layout/text/measurement'
import { shownSourceIndices, shownText, textCaseSegments } from '#core/text/case'
import { rangeCapHeight } from '#core/text/character/face'
import { glyphAdvanceSync } from '#core/text/font/glyphs'
import { textFontFace } from '#core/text/requirements/collect'
import { utf8Length } from '#core/text/utf8'

/** A list item's indent per level, in ems of the list's first character. */
const LIST_INDENT_EMS = 1.5
/**
 * Figma widens ordered lists by the advance of glyph 48 per extra digit: the character code of
 * "0" read as a glyph ID. Measured in live Figma for Inter, Roboto, DM Sans, and others.
 */
const LIST_DIGIT_GLYPH_ID = 48
/** A digit's width, in ems, for a font whose glyphs cannot be read. */
const FALLBACK_DIGIT_EMS = 0.6
/** The placeholder a first-line indent puts before the text takes one UTF-16 unit, three bytes. */
const PLACEHOLDER_UTF8_LENGTH = 3

/** Style runs of `text[start, end)` in the slice's own indices. */
function sliceStyleRuns(runs: readonly StyleRun[], start: number, end: number): StyleRun[] {
  const sliced: StyleRun[] = []
  for (const run of runs) {
    const from = Math.max(start, run.start)
    const to = Math.min(end, run.start + run.length)
    if (to > from) sliced.push({ start: from - start, length: to - from, style: run.style })
  }
  return sliced
}

/** Line heights by paragraph index, `lead` places before the text: each run's, the text's elsewhere. */
function lineHeightRuns(node: ParagraphNode, lead: number): LineHeightRun[] {
  // A percent line height follows the font size of the characters it spaces; one of zero, or a
  // percent one under half a pixel, steps lines by none, as Figma does.
  const own = (fontSize = node.fontSize) => lineStepPixels(node.lineHeight, fontSize)
  const runs: LineHeightRun[] = []
  const add = (start: number, end: number, lineHeight: number | null) => {
    const last = runs.at(-1)
    // Runs at one line height measure as one, whatever else they style.
    if (last?.end === start && last.lineHeight === lineHeight) last.end = end
    else runs.push({ start, end, lineHeight })
  }
  let position = 0
  for (const run of node.styleRuns) {
    if (position < run.start) add(position + lead, run.start + lead, own())
    const runSize = run.style.fontSize ?? node.fontSize
    const lineHeight =
      run.style.lineHeight !== undefined
        ? lineStepPixels(run.style.lineHeight, runSize)
        : own(runSize)
    add(run.start + lead, run.start + run.length + lead, lineHeight)
    position = run.start + run.length
  }
  if (position < node.text.length) add(position + lead, node.text.length + lead, own())
  return runs
}

/**
 * What placing a paragraph's lines as Figma does needs: its line heights, and its lines laid
 * out one by one from `node`'s text, the first after its indent and the last truncated as the
 * paragraph is.
 */
function paragraphLines(
  r: TextRenderer,
  node: ParagraphNode,
  color: Float32Array | undefined,
  options: ParagraphBuildOptions,
  firstLineIndent = 0
): TextLayoutBlockLines | undefined {
  // Lines are cut by character index, which the text's case must keep.
  if (shownText(node).length !== node.text.length) return undefined
  const lead = firstLineIndent > 0 ? 1 : 0
  const ellipsis = buildTruncateOpts(node).ellipsis
  // A justified line is stretched only with text after it: lines are laid out with the rest
  // of the paragraph and cut, as truncated last lines are.
  const justified = node.textAlignHorizontal === 'JUSTIFIED'
  const lineTruncation = (lines: number, truncated: boolean) => {
    if (truncated) return { maxLines: lines, ellipsis }
    return justified ? { maxLines: lines } : {}
  }
  return {
    heights: lineHeightRuns(node, lead),
    build: (start, end, lines, truncated) => {
      const from = Math.max(0, start - lead)
      const to = justified ? node.text.length : end - lead
      const line: ParagraphNode = {
        ...node,
        text: node.text.slice(from, to),
        styleRuns: sliceStyleRuns(node.styleRuns, from, to)
      }
      return buildSkParagraph(r, line, color, options, {
        firstLineIndent: start === 0 ? firstLineIndent : 0,
        truncation: lineTruncation(lines, truncated)
      })
    }
  }
}

/** Whether the text lays out paragraph by paragraph rather than as one native paragraph. */
function needsParagraphLayout(node: ParagraphNode): boolean {
  return (
    hasTextList(node) ||
    node.paragraphSpacing !== 0 ||
    node.paragraphIndent !== 0 ||
    node.textParagraphs.some(hasParagraphSpacing)
  )
}

function layoutForNode(layout: TextLayout, node: ParagraphNode): void {
  if (node.textAutoResize === 'WIDTH_AND_HEIGHT') {
    layoutAutoWidth(layout, node)
  } else {
    layout.layout(resolveParagraphLayoutWidth(node))
  }
}

function truncatesAtMaxWidth(node: ParagraphNode): boolean {
  return node.textTruncation === 'ENDING' && autoWidthWrapWidth(node) !== undefined
}

function layoutAutoWidth(layout: TextLayout, node: ParagraphNode): void {
  const wrapWidth = resolveParagraphLayoutWidth(node)
  if (truncatesAtMaxWidth(node)) {
    const measuredBoxWidth = node.width || wrapWidth
    layout.layout(Math.min(measuredBoxWidth, wrapWidth))
    return
  }
  layout.layout(wrapWidth)
  const widestLine = Math.ceil(layout.getLongestLine())
  const width = Math.min(wrapWidth, Math.max(node.width || 1, widestLine))
  if (width !== wrapWidth) {
    layout.layout(width)
  }
}

interface ListStyle {
  em: number
  family: string
  style: string
  /** The name of the first character's face, which its markers are drawn in. */
  faceName: string | null
  /** The list's first character's style, which its markers take. */
  override: CharacterStyleOverride | undefined
}

function listStyle(node: ParagraphNode, firstCharacter: number): ListStyle {
  const override = styleRunAt(node.styleRuns, firstCharacter)?.style
  return {
    em: override?.fontSize ?? (node.fontSize || DEFAULT_FONT_SIZE),
    family: override?.fontFamily ?? (node.fontFamily || DEFAULT_FONT_FAMILY),
    style: textFontFace(node, override).style,
    faceName: rangeFontStyle(node, override ?? {}),
    override
  }
}

/** A marker in its list's style, without the text's decoration and with figures of one width. */
function markerNode(node: ParagraphNode, item: TextListItem, style: ListStyle): ParagraphNode {
  const override = style.override
  const features = override?.fontFeatures ?? node.fontFeatures
  return {
    ...node,
    text: item.marker,
    fontSize: style.em,
    fontFamily: style.family,
    fontWeight: override?.fontWeight ?? node.fontWeight,
    italic: override?.italic ?? node.italic,
    fontStyle: style.faceName,
    letterSpacing: override?.letterSpacing ?? node.letterSpacing,
    lineHeight: override?.lineHeight !== undefined ? override.lineHeight : node.lineHeight,
    fontVariations: override?.fontVariations ?? node.fontVariations,
    opticalSizeFromFontSize: override?.opticalSizeFromFontSize ?? node.opticalSizeFromFontSize,
    fontFeatures:
      item.listType === 'ORDERED' ? [...features, { tag: 'TNUM', enabled: true }] : features,
    textLanguage: override?.textLanguage !== undefined ? override.textLanguage : node.textLanguage,
    styleRuns: override?.fills
      ? [{ start: 0, length: item.marker.length, style: { fills: override.fills } }]
      : [],
    textCase: 'ORIGINAL',
    textDecoration: 'NONE',
    textDirection: 'LTR',
    textAlignHorizontal: 'LEFT',
    textAutoResize: 'WIDTH_AND_HEIGHT',
    textTruncation: 'DISABLED',
    maxLines: null
  }
}

/**
 * Text with lists, paragraph spacing, or a first-line indent, laid out one paragraph per
 * native paragraph: Skia has no hanging indent, so each list item lays out at the width its
 * indent leaves, beside a marker of its own.
 */
function buildBlocks(
  r: TextRenderer,
  node: ParagraphNode,
  color: Float32Array | undefined,
  options: ParagraphBuildOptions
): TextLayout {
  const shown = shownText(node)
  const sources = textParagraphRanges(node.text)
  const shownRanges = textParagraphRanges(shown)
  const items = new Map(
    textListItems(node.text, node.textParagraphs).map((item) => [item.paragraph, item])
  )
  const digits = topLevelNumberDigits([...items.values()])
  const rtl = resolveNodeTextDirection(node) === 'RTL'
  const truncation = buildTruncateOpts(node)
  const maxLines = truncation.maxLines
  // Each paragraph starts one byte, its newline, after the one before it ends.
  const utf8Starts: number[] = []
  let utf8Offset = 0
  for (const range of shownRanges) {
    utf8Starts.push(utf8Offset)
    utf8Offset += utf8Length(shown.slice(range.start, range.end)) + 1
  }

  const blocks: TextLayoutBlock[] = []
  try {
    for (const [index, { start, end }] of sources.entries()) {
      blocks.push(buildBlock(index, start, end))
    }
  } catch (error) {
    // Native paragraphs built before the failure are not garbage collected.
    for (const block of blocks) {
      block.paragraph.delete()
      deleteMarker(block.marker)
    }
    throw error
  }
  return new TextLayout(r.ck, blocks, maxLines, trimmedCapHeight(node))

  function buildBlock(index: number, start: number, end: number): TextLayoutBlock {
    const shownRange: TextParagraphRange = shownRanges[index]
    const item = items.get(index)
    const paragraphStyle = paragraphStyleAt(node.textParagraphs, index)
    const empty = end === start
    const blockNode: ParagraphNode = {
      ...node,
      text: empty ? ' ' : node.text.slice(start, end),
      styleRuns: empty
        ? sliceStyleRuns(node.styleRuns, start, start + 1)
        : sliceStyleRuns(node.styleRuns, start, end)
    }
    const paragraphIndent = paragraphSpacingAt(node, index, 'paragraphIndent')
    const firstLineIndent =
      paragraphStyle.listType === 'NONE' && paragraphIndent > 0 ? paragraphIndent : 0
    const blockOptions = (lines?: number): ParagraphBlockOptions => ({
      firstLineIndent,
      truncation: lines === undefined ? {} : { maxLines: lines, ellipsis: truncation.ellipsis }
    })
    const betweenItems =
      index > 0 &&
      paragraphStyleAt(node.textParagraphs, index - 1).listType !== 'NONE' &&
      paragraphStyle.listType !== 'NONE'
    const list = item ? listStyle(node, sources[item.groupStart].start) : null
    const marker = item && list ? buildMarker(r, node, item, list, color, options) : null
    let paragraph: Paragraph
    try {
      paragraph = buildSkParagraph(r, blockNode, color, options, blockOptions(maxLines))
    } catch (error) {
      deleteMarker(marker)
      throw error
    }
    return {
      paragraph,
      rebuild:
        maxLines === undefined
          ? undefined
          : (lines) => buildSkParagraph(r, blockNode, color, options, blockOptions(lines)),
      start: shownRange.start,
      utf8Start: utf8Starts[index],
      length: shownRange.end - shownRange.start,
      lead: firstLineIndent > 0 ? 1 : 0,
      utf8Lead: firstLineIndent > 0 ? PLACEHOLDER_UTF8_LENGTH : 0,
      leadWidth: firstLineIndent,
      empty,
      inset: item && list ? listInset(node, item, list, digits) : 0,
      rtl,
      // The space after a paragraph is its own: the paragraph before sets the space before.
      spaceBefore:
        index === 0
          ? 0
          : paragraphSpacingAt(node, index - 1, betweenItems ? 'listSpacing' : 'paragraphSpacing'),
      marker,
      lines: paragraphLines(r, blockNode, color, options, firstLineIndent),
      x: 0,
      y: 0,
      visible: true,
      metrics: []
    }
  }
}

/**
 * How far a list item's text stands from the start edge: its level's indent, widened for
 * ordered items by the digits past the first of the largest top-level number. A hanging list
 * moves the items back by one level, so markers stand outside the text box.
 */
function listInset(
  node: ParagraphNode,
  item: TextListItem,
  list: ListStyle,
  digits: number
): number {
  const unit = list.em * LIST_INDENT_EMS
  let inset = item.level * unit
  if (item.listType === 'ORDERED' && digits > 1) {
    const digit = glyphAdvanceSync(list.family, list.style, LIST_DIGIT_GLYPH_ID, list.em)
    inset += (digits - 1) * (digit ?? list.em * FALLBACK_DIGIT_EMS)
  }
  return node.hangingList ? inset - unit : inset
}

function buildMarker(
  r: TextRenderer,
  node: ParagraphNode,
  item: TextListItem,
  list: ListStyle,
  color: Float32Array | undefined,
  options: ParagraphBuildOptions
): TextLayoutMarker {
  const placement = { em: list.em, x: 0, y: 0, lineNumber: 0 }
  if (item.listType === 'CHECKLIST') {
    // A box is drawn in the list's first character's color, with no text to shape.
    const base = color ?? r.ck.BLACK
    const boxColor = list.override
      ? styleRunColor(r.ck, list.override, base, r.documentColorSpace ?? 'srgb')
      : base
    const own = list.override && options.rangePaint?.(list.override)
    const paint = own ?? options.foregroundPaint
    return { ...placement, kind: 'checkbox', checked: item.checked, color: boxColor, paint }
  }
  const marker = markerNode(node, item, list)
  const paragraph = buildSkParagraph(r, marker, color, options)
  paragraph.layout(1e6)
  const kind = item.listType === 'ORDERED' ? 'number' : 'bullet'
  return { ...placement, kind, paragraph, node: marker }
}

function createTextLayout(
  r: TextRenderer,
  node: ParagraphNode,
  color: Float32Array | undefined,
  options: ParagraphBuildOptions
): TextLayout {
  return needsParagraphLayout(node)
    ? buildBlocks(r, node, color, options)
    : TextLayout.ofParagraph(
        r.ck,
        buildSkParagraph(r, node, color, options),
        shownText(node).length,
        paragraphLines(r, node, color, options),
        trimmedCapHeight(node)
      )
}

function trimmedCapHeight(node: ParagraphNode): LineCapHeight | undefined {
  if (node.leadingTrim !== 'CAP_HEIGHT') {
    return undefined
  }
  const sourceIndex = shownToSourceIndex(node)
  return (start, end) => {
    const sourceStart = sourceIndex(start)
    const sourceEnd = end > start ? sourceIndex(end - 1) + 1 : sourceStart
    return rangeCapHeight(node, sourceStart, sourceEnd)
  }
}

function shownToSourceIndex(node: ParagraphNode): (shownIndex: number) => number {
  if (textCaseSegments(node).every((segment) => segment.textCase === 'ORIGINAL')) {
    return (shownIndex) => Math.min(shownIndex, node.text.length)
  }
  let indices: number[] | undefined
  return (shownIndex) => {
    indices ??= shownSourceIndices(node)
    return indices[shownIndex] ?? node.text.length
  }
}

/**
 * How many lines fit the fixed height, as Figma counts them: the line boxes stacked from the top,
 * less the leading trimmed above the first line to the nearest pixel, may end a pixel past the
 * box. Paragraph spacing is not counted, and the first line is always kept (Figma desktop 126).
 */
function linesWithinHeight(layout: TextLayout, node: ParagraphNode): number {
  const limit = node.height + 1 + Math.round(layout.getTopTrim())
  let bottom = 0
  let fitting = 0
  for (const line of layout.getLineMetrics()) {
    bottom += line.height
    if (bottom > limit) break
    fitting++
  }
  return Math.max(1, fitting)
}

/** Lay a text node out as the renderer draws it, at its own width. */
export function buildParagraph(
  r: TextRenderer,
  node: ParagraphNode,
  color?: Float32Array,
  options: ParagraphBuildOptions = {}
): TextLayout {
  const uncapped = node.textTruncation === 'ENDING' && (node.maxLines == null || node.maxLines <= 0)
  // Text that sizes itself stays one line under ending truncation without a line cap, as Figma
  // draws it, in every paragraph; only a fixed-size box truncates by its height.
  if (uncapped && node.textAutoResize !== 'NONE') {
    return buildParagraph(r, { ...node, maxLines: 1 }, color, options)
  }
  const heightTruncation = uncapped && node.height > 0
  // Skia ends a paragraph with an ellipsis and no line limit at its first line, so the lines
  // that fit the height are counted on the text without its ellipsis.
  const layout = createTextLayout(
    r,
    heightTruncation ? { ...node, textTruncation: 'DISABLED' } : node,
    color,
    options
  )
  let fittingLines: number | undefined
  try {
    layoutForNode(layout, node)
    if (heightTruncation) {
      fittingLines = linesWithinHeight(layout, node)
    }
  } catch (error) {
    layout.delete()
    throw error
  }
  if (fittingLines !== undefined && fittingLines < layout.getLineMetrics().length) {
    layout.delete()
    return buildParagraph(r, { ...node, maxLines: fittingLines }, color, options)
  }
  return layout
}
