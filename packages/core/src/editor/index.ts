export {
  assertNodeEditable,
  getNodeEditCapability,
  ReadOnlyLibraryDefinitionError
} from './capabilities'
export type { NodeEditCapability } from './capabilities'
export {
  FixedLayersError,
  InspectedLayerError,
  MoveOnlyLayersError,
  ReadOnlyDocumentError,
  RefusedEditError
} from './read-only'
export { DEFAULT_SNAPPING_PREFERENCES } from './preferences'
export type { SnappingPreferences } from './preferences'
export { createDocumentGraph } from './document-settings'
export { FIND_LAYER_KINDS, findOnPage, textSearchPattern } from './find'
export type { FindLayerKind, FindMatch, TextReplaceOptions, TextSearchOptions } from './find'
export { gridNudge } from './nudge'
export { figJamColoredLayers, figJamToolbarKind, type FigJamToolbarKind } from './figjam/toolbar'
export { createDefaultEditorSharedState } from './state/shared'
export { editedGradient, editedGradientLayout } from './handles/gradient'
export { editedImageCrop, editedImageCropLayout } from './handles/image-crop'
export { activatePaintEdit } from './state'
export { editedMesh, editedMeshLayout } from './handles/mesh'
export { meshPaintChanges } from './mesh/actions'
export {
  blurRampHandleAt,
  BLUR_RAMP_HANDLE,
  editedBlurRamp,
  editedBlurRampLayout,
  type BlurRampHandle,
  type BlurRampLayout
} from './handles/blur-ramp'
export {
  editedShader,
  hasShaderHandles,
  SHADER_HANDLE,
  shaderHandleAgain,
  shaderHandleAt,
  shaderHandleLayout,
  shaderHandleProp,
  shaderHandles,
  withShaderHandleAt,
  type PlacedShaderHandle,
  type ShaderHandle
} from './handles/shader'
export type { SelectionSpacing } from './alignment'
export { discardDuplicates, type MovePlace } from './undo'
export type { AttachModifiers } from './connectors/attach'
export {
  replaceSelectionColor,
  selectionColors,
  selectionColorsShown,
  type SelectionColor
} from './selection/colors'
export {
  copyEditorViewState,
  createDefaultEditorViewState,
  pickEditorViewState
} from './state/view'
export { createDefaultEditorState, createEditor } from './create'
export {
  LayerThumbnails,
  type LayerThumbnail,
  type LayerThumbnailHost,
  type LayerThumbnailListener,
  type LayerThumbnailOptions,
  type LayerThumbnailRequest
} from './thumbnails/layers'
export { DEFAULT_VIEWPORT_CHROME, NO_INSETS, type ViewportInsets } from './viewport/actions'
export { executeAtomicTool, type AtomicToolOptions } from './history/atomic-tool'
export {
  isEmptyDocumentChange,
  type DocumentChange,
  type DocumentSettings,
  type SelectionChange
} from './history/document-change'
export type { RecordEditOptions, RecordMadeEditOptions } from './history/edit'
export type {
  DocumentUndoChange,
  EditorUndoEntry,
  EditorUndoStep,
  EditorUndoManager,
  PathSessionUndoChange,
  PenPathUndoChange,
  SlideViewUndoChange,
  TextReachUndoChange,
  UndoChange
} from './history/step'
export type { PageSnapshot } from './history/snapshot/page'
export { graphFromDocumentChange, graphFromPageSnapshot } from './history/snapshot/graph'
export type { ClipboardPayload, ClipboardSnapshot, CopyOptions } from './clipboard/copy'
export type { PastedTextLink } from './clipboard/web'
export { pastedPropertyChanges } from './clipboard/paste/properties'
export { resolvePasteTarget } from './clipboard/paste/target'
export { playIslandRoots, slideIslandRoots } from './play/islands'
export {
  currentVisit,
  flowMovePosition,
  flowMoveSeconds,
  flowScreen,
  flowStartId,
  overlayFrame,
  overlayPlace,
  overlaySettings,
  PlayFlow,
  screenFrames,
  startedFlow,
  type FlowFrame,
  type FlowMove,
  type FlowOrigin,
  type FlowOverlay,
  type FlowState,
  type FlowVisit
} from './play/flow'
export {
  PlayInteractions,
  type FollowedAction,
  type PendingChange,
  type PlayLinks
} from './play/interactions'
export {
  DESIGNED_VARIANTS,
  variantStates,
  variantTransitions,
  type PlayVariants
} from './play/variants'
export {
  liveFrames,
  liveTimelineTime,
  type FramePlay,
  type FramePlayState,
  type LiveFrame,
  type LiveIsland,
  type LiveFrames,
  type LiveInputs
} from './play/in-place'
export { previewMoving, previewSeconds, previewTimelineTime } from './views/preview'
export {
  playStateResolver,
  resolvePlayState,
  type InstanceState,
  type PlayStateResolver
} from './play/states'
export {
  canvasRootId,
  EDIT_VIEW,
  NO_HOST_RESTRICTIONS,
  resolveEditorProfile,
  stagedSlide
} from './views'
export type {
  CanvasView,
  EditorProfile,
  EditorProfileInputs,
  EditorRestrictions,
  LayerEdits,
  LiveRun,
  PathEdits,
  PreviewMotion
} from './views'
export type { ShaderRasterizer } from './shaders/types'
export { editsHandlesOnly } from './vector/limits'
export type { NodeEditExitOptions, NodeEditOptions, NodeEditState } from './vector/types'
export type { PenPress, PenPressEvent, PenPressKind, PenReleaseEvent } from './shapes/pen/gesture'
export type { DecidedMove, MoveChange, MovePolicy } from './move-policy'
export type { ShaderPaintList } from './shaders/actions'
export type { Editor } from './create'
export type {
  PageSwitchProgress,
  PreparedPage,
  PreparePageOptions,
  SwitchPageOptions
} from './pages'
export type { ExposableComponentField } from './components/authoring/context'
export type { VariableTokenFields } from './variables/actions'
export { reapplyInstanceComponentProperties } from './components/properties'
export { createGuideActions } from './guides'
export { createPageLayouts } from './pages/layouts'
export { createTextActions } from './text'
export { resizedPathTextGlyphs } from './text/path-edit'
export { opacityFromBuffer } from './nodes/actions'
export { layerTypeOptions, type LayerType } from './structure/layer-type'
export type { NodePreview } from './nodes/preview'
export {
  BOARD_TOOL_SHORTCUTS,
  BOARD_TOOLS,
  DECK_TOOL_SHORTCUTS,
  EDITOR_TOOLS,
  TOOL_SHORTCUTS
} from './tool-registry'
export {
  applySampledColor,
  eyedropperChanges,
  sampleSceneColor,
  sampleScenePixels,
  scenePixelColor
} from './eyedropper'
export type { EyedropperTarget, ScenePixels } from './eyedropper'
export type { RenameSelectionOptions, RenameSelectionPreview } from './structure/rename'
export type { EditorToolDef } from './tool-registry'
export type { SpecBlockDirection } from './specs/blocks'
export type { SpecFormatting, SpecMark } from './specs/format'
export type {
  VariantConflict,
  VariantMutationResult,
  VariantValidationIssue
} from './components/variants'
export type {
  ClipboardImageResolution,
  EditorContext,
  EditorEventName,
  EditorEvents,
  RenderVersions,
  RepaintRequest,
  EditorOptions,
  EditorState,
  EditorSharedState,
  EditorViewState,
  FigmaClipboardImageResolver,
  ResumedPath,
  ShapeHandleHover,
  BlurRampEdit,
  GradientEdit,
  ImageCropEdit,
  MeshEdit,
  ShaderEdit,
  Tool
} from './types'
