import type { Canvas, Paragraph } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { shownStatusState } from '@open-pencil/scene-graph/statuses'

import { labelHitArea } from '#core/canvas/labels/hit-test'
import {
  drawStatusDot,
  placeStatusLabel,
  STATUS_DOT_SIZE,
  statusDotCenter,
  statusDotHitRect
} from '#core/canvas/labels/status'
import type { RenderOverlays, SkiaRenderer } from '#core/canvas/renderer/skia'
import { LABEL_FONT_SIZE } from '#core/constants'
import { panelNumber } from '#core/geometry'

import { drawTitleButtons, drawTitleButtonsBackdrop, TITLE_BUTTONS_FADE } from './buttons/draw'
import { titleButtonsOf, titleButtonsWidth, type TitleButtonPick } from './buttons/fit'
import { DEFAULT_TITLE_MARKS, type TitleMark } from './types'

/** The narrowest a name gets to make room for the size, which then goes unshown. */
const MIN_NAME_WIDTH = 40
const MARK_GAP: Readonly<Record<TitleMark, number>> = { name: 5, status: 5, size: 6 }

export interface TitleMarkPlan {
  /** The marks with room to show, in order. */
  marks: TitleMark[]
  /** The widest the name may get. */
  nameWidth: number
}

/**
 * Which marks fit a title `width` screen pixels wide. The size goes first, then the name is cut
 * short, and the status goes last. `status` says whether there is one; `size` is its width.
 */
export function planTitleMarks(
  order: readonly TitleMark[],
  width: number,
  { status, size }: { status: boolean; size: number }
): TitleMarkPlan {
  const widths: Record<TitleMark, number> = { name: 0, status: STATUS_DOT_SIZE, size }
  const taken = (marks: readonly TitleMark[]) =>
    marks.reduce((sum, mark, index) => sum + widths[mark] + (index > 0 ? MARK_GAP[mark] : 0), 0)
  const all = order.filter((mark) => mark !== 'status' || status)
  const least = all.includes('name') ? MIN_NAME_WIDTH : 0
  const marks = width - taken(all) >= least ? all : all.filter((mark) => mark !== 'size')
  const nameWidth = width - taken(marks)
  // With no room for a letter of the name, or for the status alone, the title shows nothing.
  const fits = marks.includes('name') ? nameWidth > 0 : nameWidth >= 0
  return fits ? { marks, nameWidth } : { marks: [], nameWidth: 0 }
}

/** Where one title's marks are drawn, and what they show. */
export interface TitlePlacement {
  graph: SceneGraph
  node: SceneNode
  overlays: RenderOverlays | undefined
  /** The title's width in screen pixels, and where its pixel space is on screen. */
  width: number
  matrix: Mat3
  /** The top of the text. */
  textY: number
  color: Float32Array
  /** Whether the title shows the buttons kept for hover. */
  focused: boolean
  /** What the title is drawn over, read only when buttons are laid over the end of its name. */
  background: () => Color
}

/**
 * Draws a title's marks in the order the host chose, in its pixel space. `drawName` draws the name
 * from the origin no wider than it is given and says how wide it came out, or null while a field
 * renaming the layer stands in for it and whatever follows.
 */
