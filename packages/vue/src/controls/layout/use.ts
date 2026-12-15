import {
  createGridTrackActions,
  createLayoutActions,
  createLayoutSelectionState,
  createPaddingActions,
  createTrackSizingOptions,
  trackLabel
} from '#vue/controls/layout/helpers'
import { useEditor } from '#vue/editor/context'
import { useMessages } from '#vue/i18n'

/**
 * Returns layout-related state and actions for the current selection.
 *
 * Use this composable to build auto-layout and grid panels that need sizing,
 * padding, alignment, and track editing behavior.
 */
export function useLayout() {
  const editor = useEditor()
  const panels = useMessages('panels')

  const {
    node,
    layoutDirection,
    gapAuto,
    alignGrid,
    isInAutoLayout,
    isGrid,
    isFlex,
    widthSizing,
    heightSizing,
    widthSizingOptions,
    heightSizingOptions,
    widthRelative,
    heightRelative,
    relativeBases,
    aspectRatioLocked,
    aspectRatioLockable
  } = createLayoutSelectionState(editor, panels)

  const {
    showIndividualPadding,
    hasUniformPadding,
    hasSymmetricPadding,
    setHorizontalPadding,
    commitHorizontalPadding,
    setVerticalPadding,
    commitVerticalPadding,
    toggleIndividualPadding,
    cancelPaddingPreview
  } = createPaddingActions(editor, node)

  const layoutActions = createLayoutActions({ editor, node })

  const { updateGridTrack, addTrack, removeTrack } = createGridTrackActions(editor, node)

  return {
    editor,
    node,
    layoutDirection,
    gapAuto,
    isInAutoLayout,
    isGrid,
    isFlex,
    widthSizing,
    heightSizing,
    widthSizingOptions,
    heightSizingOptions,
    widthRelative,
    heightRelative,
    relativeBases,
    aspectRatioLocked,
    aspectRatioLockable,
    alignGrid,
    showIndividualPadding,
    hasUniformPadding,
    hasSymmetricPadding,
    trackSizingOptions: createTrackSizingOptions(panels.value),
    cancelPreview: () => {
      cancelPaddingPreview()
      layoutActions.cancelPreview()
    },
    updateProp: layoutActions.updateProp,
    updateSizeLimit: layoutActions.updateSizeLimit,
    setSizeLimitToCurrent: layoutActions.setSizeLimitToCurrent,
    commitSizeLimit: layoutActions.commitSizeLimit,
    addSizeLimit: layoutActions.addSizeLimit,
    removeSizeLimit: layoutActions.removeSizeLimit,
    commitProp: layoutActions.commitProp,
    setAxisSizing: layoutActions.setAxisSizing,
    setRelativeBasis: layoutActions.setRelativeBasis,
    updateRelativePercent: layoutActions.updateRelativePercent,
    updateAxisSize: layoutActions.updateAxisSize,
    commitAxisSize: layoutActions.commitAxisSize,
    toggleAspectRatioLock: layoutActions.toggleAspectRatioLock,
    setHorizontalPadding,
    commitHorizontalPadding,
    setVerticalPadding,
    commitVerticalPadding,
    setAlignment: layoutActions.setAlignment,
    setGapAuto: layoutActions.setGapAuto,
    setLayoutDirection: layoutActions.setLayoutDirection,
    updateGridTrack,
    addTrack,
    removeTrack,
    trackLabel,
    toggleIndividualPadding
  }
}
