import type { Canvas, CanvasKit } from '@open-pencil/canvaskit'

import {
  type BlockPlacement,
  shapedLinesByLine,
  wholePixelShift
} from '#core/canvas/text/layout/lines'
import { lineOffset } from '#core/canvas/text/layout/placement'
import type { CheckboxMarker, TextLayoutBlock } from '#core/canvas/text/layout/types'
import { appendOutlineCommand } from '#core/canvas/text/outlines/commands'
import { checkboxOutline } from '#core/text/checkbox'

/** How a block is drawn: each line's shift, `null` for one without glyphs, and its marker's. */
export interface BlockDrawing {
  lines: Array<number | null>
  marker: number
}

/**
 * How far the block's lines and marker move when the text's top stands `fraction` of a pixel
 * below a whole one, so every baseline lands on the whole pixel of the box its exact one rounds
 * to, as Figma draws it.
 */
export function blockDrawing(
  block: TextLayoutBlock,
  placement: BlockPlacement | undefined,
  fraction: number
): BlockDrawing {
  const shaped = shapedLinesByLine(block.paragraph)
  const lines = block.metrics.map((line, index) => {
    const drawn = shaped[index]
    if (!drawn || drawn.runs.length === 0) return null
    const lineTop = fraction + block.y + lineOffset(placement, index)
    return wholePixelShift(lineTop, line.baseline, drawn.baseline)
  })
  return { lines, marker: markerShift(block, fraction) }
}

function markerShift(block: TextLayoutBlock, fraction: number): number {
  const marker = block.marker
  // A box moves with its item's first line rather than by a paragraph of its own.
  if (marker?.kind !== 'bullet' && marker?.kind !== 'number') return 0
  const line = marker.paragraph.getLineMetrics().at(0)
  const drawn = shapedLinesByLine(marker.paragraph).at(0)
  if (!line || !drawn) return 0
  return wholePixelShift(fraction + marker.y, line.baseline, drawn.baseline)
}

/** The shift of the first line from `line` on that draws glyphs. */
function firstShift(drawn: BlockDrawing | undefined, line: number): number {
  if (!drawn) return 0
  for (let index = line; index < drawn.lines.length; index++) {
    const shift = drawn.lines[index]
    if (shift !== null) return shift
  }
  return 0
}

/** Draws the block, its pieces when its lines move apart, and its marker, shifted by `drawn`. */
export function drawBlock(
  ck: CanvasKit,
  canvas: Canvas,
  block: TextLayoutBlock,
  placement: BlockPlacement | undefined,
  drawn: BlockDrawing | undefined,
  x: number,
  y: number
): void {
  const pieces = placement?.pieces
  if (!pieces) {
    canvas.drawParagraph(block.paragraph, x + block.x, y + block.y + firstShift(drawn, 0))
  }
  for (const piece of pieces ?? []) {
    const top = y + block.y + piece.y + firstShift(drawn, piece.line)
    canvas.drawParagraph(piece.paragraph, x + block.x + piece.x, top)
  }
  const marker = block.marker
  if (marker?.kind === 'checkbox') {
    // A box moves with its item's first line, onto the same whole-pixel baseline.
    drawCheckbox(ck, canvas, marker, x + marker.x, y + marker.y + firstShift(drawn, 0))
  } else if (marker) {
    canvas.drawParagraph(marker.paragraph, x + marker.x, y + marker.y + (drawn?.marker ?? 0))
  }
}

/** Draws a checklist item's box in its paint or its list's color, its left edge at `x` on the baseline `y`. */
function drawCheckbox(
  ck: CanvasKit,
  canvas: Canvas,
  marker: CheckboxMarker,
  x: number,
  y: number
): void {
  const builder = new ck.PathBuilder()
  for (const command of checkboxOutline(marker.em, marker.checked)) {
    appendOutlineCommand(builder, command, x, y)
  }
  const path = builder.detachAndDelete()
  if (marker.paint) {
    canvas.drawPath(path, marker.paint)
    path.delete()
    return
  }
  const paint = new ck.Paint()
  try {
    paint.setAntiAlias(true)
    paint.setColor(marker.color)
    canvas.drawPath(path, paint)
  } finally {
    paint.delete()
    path.delete()
  }
}
