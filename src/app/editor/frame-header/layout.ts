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
 * names, as long as its title is wide enough. Hidden entries keep their place so showing them
 * restores it; buttons `onHover` show only while their frame is hovered or selected.
 */
export interface FrameHeaderLayout {
  marks: TitleMark[]
  actions: TitleAction[]
  hidden: FrameHeaderEntry[]
  onHover: TitleAction[]
}

/** When a button shows: on every title, on the title of a frame hovered or selected, or never. */
export const ACTION_VISIBILITIES = ['always', 'hover', 'off'] as const
export type ActionVisibility = (typeof ACTION_VISIBILITIES)[number]

/**
 * Play shows on every frame that can play; Add to chat and More show on hover, More holding the
 * actions the title does not show and the way to customize them; Export is off until chosen.
 */
const HIDDEN_ACTIONS: readonly TitleAction[] = ['export']
const HOVER_ACTIONS: readonly TitleAction[] = ['chat', 'more']

export const DEFAULT_FRAME_HEADER: Readonly<FrameHeaderLayout> = {
  marks: [...TITLE_MARKS],
  actions: [...TITLE_ACTIONS],
  hidden: [...TITLE_MARKS.filter((mark) => !DEFAULT_TITLE_MARKS.includes(mark)), ...HIDDEN_ACTIONS],
  onHover: [...HOVER_ACTIONS]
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
  onHover?: readonly unknown[]
}): FrameHeaderLayout {
  const marks = completeOrder(stored.marks, TITLE_MARKS)
  const actions = withMoreLast(completeOrder(stored.actions, TITLE_ACTIONS))
  const known = new Set([...stored.marks, ...stored.actions])
  const hidden = [...marks, ...actions].filter((entry) =>
    known.has(entry) ? stored.hidden.includes(entry) : DEFAULT_FRAME_HEADER.hidden.includes(entry)
  )
  const onHover = actions.filter(
    (action) =>
      !hidden.includes(action) &&
      (known.has(action) && stored.onHover
        ? stored.onHover.includes(action)
        : HOVER_ACTIONS.includes(action))
  )
  return { marks, actions, hidden, onHover }
}

/** When an action's button shows. */
export function actionVisibility(layout: FrameHeaderLayout, action: TitleAction): ActionVisibility {
  if (layout.hidden.includes(action)) return 'off'
  return layout.onHover.includes(action) ? 'hover' : 'always'
}

export function setActionVisibility(
  layout: FrameHeaderLayout,
  action: TitleAction,
  visibility: ActionVisibility
): FrameHeaderLayout {
  const hidden = layout.hidden.filter((entry) => entry !== action)
  const onHover = new Set(layout.onHover.filter((entry) => entry !== action))
  return {
    ...layout,
    hidden: visibility === 'off' ? [...hidden, action] : hidden,
    // In the buttons' order, so the same choices always read the same.
    onHover: layout.actions.filter((entry) =>
      entry === action ? visibility === 'hover' : onHover.has(entry)
    )
  }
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
