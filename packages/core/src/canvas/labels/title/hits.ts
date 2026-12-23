import { labelAreaAt, type LabelHitArea } from '#core/canvas/labels/hit-test'

import type { TitleButtonRef } from './types'

/** A title button drawn in the last frame, in canvas-element CSS pixels, for hit testing. */
export interface PlacedTitleButton extends LabelHitArea, TitleButtonRef {}

/**
 * The row of a title whose buttons show on hover, in canvas-element CSS pixels: the pointer over
 * any of it keeps them shown, so they stay put on the way to them.
 */
export interface PlacedTitleRow extends LabelHitArea {
  nodeId: string
}

/** Where a title drew its layer's name, from its left end, in screen pixels. */
export interface PlacedTitleName {
  x: number
  maxWidth: number
}

/** Where the titles drawn in the last frame put what the pointer and renaming reach. */
export interface TitleHits {
  buttons: PlacedTitleButton[]
  rows: PlacedTitleRow[]
  /**
   * Where each title drew its layer's name, from its left end in screen pixels, for hit testing
   * and renaming; null for a title that shows none.
   */
  names: Map<string, PlacedTitleName | null>
}

export function emptyTitleHits(): TitleHits {
  return { buttons: [], rows: [], names: new Map() }
}

/** The title row under a point, for keeping its buttons shown while the pointer is on it. */
export const hitTestTitleRows = labelAreaAt<PlacedTitleRow>

/** The topmost title button under a point; buttons drawn last are on top. */
export const hitTestTitleButtons = labelAreaAt<PlacedTitleButton>
