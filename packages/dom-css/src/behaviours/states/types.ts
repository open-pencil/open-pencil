import type { DesignElement, DesignStyleDeclaration, DesignText, LayerMotion } from '#dom-css/types'

import type { TransitionCSS } from '../transition'

/**
 * What must hold on a control's root for a variant to show. Reka and Radix set `data-state`
 * and `data-disabled` themselves; the browser sets the interactions; a generated component
 * sets `data-invalid` from its `invalid` prop, and `data-*` from its props for every other
 * variant property.
 */
export type StateCondition =
  | { type: 'state'; value: string }
  | { type: 'disabled' }
  /** `enabled` when the property that draws invalid draws disabled too, which wins over it. */
  | { type: 'invalid'; enabled?: boolean }
  | {
      type: 'interaction'
      state: 'hover' | 'pressed' | 'focus'
      /** When focus lands on a layer inside the control, such as a field's input. */
      within?: boolean
      /**
       * When the property that draws the interaction draws invalid too: one value shows at a
       * time, and an invalid control keeps its invalid look under the pointer and in focus.
       */
      valid?: boolean
    }
  /** A field whose input holds text. */
  | { type: 'filled' }
  | { type: 'prop'; name: string; value: string }

/** What a variant changes on a layer, and the conditions that show that variant. */
export interface StateRule {
  conditions: StateCondition[]
  /**
   * The layer the state conditions test when it is not the control's root, such as a tab trigger
   * that Reka and Radix mark active itself: the layer the rule styles, one around it, or one
   * inside it, such as an overlay trigger's button, which the layer is tested to hold (`:has`).
   * Variant props are still tested on the root, which carries them, unless the layer is in a
   * portal.
   */
  on?: StateElement
  /** The part of the layer the rule styles: an input's placeholder, or a number input's spinner. */
  pseudo?: 'placeholder' | '-webkit-inner-spin-button'
  style: DesignStyleDeclaration
}

/** A layer of the merged markup: its rest style and what each other variant changes. */
export interface StateElement {
  type: 'element'
  /** The layer path below the variant, with the text when variants label a layer differently. */
  key: string
  /** What the layer draws other than its own box, such as an instance or an icon (`layerKind`). */
  kind: string | undefined
  /** The layer's name, for class names. */
  name: string
  tagName: string
  attrs: Record<string, string>
  base: DesignStyleDeclaration
  rules: StateRule[]
  /** The shader the layer fills with at rest, as the projection keeps it. */
  shader?: DesignElement['shader']
  /** The Lottie file the layer's canvas plays, as the projection keeps it. */
  lottie?: string
  /** Its motion on its frame's timeline, which a component plays with the Motion library. */
  motion?: LayerMotion
  /**
   * It slides its height open and closed, as a collapsible's content does, with this duration
   * and easing; `gap` is what its stack leaves above it.
   */
  collapses?: TransitionCSS & { gap?: string }
  children: StateNode[]
}

export type StateNode = StateElement | DesignText

export interface StateStyles {
  /** The set's name, for the root's class name. */
  name: string
  /** The variant drawing the rest state, which the merged tree starts from. */
  restId: string
  root: StateElement
  /**
   * A layer rendered outside the root, as an overlay's content is in a portal: it and its layers
   * are selected from it rather than from the root, whose descendants they no longer are.
   */
  portal?: StateElement
}
