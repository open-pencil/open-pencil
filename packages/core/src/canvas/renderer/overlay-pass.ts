import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { drawGuides } from '#core/canvas/guides/draw'
import { drawIssueHighlight, drawIssueMarkers } from '#core/canvas/issues/draw'
import { placeIssueMarkers } from '#core/canvas/issues/layout'
import { drawComponentLabels, drawFrameTitles, drawSectionTitles } from '#core/canvas/labels/draw'
import { cachedGlyphWidth } from '#core/canvas/labels/paragraphs'
import {
  drawAutoLayoutHover,
  drawFlashes,
  drawHoverHighlight,
  drawLayoutInsertIndicator,
  drawMarquee,
  drawMeasurements,
  drawPresenceCursors,
  drawSelection,
  drawSnapGuides,
  drawSnapMarks
} from '#core/canvas/overlays'
import { drawAIOverlays } from '#core/canvas/overlays/ai'
import { drawComponentSetBorders } from '#core/canvas/overlays/component-sets'
import { drawConnectorTarget } from '#core/canvas/overlays/connectors'
import { drawDropTarget, drawEditingText } from '#core/canvas/overlays/feedback'
import { drawBlurRampHandles } from '#core/canvas/overlays/handles/blur-ramp'
import { drawGradientHandles } from '#core/canvas/overlays/handles/gradient'
import { drawImageCropHandles } from '#core/canvas/overlays/handles/image-crop'
import { drawMeshHandles } from '#core/canvas/overlays/handles/mesh'
import { drawQuickAddHandles } from '#core/canvas/overlays/handles/quick-add'
import { drawShaderHandles } from '#core/canvas/overlays/handles/shader'
import { drawShapeHandles } from '#core/canvas/overlays/handles/shape'
import { drawLayoutOutlines } from '#core/canvas/overlays/layout-outlines'
import { drawMeasurementSegment } from '#core/canvas/overlays/measurement'
import { drawNodeEditOverlay } from '#core/canvas/overlays/node-edit'
import { drawPenOverlay, drawPencilOverlay } from '#core/canvas/overlays/pen'
import { drawPixelGrid } from '#core/canvas/overlays/pixel-grid'
import { drawCodeFocus } from '#core/canvas/overlays/selection'
import { drawEmptyCodeInstances, drawSlotOutlines } from '#core/canvas/overlays/slots'
import type { PageKey } from '#core/canvas/renderer/page-key'
import type { RenderOverlays, SkiaRenderer } from '#core/canvas/renderer/skia'
import { drawRulers } from '#core/canvas/rulers'
import { drawTextMatches } from '#core/canvas/text-matches'
import { RULER_SIZE } from '#core/constants'
import { editedBlurRamp } from '#core/editor/handles/blur-ramp'
import { editedGradient } from '#core/editor/handles/gradient'
import { editedImageCrop } from '#core/editor/handles/image-crop'
import { editedMesh } from '#core/editor/handles/mesh'
import { hasShaderHandles } from '#core/editor/handles/shader'

function measurementVisible(overlays: RenderOverlays): boolean {
  return (
    overlays.measurementMode !== undefined &&
    overlays.measurementMode !== 'off' &&
    !overlays.editingTextId &&
    !overlays.nodeEditState &&
    !overlays.penState
  )
}

export function drawLabelPass(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  selectedIds: ReadonlySet<string>,
  overlays?: RenderOverlays
): void {
  const profiler = r.profiler
  profiler.beginPhase('render:frameTitles')
  drawFrameTitles(r, canvas, graph, selectedIds, overlays)
  profiler.endPhase('render:frameTitles')
  profiler.beginPhase('render:sectionTitles')
  drawSectionTitles(r, canvas, graph, overlays)
  profiler.endPhase('render:sectionTitles')
  profiler.beginPhase('render:componentLabels')
  drawComponentLabels(r, canvas, graph, selectedIds, overlays)
  profiler.endPhase('render:componentLabels')
}

