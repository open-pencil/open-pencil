import { shallowRef, type ShallowRef } from 'vue'

import { DESIGNED_VARIANTS, type PlayVariants } from '@open-pencil/core'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { ControlState } from './state'

/**
 * What layers keep from one screen of a prototype to another: a layer with the same name and place
 * on both, as an instance a click changed or a field typed in, shows the same on each.
 */
export interface IslandSession {
  /** The variants interactions brought instances to. */
  variants: ShallowRef<PlayVariants>
  /** What the controls shown so far hold, by layer path. */
  controls: Map<string, ControlState>
}

export const createIslandSession = (): IslandSession => ({
  variants: shallowRef(DESIGNED_VARIANTS),
  controls: new Map()
})

/** How far each part of each screen has been scrolled, by screen and layer path. */
export type ScrollMemory = Map<string, Map<string, Vector>>
