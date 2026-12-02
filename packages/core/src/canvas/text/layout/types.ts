import type { LineMetrics, Paragraph } from '@open-pencil/canvaskit'

import type { TextLayoutBlockLines } from '#core/canvas/text/layout/lines'
import type { ParagraphNode } from '#core/canvas/text/paragraph/inputs'

/** A list item's number, bullet, or checklist box, laid out on its own. */
export interface TextLayoutMarker {
  /** The number or bullet; empty for a box, which is drawn. */
  paragraph: Paragraph
  kind: 'bullet' | 'number' | 'checkbox'
  /** Whether a checklist item's box is ticked. */
  checked: boolean
  /** The color a box is drawn in: the list's first character's. */
  color: Float32Array
  /** Font size of the list's first character, which sets the marker's distance from the text. */
  em: number
  /** The marker's text in its list's style, for the fonts its glyphs come from. */
  node: ParagraphNode
  /**
   * Where the marker is drawn and the line of the item it marks, set by layout: a number or
   * bullet's top-left, or a box's left edge on its item's baseline.
   */
  x: number
  y: number
  lineNumber: number
}

/** One paragraph of the text, or the whole text when it needs no paragraph layout of its own. */
export interface TextLayoutBlock {
  paragraph: Paragraph
  /** Rebuilds the paragraph to show at most `maxLines` lines, when the text is truncated. */
  rebuild?: (maxLines: number) => Paragraph
  /** The first character the block holds, as an index into the text and in UTF-8 bytes. */
  start: number
  utf8Start: number
  /** Characters the block holds, not counting the newline that ends it. */
  length: number
  /** Indices before the text, in UTF-16 and UTF-8, and its width: a first-line indent. */
  lead: number
  utf8Lead: number
  leadWidth: number
  /** Laid out from a space, standing for a paragraph with no characters. */
  empty: boolean
  /** Distance of the text from the start edge: a list item's indent. */
  inset: number
  rtl: boolean
  /** Space above the block, from the paragraph before it. */
  spaceBefore: number
  marker: TextLayoutMarker | null
  /** What placing its lines as Figma does needs; without it they stack as the paragraph's. */
  lines?: TextLayoutBlockLines
  x: number
  y: number
  /** Whether the block is shown, as truncation hides blocks past its last line. */
  visible: boolean
  /** The paragraph's line metrics, read once when the block is laid out. */
  metrics: LineMetrics[]
}

export type LineCapHeight = (start: number, end: number) => number

export interface TextCaretBox {
  x: number
  top: number
  bottom: number
}