function suppressedIssueIds(overlays: RenderOverlays): Set<string> {
  const ids = new Set<string>()
  if (overlays.editingTextId) ids.add(overlays.editingTextId)
  if (overlays.nodeEditState) ids.add(overlays.nodeEditState.nodeId)
  return ids
}

/** Whether the selected layer's picture is being cropped, where its handles can be dragged. */
function hasImageCropHandles(
  r: SkiaRenderer,
  graph: SceneGraph,
  selectedIds: Set<string>,
  overlays: RenderOverlays
): boolean {
  const edit = overlays.imageCropEdit
  return (
    !overlays.playing &&
    r.editHandles &&
    !!edit &&
    selectedIds.size === 1 &&
    selectedIds.has(edit.nodeId) &&
    editedImageCrop(graph, edit) !== null
  )
}

/**
 * The selection and its handles, or, while a gradient, a mesh gradient, an image crop, or a progressive
 * blur is edited, that paint's or blur's handles in their place, as Figma
 * shows them. A previewing canvas shows neither.
 */
function drawSelectionOrEditHandles(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  selectedIds: Set<string>,
  overlays: RenderOverlays
): void {
  if (hasImageCropHandles(r, graph, selectedIds, overlays)) {
    drawImageCropHandles(r, canvas, graph, overlays.imageCropEdit, overlays.rotationPreview)
    return
  }
  if (!overlays.playing && editedGradient(graph, overlays.gradientEdit)) {
    drawGradientHandles(r, canvas, graph, overlays.gradientEdit, overlays.rotationPreview)
    return
  }
  // A mesh's points take the selection's place only where its handles can be dragged.
  if (!overlays.playing && r.editHandles && editedMesh(graph, overlays.meshEdit)) {
    drawMeshHandles(r, canvas, graph, overlays.meshEdit, overlays.rotationPreview)
    return
  }
  if (!overlays.playing && editedBlurRamp(graph, overlays.blurRampEdit)) {
    drawBlurRampHandles(r, canvas, graph, overlays.blurRampEdit, overlays.rotationPreview)
    return
  }
  if (!overlays.playing && hasShaderHandles(graph, overlays.shaderEdit)) {
    drawShaderHandles(r, canvas, graph, overlays.shaderEdit, overlays.rotationPreview)
    return
  }
  drawSelection(r, canvas, graph, selectedIds, overlays)
  if (
    overlays.quickAddHandles &&
    !overlays.playing &&
    !overlays.transforming &&
    r.editHandles &&
    !overlays.nodeEditState
  )
    drawQuickAddHandles(r, canvas, graph, selectedIds, overlays)
  if (!overlays.transforming && r.editHandles)
    drawShapeHandles(
      r,
      canvas,
      graph,
      selectedIds,
      overlays.shapeHandleHover,
      overlays.rotationPreview
    )
}

/**
 * Lays out markers for this frame and keeps them for hit testing, so the pointer always targets
 * what is drawn. Markers stay attached to their layers through edits and hide while drawing a path.
 * The layers are staged in world space once per change; a frame places the stage in its viewport.
 */
function updateIssueMarkers(r: SkiaRenderer, overlays: RenderOverlays, page: PageKey): void {
  const markers = overlays.designIssues?.markers
  if (!markers || markers.length === 0 || overlays.penState) {
    r.issueMarkers = []
    r.issueMarkerStage.clear()
    return
  }
  const staged = r.issueMarkerStage.update(page, markers, {
    pageId: page.pageId ?? '',
    suppressedIds: suppressedIssueIds(overlays),
    preview: overlays.rotationPreview
  })
  const measureText = (text: string) =>
    r.chromeFonts.size ? cachedGlyphWidth(r, r.chromeFonts.size, text) : 0
  const inset = r.showRulers ? RULER_SIZE : 0
  r.issueMarkers = placeIssueMarkers(staged, {
    view: {
      panX: r.panX,
      panY: r.panY,
      zoom: r.zoom,
      width: r.viewportWidth,
      height: r.viewportHeight,
      insetTop: inset,
      insetLeft: inset
    },
    measureText,
    obstacles: r.overlayObstacles
  })
}

