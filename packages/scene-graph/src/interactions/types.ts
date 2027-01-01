import type { Vector } from '../primitives'
import type { SlideTransitionStyle } from '../slides/types'
import type { VariableValue } from '../types'
import type { Motion } from '../variables/motion'

/** The devices a key trigger listens to, by Figma's names. */
export const TRIGGER_DEVICES = [
  'KEYBOARD',
  'XBOX_ONE',
  'PS4',
  'SWITCH_PRO',
  'UNKNOWN_CONTROLLER'
] as const
export type TriggerDevice = (typeof TRIGGER_DEVICES)[number]

/** Triggers that need nothing more than their name. */
export const PLAIN_TRIGGERS = [
  'ON_CLICK',
  'ON_HOVER',
  'ON_PRESS',
  'ON_DRAG',
  'ON_MEDIA_END'
] as const

/** Triggers that wait `delay` seconds after the pointer does what they name. */
export const POINTER_TRIGGERS = ['MOUSE_ENTER', 'MOUSE_LEAVE', 'MOUSE_DOWN', 'MOUSE_UP'] as const

/**
 * What a file holds that OpenPencil does not model, as its record held it. It is written again as
 * it was and never played.
 */
export interface UnsupportedInteractionPart {
  type: 'UNSUPPORTED'
  record: Record<string, unknown>
}

/** What starts an interaction, by the plugin API's names. Times are in seconds. */
export type InteractionTrigger =
  | { type: (typeof PLAIN_TRIGGERS)[number] }
  | { type: (typeof POINTER_TRIGGERS)[number]; delay: number }
  | {
      type: 'AFTER_TIMEOUT'
      timeout: number
      /** The TIMING variable the timeout follows while it exists; `timeout` is kept beside it. */
      timeoutVariableId?: string
    }
  | { type: 'ON_KEY_DOWN'; device: TriggerDevice; keyCodes: number[] }
  | { type: 'ON_MEDIA_HIT'; time: number }
  | UnsupportedInteractionPart

/** How one screen or variant gives way to another; an instant change has no transition. */
export interface InteractionTransition extends Motion {
  style: Exclude<SlideTransitionStyle, 'NONE'> | 'SCROLL_ANIMATE'
  /** Whether layers the two sides share animate between them while the screens move. */
  matchLayers?: boolean
}

/**
 * What following a link does: goes to a screen, opens one over this one, swaps the open overlay
 * for another, changes the instance to another variant, or scrolls to a layer.
 */
export const LINK_NAVIGATIONS = ['NAVIGATE', 'OVERLAY', 'SWAP', 'CHANGE_TO', 'SCROLL_TO'] as const
export type LinkNavigation = (typeof LINK_NAVIGATIONS)[number]

/** Whether state on the screen a link opens starts over; unset leaves it to the player. */
export interface LinkResets {
  preserveScroll?: boolean
  resetScroll?: boolean
  resetComponents?: boolean
  resetVideo?: boolean
}

export interface LinkAction extends LinkResets {
  type: 'LINK'
  navigation: LinkNavigation
  /**
   * The layer the link goes to, or null for none. It can name a layer that is gone, or one on a
   * page not loaded yet; such a link does nothing until the layer is there.
   */
  targetId: string | null
  transition: InteractionTransition | null
  /** Where an overlay opens from the layer that opens it, for one placed by hand. */
  overlayPosition?: Vector
  /** How far from the layer a "Scroll to" stops, added to where the layer is. */
  scrollOffset?: Vector
}

/** Sets a variable to a value or to what an expression over variables gives. */
export interface SetVariableAction {
  type: 'SET_VARIABLE'
  variableId: string | null
  value: VariableValue | null
}

/** Runs the actions of the first block whose condition holds; one without a condition always does. */
export interface ConditionalAction {
  type: 'CONDITIONAL'
  blocks: Array<{ condition: VariableValue | null; actions: InteractionAction[] }>
}

export type InteractionAction =
  | LinkAction
  | { type: 'BACK' }
  | { type: 'CLOSE' }
  | { type: 'URL'; url: string; newTab: boolean }
  | SetVariableAction
  | ConditionalAction
  | UnsupportedInteractionPart

/**
 * One interaction of a layer, as a Figma prototype holds it: a trigger and what it does, in
 * order. Its id is the layer's own to tell its interactions apart, and is what an instance names
 * to replace or remove one its component gives it.
 */
export interface Interaction {
  id: string
  trigger: InteractionTrigger
  actions: InteractionAction[]
}

/** What an instance can change about a link and still follow its component for the rest. */
export type LinkChange = Partial<Pick<LinkAction, 'targetId'> & LinkResets>

/**
 * What an instance changes about the links of an interaction its component gives it, by action:
 * where they go and what starts over there. The trigger, the transition, and what is not named
 * stay the component's, as Figma's files keep them.
 */
export interface InteractionChange {
  id: string
  links: LinkChange[]
}

/** What an instance does to one interaction: gives it whole, changes its links, or removes it. */
export type InteractionClaim = Interaction | InteractionChange | null
