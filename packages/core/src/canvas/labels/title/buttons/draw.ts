import type { Canvas, Path } from '@open-pencil/canvaskit'
import type { Color, Rect } from '@open-pencil/scene-graph/primitives'

import type { TitleButton } from '#core/canvas/labels/title/types'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { extractPaths } from '#core/icons/svg'

import { BUTTONS_GAP, TITLE_BUTTON_SIZE } from './fit'
import downloadIcon from './icons/download.svg?raw'
import ellipsisIcon from './icons/ellipsis.svg?raw'
import pauseIcon from './icons/pause.svg?raw'
import playIcon from './icons/play.svg?raw'
import rotateCcwIcon from './icons/rotate-ccw.svg?raw'
import sparklesIcon from './icons/sparkles.svg?raw'
import squareIcon from './icons/square.svg?raw'

/** An icon's width and height in a button, in screen pixels. */
const ICON_SIZE = 12

/**
 * Lucide's icons (lucide.dev, ISC), as the app shows them elsewhere: Sparkles marks AI, and a
 * paused timeline shows Play in place of Pause.
 */
const ICONS: Readonly<Record<TitleButton, string>> = {
  play: playIcon,
  stop: squareIcon,
  motion: pauseIcon,
  reset: rotateCcwIcon,
  export: downloadIcon,
  chat: sparklesIcon,
  more: ellipsisIcon
}
/** Lucide draws in a 24 unit box with 2 unit round strokes. */
const ICON_BOX = 24
const ICON_STROKE = 2

/** Each icon's path, made once per renderer from its SVG. */
const paths = new WeakMap<SkiaRenderer, Map<string, Path | null>>()

function iconPath(r: SkiaRenderer, svg: string): Path | null {
  let made = paths.get(r)
  if (!made) {
    made = new Map()
    paths.set(r, made)
  }
  if (!made.has(svg)) made.set(svg, joinedPath(r, svg))
  return made.get(svg) ?? null
}

/**
 * An SVG's shapes as one path, so the strokes that meet are drawn once at the title's alpha. Each
 * is read alone and written back in absolute terms, as a relative move in one starts from its own
 * origin.
 */
function joinedPath(r: SkiaRenderer, svg: string): Path | null {
  const data = extractPaths(svg).map(({ d }) => {
    const shape = r.ck.Path.MakeFromSVGString(d)
    const absolute = shape?.toSVGString() ?? ''
    shape?.delete()
    return absolute
  })
  return r.ck.Path.MakeFromSVGString(data.join(''))
}

/** How far the fade before buttons drawn over a name runs, in screen pixels. */
export const TITLE_BUTTONS_FADE = 12

/**
 * Lays the title's background under buttons drawn over the end of its name, `from` the first of
 * them to `to`, after a short fade, so the name runs out under them instead of being cut short.
 */
export function drawTitleButtonsBackdrop(
  r: SkiaRenderer,
  canvas: Canvas,
  {
    from,
    to,
    top,
    bottom,
    background
  }: {
    from: number
    to: number
    top: number
    bottom: number
    background: Color
  }
): void {
  const { r: red, g, b } = background
  const shader = r.ck.Shader.MakeLinearGradient(
    [from - TITLE_BUTTONS_FADE, 0],
    [from, 0],
    [r.ck.Color4f(red, g, b, 0), r.ck.Color4f(red, g, b, 1)],
    null,
    r.ck.TileMode.Clamp
  )
  // Opaque, so the paint's alpha, as a hover tint left it, does not thin the fade.
  r.auxFill.setColorComponents(red, g, b, 1)
  r.auxFill.setShader(shader)
  canvas.drawRect(r.ck.LTRBRect(from - TITLE_BUTTONS_FADE, top, to, bottom), r.auxFill)
  r.auxFill.setShader(null)
  shader.delete()
}

/** Lets go of the icons a renderer made, as it is destroyed. */
export function releaseTitleIcons(r: SkiaRenderer): void {
  for (const path of paths.get(r)?.values() ?? []) path?.delete()
  paths.delete(r)
}

/**
 * Draws a title's buttons from `x` in its pixel space, each icon in the title's `color`, the one
 * under the pointer on a tint of it, and reports each button's place through `place`.
 */
export function drawTitleButtons(
  r: SkiaRenderer,
  canvas: Canvas,
  buttons: readonly TitleButton[],
  {
    x,
    centerY,
    color,
    hovered,
    paused
  }: {
    x: number
    centerY: number
    color: Float32Array
    hovered: TitleButton | null
    paused: boolean
  },
  place: (button: TitleButton, rect: Rect) => void
): void {
  const top = centerY - TITLE_BUTTON_SIZE / 2
  const scale = ICON_SIZE / ICON_BOX
  const inset = (TITLE_BUTTON_SIZE - ICON_SIZE) / 2
  const strong = r.ck.Color4f(color[0], color[1], color[2], 1)
  r.auxStroke.setStrokeWidth(ICON_STROKE)
  r.auxStroke.setPathEffect(null)
  r.auxStroke.setStrokeCap(r.ck.StrokeCap.Round)
  r.auxStroke.setStrokeJoin(r.ck.StrokeJoin.Round)
  for (const [index, button] of buttons.entries()) {
    const left = x + BUTTONS_GAP + index * TITLE_BUTTON_SIZE
    const rect = { x: left, y: top, width: TITLE_BUTTON_SIZE, height: TITLE_BUTTON_SIZE }
    place(button, rect)
    if (button === hovered) {
      r.auxFill.setColorComponents(color[0], color[1], color[2], 0.14)
      canvas.drawRRect(
        r.ck.RRectXY(r.ck.LTRBRect(left, top, left + rect.width, top + rect.height), 4, 4),
        r.auxFill
      )
    }
    const path = iconPath(r, button === 'motion' && paused ? ICONS.play : ICONS[button])
    if (!path) continue
    canvas.save()
    canvas.translate(left + inset, top + inset)
    canvas.scale(scale, scale)
    r.auxStroke.setColor(button === hovered ? strong : color)
    canvas.drawPath(path, r.auxStroke)
    canvas.restore()
  }
  r.auxStroke.setStrokeCap(r.ck.StrokeCap.Butt)
  r.auxStroke.setStrokeJoin(r.ck.StrokeJoin.Miter)
}
