import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { faceStyleKey } from '@open-pencil/scene-graph/font-style'
import { lineStepPixels, paragraphSpacingAt } from '@open-pencil/scene-graph/text'

import { rangeCapHeight } from '#core/text/character/face'
import { measureTextWithFont, wrappedLines, type MeasuredTextLines } from '#core/text/font/glyphs'

export type TextMeasurer = (
  node: SceneNode,
  maxWidth?: number
) => { width: number; height: number } | null

let globalTextMeasurer: TextMeasurer | null = null
let scopedTextMeasurer: TextMeasurer | null = null
let measuredGraph: SceneGraph | null = null

/**
 * Runs `fn` measuring the text of `graph`, so a host measuring several documents measures a copy
 * of a layer, as layout and text sizing make, in the document it came from. The scope is shared,
 * so `fn` must be synchronous.
 */
export function measuringTextOf<T>(graph: SceneGraph, fn: () => T): T {
  const previous = measuredGraph
  measuredGraph = graph
  try {
    return fn()
  } finally {
    measuredGraph = previous
  }
}

/** The document whose text is being measured, or null outside `measuringTextOf`. */
export function textMeasuredGraph(): SceneGraph | null {
  return measuredGraph
}

/** How far down a text's box its first baseline is drawn, or `undefined` where unknown. */
export type TextBaselineMeasurer = (node: SceneNode) => number | undefined

const baselineMeasurers: TextBaselineMeasurer[] = []

const GLYPH_WIDTH_FACTOR = 0.6

export function estimateTextSize(
  node: SceneNode,
  maxWidth?: number
): { width: number; height: number } {
  const fontSize = node.fontSize || 14
  const family = node.fontFamily || 'Inter'
  const style = faceStyleKey({ ...node, fontWeight: node.fontWeight || 400 })
  const text = node.text || ''

  // A line height of zero sets lines on top of each other, as Figma does.
  const explicitLineH = lineStepPixels(node.lineHeight, fontSize) ?? undefined
  const hardLines = text.split('\n')
  const measured = hardLines.map(
    (line) =>
      measureTextWithFont(line, fontSize, family, style, maxWidth, explicitLineH) ??
      estimateTextLines(line, fontSize, maxWidth, explicitLineH)
  )
  const { width, lines, paragraphSpacing } = stackParagraphs(node, measured)
  const { lineHeight } = measured[0]
  if (node.leadingTrim === 'CAP_HEIGHT') {
    const firstLineCapHeight = rangeCapHeight(node, 0, hardLines[0].length)
    // To the nearest pixel, as Figma sizes a trimmed text and live layout does.
    const trimmed = firstLineCapHeight + (lines - 1) * lineHeight + paragraphSpacing
    return { width, height: Math.round(trimmed) }
  }
  return { width, height: untrimmedHeight(lines, lineHeight) + paragraphSpacing }
}

function shownLineLimit(node: SceneNode): number {
  if (node.textTruncation === 'ENDING' && node.maxLines != null && node.maxLines > 0) {
    return node.maxLines
  }
  return Number.POSITIVE_INFINITY
}

function stackParagraphs(node: SceneNode, paragraphs: MeasuredTextLines[]) {
  const limit = shownLineLimit(node)
  let width = 0
  let lines = 0
  let paragraphSpacing = 0
  for (const [index, paragraph] of paragraphs.entries()) {
    if (lines >= limit) {
      break
    }
    if (index > 0) {
      paragraphSpacing += paragraphSpacingAt(node, index - 1, 'paragraphSpacing')
    }
    width = Math.max(width, paragraph.width)
    lines += Math.min(paragraph.lines, limit - lines)
  }
  return { width, lines, paragraphSpacing }
}

function estimateTextLines(
  text: string,
  fontSize: number,
  maxWidth: number | undefined,
  explicitLineH: number | undefined
): MeasuredTextLines {
  const charWidth = fontSize * GLYPH_WIDTH_FACTOR
  const singleLineWidth = Math.ceil(text.length * charWidth)
  return wrappedLines(singleLineWidth, maxWidth, explicitLineH ?? Math.ceil(fontSize * 1.4))
}

/** Lines' height rounded up, as Figma sizes text: one line of 11.25 px is 12 px tall. */
function untrimmedHeight(lines: number, lineHeight: number): number {
  return Math.ceil(lines * lineHeight)
}

export function autoWidthWrapWidth(
  node: Pick<SceneNode, 'minWidth' | 'maxWidth'>
): number | undefined {
  if (node.maxWidth == null) {
    return undefined
  }
  return Math.max(node.maxWidth, node.minWidth ?? 0)
}

export function getTextMeasurer(): TextMeasurer | null {
  return scopedTextMeasurer ?? globalTextMeasurer
}

export function setTextMeasurer(measurer: TextMeasurer | null): void {
  globalTextMeasurer = measurer
}

