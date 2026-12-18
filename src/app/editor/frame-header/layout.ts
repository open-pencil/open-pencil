import { uniq } from 'es-toolkit'

import {
  DEFAULT_TITLE_MARKS,
  TITLE_ACTIONS,
  TITLE_MARKS,
  type TitleAction,
  type TitleMark
} from '@open-pencil/core/canvas'

export type FrameHeaderEntry = TitleMark | TitleAction

/** The menu that holds whatever the header does not show, so it stays at the end. */
export const LAST_FRAME_ACTION: TitleAction = 'more'

/**
 * What the header above a frame shows: marks and buttons, on every frame and component the canvas
 * names, as long as its title is wide enough. Hidden entries keep their place so showing them restores it.
 */
export interface FrameHeaderLayout {
  marks: TitleMark[]
  actions: TitleAction[]
  hidden: FrameHeaderEntry[]
}

/** Only Play shows until chosen otherwise, and only on frames that can play; More then holds the
 * rest when a title is too narrow for its buttons. */
const HIDDEN_ACTIONS: readonly TitleAction[] = ['export', 'chat', 'more']

export const DEFAULT_FRAME_HEADER: Readonly<FrameHeaderLayout> = {
  marks: [...TITLE_MARKS],
  actions: [...TITLE_ACTIONS],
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
  const actions = completeOrder(stored.actions, TITLE_ACTIONS)
  const known = new Set([...stored.marks, ...stored.actions])
  const hidden = [...marks, ...actions].filter((entry) =>
    known.has(entry) ? stored.hidden.includes(entry) : DEFAULT_FRAME_HEADER.hidden.includes(entry)
  )
  return { marks, actions: withMoreLast(actions), hidden }
}

function withMoreLast(actions: readonly TitleAction[]): TitleAction[] {
  return [...actions.filter((action) => action !== LAST_FRAME_ACTION), LAST_FRAME_ACTION]
}

/** The actions shown on titles, in order. */
export function shownActions({ actions, hidden }: FrameHeaderLayout): TitleAction[] {
  return actions.filter((action) => !hidden.includes(action))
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
