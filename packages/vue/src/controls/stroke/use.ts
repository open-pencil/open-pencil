import { computed, ref } from 'vue'

import type { Stroke } from '@open-pencil/scene-graph'
import { newStrokeGeometry } from '@open-pencil/scene-graph/node-defaults'

import { useNodeProps } from '#vue/controls/node-props/use'
import {
  BORDER_SIDES,
  DEFAULT_STROKE,
  SIDE_OPTIONS,
  borderWeight,
  createStrokeGeometryActions,
  createStrokeGeometryState,
  createStrokeSideActions,
  currentAlign,
  currentSides,
  dashState,
  setDash,
  setGap,
  toggleDash,
  updateAlign,
  type StrokeSides
} from '#vue/controls/stroke/helpers'
import { useEditor } from '#vue/editor/context'
import { useMessages } from '#vue/i18n'

import { createStrokeEndpoints } from './endpoints'

/**
 * Returns stroke-related helpers for property panels.
 *
 * This composable provides alignment and side helpers plus mixed-selection
 * state and undo-aware actions for caps, joins, and miter limits.
 */
export function useStrokeControls() {
  const store = useEditor()
  const { nodes, merged } = useNodeProps()
  const strokeText = useMessages('panels/stroke')
  const sideMenuOpen = ref(false)
  const alignOptions = computed(() => [
    { value: 'INSIDE' as const, label: strokeText.value.strokeAlignInside },
    { value: 'CENTER' as const, label: strokeText.value.strokeAlignCenter },
    { value: 'OUTSIDE' as const, label: strokeText.value.strokeAlignOutside }
  ])
  const capOptions = computed(() => [
    { value: 'NONE' as const, label: strokeText.value.strokeCapButt },
    { value: 'ROUND' as const, label: strokeText.value.strokeCapRound },
    { value: 'SQUARE' as const, label: strokeText.value.strokeCapSquare },
    { value: 'ARROW_LINES' as const, label: strokeText.value.strokeCapArrowLines },
    { value: 'ARROW_EQUILATERAL' as const, label: strokeText.value.strokeCapArrowEquilateral }
  ])
  const joinOptions = computed(() => [
    { value: 'MITER' as const, label: strokeText.value.strokeJoinMiter },
    { value: 'BEVEL' as const, label: strokeText.value.strokeJoinBevel },
    { value: 'ROUND' as const, label: strokeText.value.strokeJoinRound }
  ])
  const geometryState = createStrokeGeometryState({ nodes, merged })
  const geometryActions = createStrokeGeometryActions(store, nodes)
  const { selectSide, updateBorderWeight, commitBorderWeight, cancelBorderWeight } =
    createStrokeSideActions(store, sideMenuOpen)

  return {
    endpoints: createStrokeEndpoints(store, nodes, geometryActions.setCap),
    alignOptions,
    capOptions,
    joinOptions,
    ...geometryState,
    ...geometryActions,
    sideOptions: SIDE_OPTIONS,
    borderSides: BORDER_SIDES,
    sideMenuOpen,
    /** A new stroke for the selection: black, with the weight and alignment its first node keeps. */
    get defaultStroke(): Stroke {
      const first = nodes.value.at(0)
      return { ...DEFAULT_STROKE, ...(first ? newStrokeGeometry(first) : {}) }
    },
    /** Aligns the strokes of every selected node. */
    updateAlign: (align: Stroke['align']) => updateAlign(store, nodes.value, align),
    /** The alignment the selected nodes share, or MIXED. */
    currentAlign: () => currentAlign(nodes.value),
    currentSides,
    dashState,
    toggleDash,
    setDash,
    setGap,
    /** One side's weight across the selection, or MIXED. */
    borderWeight: (side: (typeof BORDER_SIDES)[number]) => borderWeight(nodes.value, side),
    /** Strokes the chosen sides of every selected node. */
    selectSide: (side: StrokeSides) => selectSide(side, nodes.value),
    /** Previews one side's weight on every selected node until it commits or cancels. */
    updateBorderWeight: (side: (typeof BORDER_SIDES)[number], value: number) =>
      updateBorderWeight(side, value, nodes.value),
    commitBorderWeight,
    cancelBorderWeight
  }
}