export function drawOverlayPass(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  selectedIds: Set<string>,
  overlays: RenderOverlays,
  page: PageKey
): void {
  const measuring = measurementVisible(overlays)
  const hoveredNodeId =
    measuring || overlays.hoveredNodeId === overlays.nodeEditState?.nodeId
      ? null
      : overlays.hoveredNodeId
  // Over the design and under every editing outline, as in Figma.
  if (overlays.showPixelGrid) drawPixelGrid(r, canvas)
  drawComponentSetBorders(r, canvas, graph, overlays.rotationPreview)
  if (!overlays.playing) drawEmptyCodeInstances(r, canvas, graph, overlays.rotationPreview)
  drawCodeFocus(r, canvas, graph, overlays.codeFocusNodeId, overlays.rotationPreview)
  if (!measuring)
    drawSlotOutlines(r, canvas, graph, selectedIds, hoveredNodeId, overlays.rotationPreview)
  if (!measuring) drawLayoutOutlines(r, canvas, graph, selectedIds, hoveredNodeId, overlays)
  drawTextMatches(r, canvas, graph, overlays, page)
  drawHoverHighlight(r, canvas, graph, hoveredNodeId, overlays.rotationPreview)
  drawIssueHighlight(r, canvas, graph, overlays.designIssues?.highlight, overlays.rotationPreview)
  drawDropTarget(r, canvas, graph, overlays.dropTargetId, overlays.rotationPreview)
  drawConnectorTarget(r, canvas, graph, overlays.connectorTarget, overlays.rotationPreview)
  drawEditingText(r, canvas, graph, overlays)
  r.profiler.beginPhase('render:selection')
  drawSelectionOrEditHandles(r, canvas, graph, selectedIds, overlays)
  if (measuring) drawMeasurements(r, canvas, graph, selectedIds, overlays.hoveredNodeId)
  r.profiler.endPhase('render:selection')

  drawFlashes(r, canvas, graph)
  drawAIOverlays(r, canvas, graph)
  if (overlays.showGuides !== false) {
    if (overlays.guides?.redline) drawMeasurementSegment(r, canvas, overlays.guides.redline.segment)
    drawGuides(r, canvas, graph, overlays.guides)
  }
  drawSnapGuides(r, canvas, overlays.snapGuides)
  drawMarquee(r, canvas, overlays.marquee)
  drawLayoutInsertIndicator(r, canvas, overlays.layoutInsertIndicator)
  if (!measuring && !overlays.transforming && r.editHandles) {
    drawAutoLayoutHover(r, canvas, graph, overlays.autoLayoutHover, overlays.rotationPreview)
  }
  drawNodeEditOverlay(r, canvas, graph, overlays.nodeEditState)
  drawPenOverlay(r, canvas, overlays.penState)
  drawPencilOverlay(r, canvas, overlays.pencilState)
  drawSnapMarks(r, canvas, overlays.snapGuides)
  updateIssueMarkers(r, overlays, page)
  drawIssueMarkers(r, canvas, r.issueMarkers, overlays.designIssues?.hoveredMarkerKey)
  drawPresenceCursors(r, canvas, graph, overlays.presenceCursors)
}

export function drawChromePass(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  selectedIds: Set<string>,
  overlays: RenderOverlays
): void {
  r.profiler.beginPhase('render:rulers')
  if (r.showRulers) {
    const guides = overlays.playing || overlays.showGuides === false ? undefined : overlays.guides
    drawRulers(r, canvas, graph, selectedIds, guides, overlays.rotationPreview)
  }
  r.profiler.endPhase('render:rulers')
  r.profiler.drawHUD(canvas, r.showRulers)
}
