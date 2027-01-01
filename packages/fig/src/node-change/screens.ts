import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneNode } from '@open-pencil/scene-graph'
import {
  DEFAULT_OVERLAY,
  OVERLAY_POSITIONS,
  SCROLL_DIRECTIONS,
  type FlowStart,
  type OverlaySettings,
  type ScrollBehavior
} from '@open-pencil/scene-graph/interactions'

import type { KiwiNodeChange } from './export/context'
import { safeColor } from './paint'

const SCROLL_BEHAVIORS = {
  SCROLLS: 'SCROLLS',
  FIXED_WHEN_CHILD_OF_SCROLLING_FRAME: 'FIXED',
  STICKY_SCROLLS: 'STICKY'
} as const satisfies Record<NonNullable<NodeChange['scrollBehavior']>, ScrollBehavior>

const SCROLL_BEHAVIOR_RECORDS = {
  SCROLLS: 'SCROLLS',
  FIXED: 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME',
  STICKY: 'STICKY_SCROLLS'
} as const satisfies Record<ScrollBehavior, NonNullable<NodeChange['scrollBehavior']>>

const RECORDED_BEHAVIORS = Object.values(SCROLL_BEHAVIOR_RECORDS)

/** A record's value, or `fallback` for one a newer schema added, which the file names itself. */
const known = <T extends string>(values: readonly T[], value: T | undefined, fallback: T): T =>
  value !== undefined && values.includes(value) ? value : fallback

/** Null for a record that says nothing of overlays, which opens as Figma's default does. */
function overlaySettings(nc: NodeChange): OverlaySettings | null {
  const {
    overlayPositionType: position,
    overlayBackgroundInteraction: interaction,
    overlayBackgroundAppearance: appearance
  } = nc
  if (!position && !interaction && !appearance) return null
  const shown = appearance?.backgroundType === 'SOLID_COLOR' && appearance.backgroundColor
  return {
    position: known(OVERLAY_POSITIONS, position, DEFAULT_OVERLAY.position),
    closesOutside: interaction === 'CLOSE_ON_CLICK_OUTSIDE',
    background: shown ? safeColor(shown) : null
  }
}

function flowStart({ prototypeStartingPoint: start }: NodeChange): FlowStart | null {
  if (!start) return null
  return {
    name: start.name ?? '',
    description: start.description ?? '',
    order: start.position ?? ''
  }
}

/** How a record's layer scrolls, opens as an overlay, and starts a flow. */
export function extractScreenProps(
  nc: NodeChange
): Pick<SceneNode, 'scrollDirection' | 'scrollBehavior' | 'overlay' | 'flowStart'> {
  return {
    scrollDirection: known(SCROLL_DIRECTIONS, nc.scrollDirection, 'NONE'),
    scrollBehavior: SCROLL_BEHAVIORS[known(RECORDED_BEHAVIORS, nc.scrollBehavior, 'SCROLLS')],
    overlay: overlaySettings(nc),
    flowStart: flowStart(nc)
  }
}

/** Writes them where they differ from what Figma reads in a record that leaves them out. */
export function serializeScreenProps(node: SceneNode, nc: KiwiNodeChange): void {
  const { scrollDirection, scrollBehavior, overlay, flowStart: start } = node
  if (scrollDirection !== 'NONE') nc.scrollDirection = scrollDirection
  if (scrollBehavior !== 'SCROLLS') nc.scrollBehavior = SCROLL_BEHAVIOR_RECORDS[scrollBehavior]
  if (overlay) {
    nc.overlayPositionType = overlay.position
    nc.overlayBackgroundInteraction = overlay.closesOutside ? 'CLOSE_ON_CLICK_OUTSIDE' : 'NONE'
    nc.overlayBackgroundAppearance = overlay.background
      ? { backgroundType: 'SOLID_COLOR', backgroundColor: overlay.background }
      : { backgroundType: 'NONE' }
  }
  if (start)
    nc.prototypeStartingPoint = {
      name: start.name,
      description: start.description,
      position: start.order
    }
}
