import type { Color } from '../primitives'

/** Which way a frame scrolls what does not fit it while a prototype plays. */
export const SCROLL_DIRECTIONS = ['NONE', 'HORIZONTAL', 'VERTICAL', 'BOTH'] as const
export type ScrollDirection = (typeof SCROLL_DIRECTIONS)[number]

/**
 * What a layer does while the frame around it scrolls: moves with it, stays where it is on the
 * screen, or moves until it reaches the frame's top edge and stays there while its parent is in
 * view.
 */
export const SCROLL_BEHAVIORS = ['SCROLLS', 'FIXED', 'STICKY'] as const
export type ScrollBehavior = (typeof SCROLL_BEHAVIORS)[number]

/** Where an overlay opens on the screen; `MANUAL` takes the place its link gives. */
export const OVERLAY_POSITIONS = [
  'CENTER',
  'TOP_LEFT',
  'TOP_CENTER',
  'TOP_RIGHT',
  'BOTTOM_LEFT',
  'BOTTOM_CENTER',
  'BOTTOM_RIGHT',
  'MANUAL'
] as const
export type OverlayPosition = (typeof OVERLAY_POSITIONS)[number]

/** How a frame opens over a screen. They are the frame's own, whichever link opens it. */
export interface OverlaySettings {
  position: OverlayPosition
  /** Whether a click outside the overlay closes it. */
  closesOutside: boolean
  /** The color laid over the screen under the overlay, or null for none. */
  background: Color | null
}

/** How a frame without settings of its own opens: in the middle, until something closes it. */
export const DEFAULT_OVERLAY: Readonly<OverlaySettings> = {
  position: 'CENTER',
  closesOutside: false,
  background: null
}

/** A flow through a prototype that starts on a frame. */
export interface FlowStart {
  name: string
  description: string
  /** Where the flow is in the page's list, as a fractional order key. */
  order: string
}

/** How a layer that says nothing of it scrolls, opens over others, and starts a flow. */
export const SCREEN_DEFAULTS = {
  scrollDirection: 'NONE',
  scrollBehavior: 'SCROLLS',
  overlay: null,
  flowStart: null
} as const satisfies {
  scrollDirection: ScrollDirection
  scrollBehavior: ScrollBehavior
  overlay: OverlaySettings | null
  flowStart: FlowStart | null
}
