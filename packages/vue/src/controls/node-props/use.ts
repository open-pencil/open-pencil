import {
  MIXED,
  createNodePropScrubActions,
  createNodePropSelectionState
} from '#vue/controls/node-props/helpers'
import { useEditor } from '#vue/editor/context'

/** Sentinel value returned when a property differs across multiple selected nodes. */
export { MIXED }

/** Property value that may either be concrete or mixed across the selection. */
export type { MixedValue } from '#vue/controls/node-props/helpers'

/**
 * Returns shared property-panel helpers for the current selection.
 *
 * This composable centralizes mixed-value detection and the previewed, multi-selection edits used by
 * higher-level controls.
 */
export function useNodeProps() {
  const store = useEditor()
  const { node, nodes, isMulti, active, activeNode, prop, merged } =
    createNodePropSelectionState(store)

  const { updateProp, commitProp, cancelProp } = createNodePropScrubActions(store)

  return {
    store,
    node,
    nodes,
    isMulti,
    active,
    activeNode,
    prop,
    merged,
    updateProp,
    commitProp,
    cancelProp
  }
}
