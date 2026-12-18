import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Color, Rect } from '@open-pencil/scene-graph/primitives'
import { shownStatusState } from '@open-pencil/scene-graph/statuses'

import type { RenderOverlays, SkiaRenderer } from '#core/canvas/renderer/skia'
import { LABEL_FONT_SIZE } from '#core/constants'
import { panelNumber } from '#core/geometry'

import {
  drawTitleButtons,
  drawTitleButtonsBackdrop,
  TITLE_BUTTONS_FADE,
  titleButtonsOf,
  titleButtonsWidth,
  titleHitArea
} from './buttons'
import {
  drawStatusDot,
  placeStatusLabel,
  STATUS_DOT_SIZE,
  statusDotCenter,
  statusDotHitRect
} from './status'

/** What the title above a frame or component shows, in its default order. */
export const TITLE_MARKS = ['name', 'status', 'size'] as const
export type TitleMark = (typeof TITLE_MARKS)[number]

/** The marks a title shows until a host chooses others: the name and the status, as in Figma. */
export const DEFAULT_TITLE_MARKS: readonly TitleMark[] = ['name', 'status']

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

/** Where a title drew its layer's name, from its left end, in screen pixels. */
export interface PlacedTitleName {
  x: number
  maxWidth: number
}

/** Where one title's marks are drawn. */
export interface TitlePlacement {
  node: SceneNode
  /** The title's width in screen pixels, and where its pixel space is on screen. */
  width: number
  matrix: Mat3
  /** The top of the text. */
  textY: number
  color: Float32Array
  /** Whether the layer is hovered or selected, which shows the buttons kept for hover. */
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
  graph: SceneGraph,
  placement: TitlePlacement,
  overlays: RenderOverlays | undefined,
  drawName: (maxWidth: number) => number | null
): void {
  const { node, width, matrix, textY, color, focused } = placement
  // A slide's name is its handle in the deck, so a deck keeps its titles as they are.
  const order =
    node.type === 'SLIDE' ? DEFAULT_TITLE_MARKS : (overlays?.titleMarks ?? DEFAULT_TITLE_MARKS)
  const picked = titleButtonsOf(node, width, overlays, focused)
  const room = titleButtonsWidth(picked.reserved)
  const status = order.includes('status') ? shownStatusState(graph, node) : null
  const provider = r.fontProvider
  if (!provider) return
  const sizeText = `${panelNumber(node.width)} × ${panelNumber(node.height)}`
  const sizeLabel = (draw: (measured: { width: number }) => void, x?: number) =>
    r.labelParagraphCache.use(
      r.ck,
      provider,
      sizeText,
      LABEL_FONT_SIZE,
      width,
      color,
      r.fontGeneration,
      ({ paragraph, metrics }) => {
        if (x !== undefined) canvas.drawParagraph(paragraph, x, textY)
        draw(metrics)
      },
      400
    )
  let sizeWidth = 0
  if (order.includes('size')) sizeLabel((metrics) => (sizeWidth = metrics.width))
  const plan = planTitleMarks(order, width - room, { status: !!status, size: sizeWidth })
  r.titleNames.set(node.id, null)
  let x = 0
  for (const [index, mark] of plan.marks.entries()) {
    if (index > 0) x += MARK_GAP[mark]
    if (mark === 'name') {
      r.titleNames.set(node.id, { x, maxWidth: plan.nameWidth })
      canvas.save()
      canvas.translate(x, 0)
      const drawn = drawName(plan.nameWidth)
      canvas.restore()
      if (drawn === null) return
      x += drawn
    } else if (mark === 'size') {
      sizeLabel(() => undefined, x)
      x += sizeWidth
    } else if (status) {
      const center = statusDotCenter(x, textY, LABEL_FONT_SIZE)
      drawStatusDot(r, canvas, status, center)
      placeStatusLabel(r, node.id, matrix, statusDotHitRect(center))
      x += STATUS_DOT_SIZE
    }
  }
  drawButtons(r, canvas, placement, overlays, picked, x)
}

/**
 * Draws a title's buttons at its right end. Those shown only on hover lie over the end of the name
 * on the title's own background rather than move it, and the strip they take keeps them shown while
 * the pointer is on it, so they stay put on the way to them.
 */
function drawButtons(
  r: SkiaRenderer,
  canvas: Canvas,
  { node, width, matrix, textY, color, background }: TitlePlacement,
  overlays: RenderOverlays | undefined,
  { buttons, reserved, play }: ReturnType<typeof titleButtonsOf>,
  /** Where the marks end, which buttons shown on hover may reach over. */
  marksEnd: number
): void {
  const top = textY - 3
  const bottom = textY + LABEL_FONT_SIZE + 3
  if (overlays?.titleHoverActions?.length) {
    // The strip the buttons take once shown keeps them shown, so they stay put on the way to
    // them; the rest of the title, over whatever lies beneath it, does not.
    const shown = titleButtonsOf(node, width, overlays, true).buttons
    const zone = titleButtonsWidth(shown.length)
    const row = { x: width - zone, y: top, width: zone, height: bottom - top }
    const area = titleHitArea(matrix, row)
    if (area) r.titleRows.push({ nodeId: node.id, ...area })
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
      paused: play?.state === 'paused'
    },
    (button, rect) => {
      const area = titleHitArea(matrix, rect)
      if (area) r.titleButtons.push({ nodeId: node.id, button, ...area })
    }
  )
  // A status the buttons now cover, as a long title's under a button shown on hover, takes no
  // clicks meant for them.
  const covered = r.titleButtons.filter((placed) => placed.nodeId === node.id)
  r.statusLabels = r.statusLabels.filter(
    (label) => label.nodeId !== node.id || !covered.some(({ rect }) => overlaps(rect, label.rect))
  )
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}
