import type { SceneNode } from '@open-pencil/scene-graph'

import type { TitleAction, TitleButton } from '#core/canvas/labels/title/types'
import type { RenderOverlays } from '#core/canvas/renderer/skia'
import type { FramePlay } from '#core/editor/play/in-place'

/** A title button's width and height in screen pixels, and the gap before the first. */
export const TITLE_BUTTON_SIZE = 18
export const BUTTONS_GAP = 2
/** The room a title keeps for its marks before it gives any to buttons. */
const MIN_MARKS_WIDTH = 36

const NO_PLAY: FramePlay = { playable: false, state: null }

/** The buttons an action draws: Play becomes Stop, then Pause or Play motion, then Restart. */
function titleActionButtons(action: TitleAction, play: FramePlay): TitleButton[] {
  if (action !== 'play') return [action]
  // Stop takes Play's place, the last to give way where the frame is narrow.
  if (play.state === 'still') return ['stop', 'reset']
  if (play.state !== null) return ['stop', 'motion', 'reset']
  return play.playable ? ['play'] : []
}

/** How many of `count` buttons fit a title `width` screen pixels wide. */
export function titleButtonRoom(width: number, count: number): number {
  const room = Math.floor((width - MIN_MARKS_WIDTH - BUTTONS_GAP) / TITLE_BUTTON_SIZE)
  return Math.max(0, Math.min(count, room))
}

/** How much of a title's width its buttons take, the gap before them included. */
export function titleButtonsWidth(count: number): number {
  return count > 0 ? count * TITLE_BUTTON_SIZE + BUTTONS_GAP : 0
}

/**
 * The buttons `actions` draw in `room` buttons' space. Buttons that do not all fit give way to
 * More, last, so none is out of reach.
 */
export function fitTitleButtons(
  actions: readonly TitleAction[],
  play: FramePlay,
  room: number
): TitleButton[] {
  const wanted = actions.flatMap((action) => titleActionButtons(action, play))
  const own = wanted.filter((button) => button !== 'more')
  const overflows = wanted.length > room
  const fitted = overflows ? own.slice(0, Math.max(0, room - 1)) : own
  const more = room > 0 && (overflows || wanted.includes('more'))
  return more ? [...fitted, 'more'] : fitted
}

/** Every button `actions` draw with room for all, More last. */
export function allTitleButtons(actions: readonly TitleAction[], play: FramePlay): TitleButton[] {
  return fitTitleButtons(actions, play, Infinity)
}

/** The buttons a title shows, and what decides where they go. */
export interface TitleButtonPick {
  /** The buttons drawn now, left to right. */
  buttons: TitleButton[]
  /** How many the title keeps room for: those always shown. Those shown on hover lie over it. */
  reserved: number
  /** How many it shows once hovered, whose strip keeps them shown. */
  hovering: number
  /** How the layer plays, when the title has Play. */
  play: FramePlay | null
}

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
): TitleButtonPick {
  const layout = overlays?.titleLayout
  const actions = node.type === 'SLIDE' ? [] : (layout?.actions ?? [])
  const onHover = layout?.hoverActions ?? []
  const play = actions.includes('play') && overlays?.titlePlay ? overlays.titlePlay(node) : null
  const all = allTitleButtons(actions, play ?? NO_PLAY)
  // One room for all of them: those always shown take it first, then those joining on hover.
  const room = titleButtonRoom(width, all.length)
  const fitted = fitTitleButtons(
    actions.filter((action) => !onHover.includes(action)),
    play ?? NO_PLAY,
    room
  )
  const { always, hovering } =
    onHover.length > 0 ? withHoverButtons(all, fitted, room) : { always: fitted, hovering: fitted }
  return {
    buttons: focused ? hovering : always,
    reserved: always.length,
    hovering: hovering.length,
    play
  }
}

/**
 * The buttons `always` shown, and those shown on hover joined to their left, in `room` buttons'
 * space. The ones always shown are the same at the right end of both, so no other button comes
 * under the pointer as it reaches them.
 */
function withHoverButtons(
  all: readonly TitleButton[],
  fitted: readonly TitleButton[],
  room: number
): { always: TitleButton[]; hovering: TitleButton[] } {
  // More joins on hover when not all fit, so its place is kept free until then.
  const moreJoins = all.length > room && room > 0 && !fitted.includes('more')
  const always = moreJoins ? fitted.slice(0, room - 1) : [...fitted]
  const last: TitleButton[] = moreJoins ? ['more', ...always] : always
  const joining = all
    .filter((button) => !last.includes(button) && (button !== 'more' || all.length <= room))
    .slice(0, room - last.length)
  return { always, hovering: [...joining, ...last] }
}
