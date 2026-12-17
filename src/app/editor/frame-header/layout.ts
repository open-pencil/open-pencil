import { uniq } from 'es-toolkit'

import { DEFAULT_TITLE_MARKS, TITLE_MARKS, type TitleMark } from '@open-pencil/core/canvas'

/** The buttons at the right end of the selected frame's header, in their default order. */
export const FRAME_ACTIONS = ['play', 'export', 'chat', 'more'] as const
export type FrameAction = (typeof FRAME_ACTIONS)[number]
export type FrameHeaderEntry = TitleMark | FrameAction

/** The menu that holds whatever the header does not show, so it stays at the end. */
export const LAST_FRAME_ACTION: FrameAction = 'more'

/**
 * What the header above a frame shows: marks, which every frame has, and actions, which only the
 * selected one does. Hidden entries keep their place so showing them restores it.
 */
export interface FrameHeaderLayout {
  marks: TitleMark[]
  actions: FrameAction[]
  hidden: FrameHeaderEntry[]
}

const HIDDEN_ACTIONS: readonly FrameAction[] = ['export', 'chat']

export const DEFAULT_FRAME_HEADER: Readonly<FrameHeaderLayout> = {
  marks: [...TITLE_MARKS],
  actions: [...FRAME_ACTIONS],
  hidden: [...TITLE_MARKS.filter((mark) => !DEFAULT_TITLE_MARKS.includes(mark)), ...HIDDEN_ACTIONS]
}

/** The stored entries still known, each once, with those added since at their default places. */
function completeOrder<T extends FrameHeaderEntry>(stored: readonly unknown[], all: readonly T[]) {
  const order = uniq(stored.flatMap((value) => all.find((entry) => entry === value) ?? []))
  for (const [index, entry] of all.entries()) {
    if (order.includes(entry)) continue
    const before = all.slice(0, index).findLast((other) => order.includes(other))
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, entry)
  }
  return order
}

/**
 * Reads a stored header: unknown entries and repeats are dropped, and an entry it does not
 * mention, such as one added in a later release, is placed and hidden as in the default.
 */
export function normalizeFrameHeader(stored: {
  marks: readonly unknown[]
  actions: readonly unknown[]
  hidden: readonly unknown[]
}): FrameHeaderLayout {
  const marks = completeOrder(stored.marks, TITLE_MARKS)
  const actions = completeOrder(stored.actions, FRAME_ACTIONS)
  const known = new Set([...stored.marks, ...stored.actions])
  const hidden = [...marks, ...actions].filter((entry) =>
    known.has(entry) ? stored.hidden.includes(entry) : DEFAULT_FRAME_HEADER.hidden.includes(entry)
  )
  return { marks, actions: withMoreLast(actions), hidden }
}

function withMoreLast(actions: readonly FrameAction[]): FrameAction[] {
  return [...actions.filter((action) => action !== LAST_FRAME_ACTION), LAST_FRAME_ACTION]
}

/** The marks shown, in order. */
export function shownMarks({ marks, hidden }: FrameHeaderLayout): TitleMark[] {
  return marks.filter((mark) => !hidden.includes(mark))
}

export function setFrameHeaderEntryHidden(
  layout: FrameHeaderLayout,
  entry: FrameHeaderEntry,
  hidden: boolean
): FrameHeaderLayout {
  const others = layout.hidden.filter((other) => other !== entry)
  return { ...layout, hidden: hidden ? [...others, entry] : others }
}

/** Puts an entry at `index` of its list without it; an action never goes past More. */
export function placeFrameHeaderEntry(
  layout: FrameHeaderLayout,
  entry: FrameHeaderEntry,
  index: number
): FrameHeaderLayout {
  const placed = <T extends FrameHeaderEntry>(list: readonly T[]): T[] => {
    const moved = list.find((other) => other === entry)
    if (moved === undefined) return [...list]
    const others = list.filter((other) => other !== entry)
    others.splice(index, 0, moved)
    return others
  }
  return {
    ...layout,
    marks: placed(layout.marks),
    actions: withMoreLast(placed(layout.actions))
  }
}

/** One button in the header; playing takes up to three. */
export type FrameHeaderButton = 'play' | 'motion' | 'reset' | 'stop' | 'export' | 'chat' | 'more'

/** Whether the frame can play, and how it does while it plays. */
export interface FramePlayStatus {
  playable: boolean
  state: 'playing' | 'paused' | 'still' | null
}

function buttonsOf(action: FrameAction, play: FramePlayStatus): FrameHeaderButton[] {
  if (action !== 'play') return [action]
  // Stop takes Play's place, the last to give way where the frame is narrow.
  if (play.state === 'still') return ['stop', 'reset']
  if (play.state !== null) return ['stop', 'motion', 'reset']
  return play.playable ? ['play'] : []
}

/** The buttons the layout asks for on a frame, before their room is known. */
export function frameHeaderButtons(
  { actions, hidden }: FrameHeaderLayout,
  play: FramePlayStatus
): FrameHeaderButton[] {
  return actions
    .filter((action) => !hidden.includes(action))
    .flatMap((action) => buttonsOf(action, play))
}

/**
 * The buttons shown where `room` fit, and what More lists: the ones that did not, and the actions
 * hidden from the header. Buttons that do not all fit give way to More, even a hidden one, so none
 * is out of reach.
 */
export function placeFrameHeaderButtons(
  layout: FrameHeaderLayout,
  play: FramePlayStatus,
  room: number
): { shown: FrameHeaderButton[]; menu: FrameHeaderButton[] } {
  const wanted = frameHeaderButtons(layout, play)
  const own = wanted.filter((button) => button !== 'more')
  const overflows = wanted.length > room
  const shown = overflows ? own.slice(0, Math.max(0, room - 1)) : own
  const menu = layout.actions
    .flatMap((action) => buttonsOf(action, play))
    .filter((button) => button !== 'more' && !shown.includes(button))
  const more = room > 0 && (overflows || wanted.includes('more'))
  return { shown: more ? [...shown, 'more'] : shown, menu }
}
