import type { Canvas, Path } from '@open-pencil/canvaskit'
import type { SceneNode } from '@open-pencil/scene-graph'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Color, Rect } from '@open-pencil/scene-graph/primitives'

import type { RenderOverlays, SkiaRenderer } from '#core/canvas/renderer/skia'

import { placedAt, screenRect } from './status'

/** What a host can put at the right end of a frame's or component's title, in its default order. */
export const TITLE_ACTIONS = ['play', 'export', 'chat', 'more'] as const
export type TitleAction = (typeof TITLE_ACTIONS)[number]

/** One button a title draws; playing takes up to three in Play's place. */
export type TitleButton = 'play' | 'motion' | 'reset' | 'stop' | 'export' | 'chat' | 'more'

/** Whether a frame can play, and how it does while it plays in place. */
export interface TitlePlay {
  playable: boolean
  state: 'playing' | 'paused' | 'still' | null
}

/**
 * The row of a title whose buttons show on hover, in canvas-element CSS pixels: the pointer over
 * any of it keeps them shown, so they stay put on the way to them.
 */
export interface PlacedTitleRow extends TitleHitArea {
  nodeId: string
}

/** Where something on a title is: on the canvas element, and in the title's own, maybe turned, space. */
export interface TitleHitArea {
  /** The box around it on the canvas element, for a quick test. */
  rect: Rect
  /** It in its title's own pixel space, and the map from canvas-element pixels into it. */
  local: Rect
  inverse: Mat3
}

/** Where `local`, drawn in a title's space under `matrix`, is for hit testing; null if flat. */
export function titleHitArea(matrix: Mat3, local: Rect): TitleHitArea | null {
  const inverse = Matrix.invert(matrix)
  return inverse && { rect: screenRect(matrix, local), local, inverse }
}

/** A title button drawn in the last frame, in canvas-element CSS pixels, for hit testing. */
export interface PlacedTitleButton extends TitleHitArea {
  nodeId: string
  button: TitleButton
}

/** A title button's width and height in screen pixels, its icon's, and the gap before the first. */
export const TITLE_BUTTON_SIZE = 18
const ICON_SIZE = 12
const BUTTONS_GAP = 2
/** The room a title keeps for its marks before it gives any to buttons. */
const MIN_MARKS_WIDTH = 36

/** The buttons an action draws: Play becomes Stop, then Pause or Play motion, then Restart. */
export function titleActionButtons(action: TitleAction, play: TitlePlay): TitleButton[] {
  if (action !== 'play') return [action]
  // Stop takes Play's place, the last to give way where the frame is narrow.
  if (play.state === 'still') return ['stop', 'reset']
  if (play.state !== null) return ['stop', 'motion', 'reset']
  return play.playable ? ['play'] : []
}

/** How many of `count` buttons fit a title `width` screen pixels wide. */
export function titleButtonsShown(width: number, count: number): number {
  const room = Math.floor((width - MIN_MARKS_WIDTH - BUTTONS_GAP) / TITLE_BUTTON_SIZE)
  return Math.max(0, Math.min(count, room))
}

/**
 * The buttons a title shows from the `shown` actions, in `room` buttons' space, and what More
 * lists from `all` the actions: those that did not fit, and those the title does not show.
 * Buttons that do not all fit give way to More, shown or not, so none is out of reach.
 */
export function fitTitleButtons(
  shown: readonly TitleAction[],
  all: readonly TitleAction[],
  play: TitlePlay,
  room: number
): { shown: TitleButton[]; menu: TitleButton[] } {
  const wanted = shown.flatMap((action) => titleActionButtons(action, play))
  const own = wanted.filter((button) => button !== 'more')
  const overflows = wanted.length > room
  const fitted = overflows ? own.slice(0, Math.max(0, room - 1)) : own
  const menu = all
    .flatMap((action) => titleActionButtons(action, play))
    .filter((button) => button !== 'more' && !fitted.includes(button))
  const more = room > 0 && (overflows || wanted.includes('more'))
  return { shown: more ? [...fitted, 'more'] : fitted, menu }
}

const NO_PLAY: TitlePlay = { playable: false, state: null }

/**
 * The buttons a layer's title shows `width` screen pixels wide: every titled frame and component
 * has them, as it has its name, and a deck's slides none. Those the host shows only on hover join
 * them while the layer is hovered or selected (`focused`), to the left of the rest; the title keeps
 * room only for the rest, so neither its name nor those buttons move.
 */