/**
 * The size of `node`'s text. With a measurer installed, that is its size in its own fonts; text
 * whose fonts are not prepared keeps the size it has, never one guessed in another face, until
 * the measurer's host prepares them and lays it out again (the editor's `createPendingTextLayout`).
 * With none, as in a host without fonts, it is estimated.
 */
export function measureTextForLayout(
  node: SceneNode,
  maxWidth?: number
): { width: number; height: number } {
  return measuredTextSize(node, maxWidth) ?? { width: node.width, height: node.height }
}

/** The size `measureTextForLayout` measures or estimates; null while the text's fonts are not prepared. */
function measuredTextSize(
  node: SceneNode,
  maxWidth?: number
): { width: number; height: number } | null {
  const measure = getTextMeasurer()
  if (!measure) return estimateTextSize(node, maxWidth)
  const measured = measure(node, maxWidth)
  if (measured) return measured
  // Empty text measures nothing but its line, which needs no fonts beyond the default.
  if (node.type !== 'TEXT' || !node.text) return estimateTextSize(node, maxWidth)
  return null
}

/**
 * Auto-width text's box when it wraps at `wrapWidth`, a max width or the width layout gives it.
 * Text that reaches the wrap width takes all of it, as Figma sizes it, rather than its longest
 * line; shorter text keeps its own width.
 */
export function measureAutoWidthText(
  node: SceneNode,
  wrapWidth: number | undefined
): { width: number; height: number } {
  const measured = measureTextForLayout(node, wrapWidth)
  if (wrapWidth === undefined) return measured
  // Its one-line width, without the max width the paragraph would otherwise wrap it at; while
  // its fonts are not prepared that is unknown, and the text keeps the size it has.
  const natural = measuredTextSize({ ...node, maxWidth: null })
  return natural && natural.width > wrapWidth
    ? { width: wrapWidth, height: measured.height }
    : measured
}

const installedMeasurers: TextMeasurer[] = []

/**
 * Makes `measurer` the layout text measurer until the returned function uninstalls it. Then
 * the most recent measurer still installed takes over, so closing one editor neither leaves
 * layout measuring with its destroyed renderer nor keeps that editor alive.
 */
export function installTextMeasurer(measurer: TextMeasurer): () => void {
  installedMeasurers.push(measurer)
  globalTextMeasurer = measurer
  return () => {
    const index = installedMeasurers.lastIndexOf(measurer)
    if (index !== -1) installedMeasurers.splice(index, 1)
    if (globalTextMeasurer === measurer) globalTextMeasurer = installedMeasurers.at(-1) ?? null
  }
}

/**
 * Run `fn` with `measurer` as the layout text measurer. The measurer is shared, so `fn` must
 * be synchronous: an override held across an await would leak into other layouts.
 */
export function withTextMeasurer<T>(measurer: TextMeasurer, fn: () => T): T {
  // A renderer may attach or release its registration inside the layout callback.
  const previous = scopedTextMeasurer
  scopedTextMeasurer = measurer
  try {
    return fn()
  } finally {
    scopedTextMeasurer = previous
  }
}

/**
 * The height the canvas gives each line of text whose line height is automatic, or `undefined`
 * where its lines differ, as with runs of their own size, or nothing can measure it.
 */
export function autoLineHeight(node: SceneNode): number | undefined {
  if (node.lineHeight !== null || node.styleRuns.length > 0) return undefined
  const line: SceneNode = {
    ...node,
    text: node.text.split('\n').find((part) => part.trim()) ?? 'A',
    textAutoResize: 'WIDTH_AND_HEIGHT',
    leadingTrim: 'NONE',
    textParagraphs: [],
    paragraphSpacing: 0
  }
  return getTextMeasurer()?.(line)?.height
}

/**
 * Lets layout align text by its first baseline, while a renderer with its fonts is installed: the
 * editor's and headless export's. Without one, text aligns by its bottom edge. Returns a function
 * that uninstalls it.
 */
export function installTextBaselineMeasurer(measurer: TextBaselineMeasurer): () => void {
  baselineMeasurers.push(measurer)
  return () => {
    const index = baselineMeasurers.lastIndexOf(measurer)
    if (index !== -1) baselineMeasurers.splice(index, 1)
  }
}

/** Run `fn` with `measurer` installed: layout aligns text by its first baseline. */
export function withTextBaselineMeasurer<T>(measurer: TextBaselineMeasurer, fn: () => T): T {
  const uninstall = installTextBaselineMeasurer(measurer)
  try {
    return fn()
  } finally {
    uninstall()
  }
}

/** How far down a text's box its first baseline is drawn, by the last installed measurer. */
export function textBaseline(node: SceneNode): number | undefined {
  return baselineMeasurers.at(-1)?.(node)
}
