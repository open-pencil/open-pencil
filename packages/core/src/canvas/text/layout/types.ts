import type { LineMetrics, Paragraph, Paint } from '@open-pencil/canvaskit'

import type { TextLayoutBlockLines } from '#core/canvas/text/layout/lines'
import type { ParagraphNode } from '#core/canvas/text/paragraph/inputs'

/** What every list marker has: its list's size, and where layout put it. */
interface MarkerPlacement {
  /** Font size of the list's first character, which sets the marker's distance from the text. */
  em: number
  /** Where the marker is drawn, set by layout; see each kind for the point it names. */
  x: number
  y: number
  /** The first line of the item it marks. */
  lineNumber: number
}

/** A list item's number or bullet, laid out on its own; `x`, `y` is its top-left. */
export interface TextMarker extends MarkerPlacement {
  kind: 'bullet' | 'number'
  paragraph: Paragraph
  /** The marker's text in its list's style, for the fonts its glyphs come from. */
  node: ParagraphNode
}

/** A checklist item's box, drawn rather than shaped; `x`, `y` is its left edge on the baseline. */
export interface CheckboxMarker extends MarkerPlacement {
  kind: 'checkbox'
  checked: boolean
  /** The color it is drawn in: the list's first character's. */
  color: Float32Array
  /** The paint it is drawn in instead, when the text is built in paints. */
  paint?: Paint
}

export type TextLayoutMarker = TextMarker | CheckboxMarker

/** Frees the native paragraph a number or bullet holds; a box holds none. */
export function deleteMarker(marker: TextLayoutMarker | null | undefined): void {
  if (marker?.kind === 'bullet' || marker?.kind === 'number') marker.paragraph.delete()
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