export function drawTitleMarks(
  r: SkiaRenderer,
  canvas: Canvas,
  placement: TitlePlacement,
  drawName: (maxWidth: number) => number | null
): void {
  const { graph, node, overlays, width, matrix, textY, focused } = placement
  // A slide's name is its handle in the deck, so a deck keeps its titles as they are.
  const order =
    node.type === 'SLIDE'
      ? DEFAULT_TITLE_MARKS
      : (overlays?.titleLayout?.marks ?? DEFAULT_TITLE_MARKS)
  const picked = titleButtonsOf(node, width, overlays, focused)
  const buttonsFrom = width - titleButtonsWidth(picked.buttons.length)
  const status = order.includes('status') ? shownStatusState(graph, node) : null
  const size = order.includes('size') ? sizeLabel(r, placement) : null
  if (r.fontProvider === null) return
  const plan = planTitleMarks(order, width - titleButtonsWidth(picked.reserved), {
    status: !!status,
    size: size?.width ?? 0
  })
  r.titleHits.names.set(node.id, null)
  let x = 0
  for (const [index, mark] of plan.marks.entries()) {
    if (index > 0) x += MARK_GAP[mark]
    if (mark === 'name') {
      r.titleHits.names.set(node.id, { x, maxWidth: plan.nameWidth })
      canvas.save()
      canvas.translate(x, 0)
      const drawn = drawName(plan.nameWidth)
      canvas.restore()
      if (drawn === null) return
      x += drawn
    } else if (mark === 'size' && size) {
      size.draw(canvas, x)
      x += size.width
    } else if (status) {
      const center = statusDotCenter(x, textY, LABEL_FONT_SIZE)
      drawStatusDot(r, canvas, status, center)
      // A status the buttons cover, as a long title's under one shown on hover, leaves the click
      // to them; compared in the title's own space, where a turned title's parts sit apart.
      const hit = statusDotHitRect(center)
      if (picked.buttons.length === 0 || hit.x + hit.width <= buttonsFrom)
        placeStatusLabel(r, node.id, matrix, hit)
      x += STATUS_DOT_SIZE
    }
  }
  drawButtons(r, canvas, placement, picked, x)
}

/** The layer's width × height as a title shows it: how wide it is, and a way to draw it. */
function sizeLabel(
  r: SkiaRenderer,
  { node, width, textY, color }: TitlePlacement
): { width: number; draw: (canvas: Canvas, x: number) => void } | null {
  const provider = r.fontProvider
  if (!provider) return null
  const text = `${panelNumber(node.width)} × ${panelNumber(node.height)}`
  const use = (read: (paragraph: Paragraph, measured: { width: number }) => void) =>
    r.labelParagraphCache.use(
      r.ck,
      provider,
      text,
      LABEL_FONT_SIZE,
      width,
      color,
      r.fontGeneration,
      ({ paragraph, metrics }) => read(paragraph, metrics),
      400
    )
  let measured = 0
  use((_, metrics) => (measured = metrics.width))
  return {
    width: measured,
    draw: (canvas, x) => use((paragraph) => canvas.drawParagraph(paragraph, x, textY))
  }
}

/**
 * Draws a title's buttons at its right end. Those shown only on hover lie over the end of the name
 * on the title's own background rather than move it, and the strip they take keeps them shown while
 * the pointer is on it, so they stay put on the way to them.
 */
function drawButtons(
  r: SkiaRenderer,
  canvas: Canvas,
  { node, overlays, width, matrix, textY, color, background }: TitlePlacement,
  { buttons, reserved, hovering, play }: TitleButtonPick,
  /** Where the marks end, which buttons shown on hover may reach over. */
  marksEnd: number
): void {
  const top = textY - 3
  const bottom = textY + LABEL_FONT_SIZE + 3
  if (overlays?.titleLayout?.hoverActions?.length) {
    // The strip the buttons take once shown keeps them shown; the rest of the title, over
    // whatever lies beneath it, does not.
    const zone = titleButtonsWidth(hovering)
    const row = { x: width - zone, y: top, width: zone, height: bottom - top }
    const area = labelHitArea(matrix, row)
    if (area) r.titleHits.rows.push({ nodeId: node.id, ...area })
  }
  const from = width - titleButtonsWidth(buttons.length)
  if (buttons.length > reserved && marksEnd > from - TITLE_BUTTONS_FADE)
    drawTitleButtonsBackdrop(r, canvas, { from, to: width, top, bottom, background: background() })
  const hovered = overlays?.hoveredTitleButton
  drawTitleButtons(
    r,
    canvas,
    buttons,
    {
      x: from,
      centerY: textY + LABEL_FONT_SIZE / 2 + 1,
      color,
      hovered: hovered?.nodeId === node.id ? hovered.button : null,
      paused: play?.state === 'paused',
      icons: r.titleIcons
    },
    (button, rect) => {
      const area = labelHitArea(matrix, rect)
      if (area) r.titleHits.buttons.push({ nodeId: node.id, button, ...area })
    }
  )
}
