import { type InjectionKey, inject, provide } from 'vue'

import type { AppliedVariableMode } from '@open-pencil/vue/controls/variable-modes'

/** The variable modes a layer's own `variableModes` apply, labelled for its badge. */
export type LayerModes = (
  variableModes: Readonly<Record<string, string>> | undefined
) => AppliedVariableMode[]

const LAYER_MODES_KEY: InjectionKey<LayerModes> = Symbol('layer-tree-modes')

/** Resolves rows' variable modes against the tree's document; a row reads it in its own computed. */
export function provideLayerModes(modes: LayerModes) {
  provide(LAYER_MODES_KEY, modes)
}

/** The tree's mode resolver, or none outside a tree, such as in an isolated row. */
export function useLayerModes(): LayerModes {
  return inject(LAYER_MODES_KEY, () => [])
}
