/** What the title above a frame or component shows, in its default order. */
export const TITLE_MARKS = ['name', 'status', 'size'] as const
export type TitleMark = (typeof TITLE_MARKS)[number]

/** The marks a title shows until a host chooses others: the name and the status, as in Figma. */
export const DEFAULT_TITLE_MARKS: readonly TitleMark[] = ['name', 'status']

/** What a host can put at the right end of a frame's or component's title, in its default order. */
export const TITLE_ACTIONS = ['play', 'export', 'chat', 'more'] as const
export type TitleAction = (typeof TITLE_ACTIONS)[number]

/** One button a title draws; playing takes up to three in Play's place. */
export type TitleButton = 'play' | 'motion' | 'reset' | 'stop' | 'export' | 'chat' | 'more'

/**
 * The SVG each title button draws, from its host, such as an icon set's: its shapes are stroked in
 * the title's color, so an icon drawn in outlines in a 24 unit box fits.
 */
export type TitleIcons = Readonly<Record<TitleButton, string>>

/** What frame and component titles show: their marks, and the buttons at their right end. */
export interface TitleLayout {
  /** The marks, in order; the name and the status when unset. */
  marks?: readonly TitleMark[]
  /** The buttons, in order, such as Play on the frames that can play; none when unset. */
  actions?: readonly TitleAction[]
  /** Those of them shown only while their layer is hovered or selected. */
  hoverActions?: readonly TitleAction[]
}

/** One button on one layer's title. */
export interface TitleButtonRef {
  nodeId: string
  button: TitleButton
}