export function titleButtonsOf(
  node: SceneNode,
  width: number,
  overlays: RenderOverlays | undefined,
  focused: boolean
): { buttons: TitleButton[]; reserved: number; play: TitlePlay | null } {
  const actions = node.type === 'SLIDE' ? [] : (overlays?.titleActions ?? [])
  const onHover = overlays?.titleHoverActions ?? []
  const play = actions.includes('play') && overlays?.titlePlay ? overlays.titlePlay(node) : null
  const done = play ?? NO_PLAY
  // One room for all of them: those always shown take it first, then those joining on hover.
  const room = titleButtonsShown(
    width,
    fitTitleButtons(actions, actions, done, Infinity).shown.length
  )
  const always = fitTitleButtons(
    actions.filter((action) => !onHover.includes(action)),
    actions,
    done,
    room
  ).shown
  if (!focused || onHover.length === 0) return { buttons: always, reserved: always.length, play }
  const wanted = fitTitleButtons(actions, actions, done, Infinity).shown
  if (room === 0) return { buttons: [], reserved: 0, play }
  if (wanted.length > room) {
    // Too many for the room: the buttons always shown keep their order first, Stop leading, More
    // takes a slot so what did not fit stays in reach, and those shown on hover take what is left.
    const kept = always.filter((button) => button !== 'more').slice(0, Math.max(0, room - 1))
    const free = Math.max(0, room - 1 - kept.length)
    const joining = wanted
      .filter((button) => button !== 'more' && !always.includes(button))
      .slice(0, free)
    return { buttons: [...joining, 'more', ...kept], reserved: always.length, play }
  }
  // Those shown on hover come in to the left, so the buttons always there stay where they were.
  const joining = wanted.filter((button) => !always.includes(button))
  return { buttons: [...joining, ...always], reserved: always.length, play }
}

/** How much of a title's width its buttons take, the gap before them included. */
export function titleButtonsWidth(count: number): number {
  return count > 0 ? count * TITLE_BUTTON_SIZE + BUTTONS_GAP : 0
}

/**
 * The topmost of `placed` under a point. A turned title's parts are turned too, so the point is
 * read in their own space, not by the boxes around them, which overlap their neighbours'.
 */
function titleAreaAt<T extends TitleHitArea>(placed: readonly T[], x: number, y: number): T | null {
  return (
    placed.findLast(({ rect, local, inverse }) => {
      if (!placedAt([{ rect }], x, y)) return false
      const point = Matrix.mapPoint(inverse, { x, y })
      return placedAt([{ rect: local }], point.x, point.y) !== null
    }) ?? null
  )
}

/** The title row under a point, for keeping its buttons shown while the pointer is on it. */
export const hitTestTitleRows = titleAreaAt<PlacedTitleRow>

/** The topmost title button under a point; buttons drawn last are on top. */
export const hitTestTitleButtons = titleAreaAt<PlacedTitleButton>

/**
 * Lucide's icons in its 24 unit box, as SVG path data, drawn with its 2 unit round strokes: Play,
 * Square, Pause, Rotate CCW, Download, Sparkles as AI is shown everywhere, and Ellipsis.
 */
const ICONS: Readonly<Record<TitleButton, string>> = {
  play: 'M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z',
  stop: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
  motion:
    'M15 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z' +
    'M6 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z',
  reset: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5',
  export: 'M12 15V3M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5l5-5',
  chat:
    'M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 ' +
    '1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 ' +
    '0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594zM20 2v4M22 ' +
    '4h-4M2 20a2 2 0 1 0 4 0a2 2 0 1 0-4 0z',
  more:
    'M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0zM18 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0z' +
    'M4 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0z'
}

/** A paused timeline shows Play motion in place of Pause. */
const PLAY_MOTION = ICONS.play

/** Each icon's path, made once per renderer. */
const paths = new WeakMap<SkiaRenderer, Map<string, Path | null>>()

function iconPath(r: SkiaRenderer, data: string): Path | null {
  let made = paths.get(r)
  if (!made) {
    made = new Map()
    paths.set(r, made)
  }
  if (!made.has(data)) made.set(data, r.ck.Path.MakeFromSVGString(data))
  return made.get(data) ?? null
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
  const scale = ICON_SIZE / 24
  const inset = (TITLE_BUTTON_SIZE - ICON_SIZE) / 2
  for (const [index, button] of buttons.entries()) {
    const left = x + BUTTONS_GAP + index * TITLE_BUTTON_SIZE
    const rect = { x: left, y: top, width: TITLE_BUTTON_SIZE, height: TITLE_BUTTON_SIZE }
    place(button, rect)
    const strong = r.ck.Color4f(color[0], color[1], color[2], 1)
    if (button === hovered) {
      r.auxFill.setColorComponents(color[0], color[1], color[2], 0.14)
      canvas.drawRRect(
        r.ck.RRectXY(r.ck.LTRBRect(left, top, left + rect.width, top + rect.height), 4, 4),
        r.auxFill
      )
    }
    const path = iconPath(r, button === 'motion' && paused ? PLAY_MOTION : ICONS[button])
    if (!path) continue
    canvas.save()
    canvas.translate(left + inset, top + inset)
    canvas.scale(scale, scale)
    r.auxStroke.setColor(button === hovered ? strong : color)
    r.auxStroke.setStrokeWidth(2)
    r.auxStroke.setPathEffect(null)
    r.auxStroke.setStrokeCap(r.ck.StrokeCap.Round)
    r.auxStroke.setStrokeJoin(r.ck.StrokeJoin.Round)
    canvas.drawPath(path, r.auxStroke)
    r.auxStroke.setStrokeCap(r.ck.StrokeCap.Butt)
    r.auxStroke.setStrokeJoin(r.ck.StrokeJoin.Miter)
    canvas.restore()
  }
}
