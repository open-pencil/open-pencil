import { uniq } from 'es-toolkit'

import {
  DEFAULT_TITLE_MARKS,
  TITLE_ACTIONS,
  TITLE_MARKS,
  type TitleAction,
  type TitleLayout,
  type TitleMark
} from '@open-pencil/core/canvas'

export type FrameHeaderEntry = TitleMark | TitleAction

/** When a button shows: on every title, on the title of a frame hovered or selected, or never. */
export const ACTION_VISIBILITIES = ['always', 'hover', 'off'] as const
export type ActionVisibility = (typeof ACTION_VISIBILITIES)[number]

/**
 * What the header above a frame shows: marks and buttons, on every frame and component the canvas
 * names, as long as its title is wide enough. A hidden mark or a button that is off keeps its
 * place, so showing it again restores it; More, which holds what the title does not show, stays
 * last.
 */
export interface FrameHeaderLayout {
  marks: TitleMark[]
  hiddenMarks: TitleMark[]
  actions: TitleAction[]
  visibility: Record<TitleAction, ActionVisibility>
}

/**
 * The name and the status show; Play shows on every frame that can play; Add to chat and More show
 * on hover; Export is off until chosen.
 */
export const DEFAULT_FRAME_HEADER: Readonly<FrameHeaderLayout> = {
  marks: [...TITLE_MARKS],
  hiddenMarks: TITLE_MARKS.filter((mark) => !DEFAULT_TITLE_MARKS.includes(mark)),
  actions: [...TITLE_ACTIONS],
  visibility: { play: 'always', export: 'off', chat: 'hover', more: 'hover' }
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

const isVisibility = (value: unknown): value is ActionVisibility =>
  ACTION_VISIBILITIES.some((visibility) => visibility === value)

/**
 * Reads a stored header: unknown entries and repeats are dropped, and an entry it does not
 * mention, such as one added in a later release, is placed and shown as in the default.
 */
export function normalizeFrameHeader(stored: {
  marks: readonly unknown[]
  hiddenMarks: readonly unknown[]
  actions: readonly unknown[]
  visibility: Readonly<Record<string, unknown>>
}): FrameHeaderLayout {
  const marks = completeOrder(stored.marks, TITLE_MARKS)
  const knownMarks = new Set(stored.marks)
  const hiddenMarks = marks.filter((mark) =>
    knownMarks.has(mark)
      ? stored.hiddenMarks.includes(mark)
      : DEFAULT_FRAME_HEADER.hiddenMarks.includes(mark)
  )
  const actions = withMoreLast(completeOrder(stored.actions, TITLE_ACTIONS))
  const visibility = { ...DEFAULT_FRAME_HEADER.visibility }
  for (const action of TITLE_ACTIONS) {
    const value = stored.visibility[action]
    if (isVisibility(value)) visibility[action] = value
  }
  return { marks, hiddenMarks, actions, visibility }
}

export function setActionVisibility(
  layout: FrameHeaderLayout,
  action: TitleAction,
  visibility: ActionVisibility
): FrameHeaderLayout {
  return { ...layout, visibility: { ...layout.visibility, [action]: visibility } }
}

export function isAction(entry: FrameHeaderEntry): entry is TitleAction {
  return TITLE_ACTIONS.some((action) => action === entry)
}

/** Whether an entry shows: a mark not hidden, or a button not off. */
export function isEntryShown(layout: FrameHeaderLayout, entry: FrameHeaderEntry): boolean {
  return isAction(entry) ? layout.visibility[entry] !== 'off' : !layout.hiddenMarks.includes(entry)
}

/** Shows or hides an entry; a button shown again shows always. */
export function setEntryShown(
  layout: FrameHeaderLayout,
  entry: FrameHeaderEntry,
  shown: boolean
): FrameHeaderLayout {
  if (isAction(entry)) return setActionVisibility(layout, entry, shown ? 'always' : 'off')
  const others = layout.hiddenMarks.filter((mark) => mark !== entry)
  return { ...layout, hiddenMarks: shown ? others : [...others, entry] }
}

function withMoreLast(actions: readonly TitleAction[]): TitleAction[] {
  return [...actions.filter((action) => action !== 'more'), 'more']
}

/** What titles show by this layout: the marks and buttons shown, in order. */
export function titleLayoutOf({
  marks,
  hiddenMarks,
  actions,
  visibility
}: FrameHeaderLayout): TitleLayout {
  return {
    marks: marks.filter((mark) => !hiddenMarks.includes(mark)),
    actions: actions.filter((action) => visibility[action] !== 'off'),
    hoverActions: actions.filter((action) => visibility[action] === 'hover')
  }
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
