import type { Canvas, SkPicture } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { getAxisAlignedWorldBounds } from '@open-pencil/scene-graph/coordinate'

import { needsImagePreviews } from '#core/canvas/images/previews'
import { recordSamplingDetail } from '#core/canvas/images/sampling'
import { emptyTitleHits } from '#core/canvas/labels/title/hits'
import { selectionHandles } from '#core/canvas/overlays/selection'
import { paintPageBackground } from '#core/canvas/page/background'
import { type PageKey, pageKeyFor } from '#core/canvas/renderer/page-key'
import type { RenderOverlays, SkiaRenderer } from '#core/canvas/renderer/skia'
import { passOverTiles } from '#core/canvas/renderer/tiles/frame'
import { warmUpEffectPrograms } from '#core/canvas/warm-up'
import { framePlay, liveFrames } from '#core/editor/play/in-place'
import type { EditorState } from '#core/editor/types'
import { resolveEditorProfile } from '#core/editor/views/profile'
import { stagedSlide } from '#core/editor/views/stage'
import type { EditorProfile } from '#core/editor/views/types'
import { worldRectToScreen } from '#core/geometry'
import { drawPresentation } from '#core/present/draw'
import { emitNavigationTrace } from '#core/profiler'

import { documentSurfaceFor, presentDocumentSurface } from './document-surface'
import { navigating } from './navigation'
import { drawChromePass, drawLabelPass, drawOverlayPass } from './overlay-pass'
import { recordPicture } from './picture'
import { playingTimelines } from './timeline-moments'
import { hasTransientPreviews, renderPageWithPreviews } from './transient-previews'
import { computeContentBounds } from './visual-bounds'

/**
 * Runs `fn` as an export or thumbnail sees the document: saved glyphs included, whatever is being
 * edited. Its bounds and its drawing both take the text as it is saved, so neither crops the other;
 * the edited text's picture is of its live layout, so it is dropped on the way in and out.
 */
export function withoutTextEdit<T>(
  r: Pick<SkiaRenderer, 'editingTextId' | 'invalidateNodePicture'>,
  fn: () => T
): T {
  const editing = r.editingTextId
  if (!editing) return fn()
  r.editingTextId = null
  r.invalidateNodePicture(editing)
  try {
    return fn()
  } finally {
    r.editingTextId = editing
    r.invalidateNodePicture(editing)
  }
}

export function renderSceneToCanvas(
  r: Pick<
    SkiaRenderer,
    | 'worldViewport'
    | 'viewportImageRendering'
    | 'renderNode'
    | 'nodePaths'
    | 'editingTextId'
    | 'invalidateNodePicture'
    | 'documentColorSpace'
    | 'useDocumentColorSpace'
  >,
  canvas: Canvas,
  graph: SceneGraph,
  pageId: string,
  overlays: RenderOverlays = {}
): void {
  r.nodePaths.releaseUncached()
  const prevViewport = r.worldViewport
  const previewMode = r.viewportImageRendering
  const colorSpace = r.documentColorSpace
  r.useDocumentColorSpace(graph.documentColorSpace)
  r.viewportImageRendering = false
  r.worldViewport = { x: -1e9, y: -1e9, w: 2e9, h: 2e9 }
  try {
    withoutTextEdit(r, () => {
      const pageNode = graph.getNode(pageId)
      if (pageNode) {
        for (const childId of pageNode.childIds) r.renderNode(canvas, graph, childId, overlays)
      }
    })
  } finally {
    r.worldViewport = prevViewport
    r.viewportImageRendering = previewMode
    r.useDocumentColorSpace(colorSpace)
  }
}

export type RenderLayer = 'full' | 'scene' | 'overlays'

/** Whether the pixel grid shows: on an edited canvas whose profile has one, unless turned off. */
function showsPixelGrid(profile: EditorProfile, state: EditorState): boolean {
  return profile.editChrome && profile.pixelGrid && state.showPixelGrid !== false
}

/**
 * Lets go of decoded images and recorded pictures when the canvas starts drawing another document,
 * or another page of one shown with image previews.
 */
function syncImageMemory(r: SkiaRenderer, state: EditorState, graph: SceneGraph): void {
  const previewMode = r.images.previews.enabled && needsImagePreviews(graph)
  if (
    r.images.memoryGraph !== graph ||
    r.viewportImageRendering !== previewMode ||
    (previewMode && r.images.memoryPage !== state.currentPageId)
  ) {
    r.invalidateAllPictures()
    r.images.cache.clear()
    r.clearPreviewMemory()
    // Previews of another document hold its encoded images, which a document without
    // previews would otherwise keep alive.
    if (r.images.memoryGraph !== graph) {
      r.images.previews.release()
      r.images.fillUsers.clear()
    }
    r.images.memoryGraph = graph
    r.images.memoryPage = state.currentPageId
  }
  r.viewportImageRendering = previewMode
}

export function renderFromEditorState(
  r: SkiaRenderer,
  state: EditorState,
  graph: SceneGraph,
  textEditor: unknown,
  viewportWidth: number,
  viewportHeight: number,
  showRulers = true,
  dpr = 1,
  layer: RenderLayer = 'full',
  interactive = false
): void {
  const presentation = resolveEditorProfile(state).presentation
  if (presentation) {
    Object.assign(r, { dpr, viewportWidth, viewportHeight, chromeMotion: undefined })
    drawPresentation(r, graph, presentation())
    return
  }
  r.useDocumentColorSpace(graph.documentColorSpace)
  r.recordPicturesIn(graph.documentColorSpace)
  syncImageMemory(r, state, graph)
  r.dpr = dpr
  r.panX = state.panX
  r.panY = state.panY
  r.zoom = state.zoom
  r.viewportWidth = viewportWidth
  r.viewportHeight = viewportHeight
  r.showRulers = showRulers
  r.pageColor = state.pageColor
  r.setRulerTheme(state.rulerTheme ?? null)
  r.setSelectionTheme(state.selectionTheme)
  r.pageId = state.currentPageId
  stageSlide(r, state, graph)
  r.navigationPhase = state.navigation.phase
  r.navigationGeneration = state.navigation.generation
  const profile = resolveEditorProfile(state)
  const { editChrome, edits } = profile
  const live = liveFrames(graph, state)
  const { motion, moments } = playingTimelines(r, graph, state, live.frames)
  const playIslands =
    live.islands.length > 0 ? new Set(live.islands.map(({ id }) => id)) : undefined
  // Chrome sits on layers where the open timeline draws them.
  r.chromeMotion = editChrome ? motion : undefined
  r.pageDotGrid = profile.dotGrid
  r.sectionTitles = profile.sectionTitles
  r.editHandles = edits && profile.layerEdits === 'all'
  render(
    r,
    graph,
    editChrome ? state.selectedIds : new Set<string>(),
    {
      playing: !editChrome,
      playIslands,
      // The Animate tab's Play moves the slide's layers through its build.
      layerMotion: state.buildPreview?.layers,
      // The Motion timeline draws its frame at the playhead.
      motion,
      moments,
      hoveredNodeId: editChrome ? state.hoveredNodeId : null,
      showPixelGrid: showsPixelGrid(profile, state),
      titleLayout: state.titleLayout,
      titlePlay: (node) => framePlay(graph, state, node.id),
      hoveredTitleButton: editChrome ? state.hoveredTitleButton : null,
      hoveredTitleRow: editChrome ? state.hoveredTitleRow : null,
      gradientEdit: state.gradientEdit,
      blurRampEdit: state.blurRampEdit,
      meshEdit: state.meshEdit,
      imageCropEdit: state.imageCropEdit,
      shaderEdit: state.shaderEdit,
      transforming: state.transforming,
      measurementMode: state.measurementMode,
      editingTextId: state.editingTextId,
      renamingLabelId: state.renamingLabelId,
      textEditor: textEditor as RenderOverlays['textEditor'],
      marquee: state.marquee,
      snapGuides: state.snapGuides,
      showGuides: state.showGuides,
      guides: state.guides,
      rotationPreview: state.rotationPreview,
      dropTargetId: state.dropTargetId,
      layoutInsertIndicator: state.layoutInsertIndicator,
      penState: state.penState
        ? {
            ...state.penState,
            cursorX: state.penCursorX ?? undefined,
            cursorY: state.penCursorY ?? undefined
          }
        : null,
      pencilState: state.pencilState,
      nodeEditState: state.nodeEditState ?? null,
      presenceCursors: state.presenceCursors,
      designIssues: state.designIssues,
      textMatches: state.textMatches,
      codeFocusNodeId: state.codeFocusNodeId,
      autoLayoutHover: state.autoLayoutHover,
      ...selectionHandles(state, profile),
      connectorTarget: state.connectorTarget
    },
    // Recorded pictures follow what the canvas draws, not every document change.
    state.canvasVersion,
    layer,
    interactive
  )
  warmUpEffectPrograms(r, graph, layer, state.sceneVersion, interactive)
}

function sceneContentDependsOnOverlay(overlays: RenderOverlays): boolean {
  return (
    overlays.rotationPreview != null ||
    overlays.nodeEditState != null ||
    overlays.playing === true ||
    // A frame played in place is left to its island, which no recorded picture shows.
    overlays.playIslands != null ||
    // A build or a timeline playing on the canvas moves its layers every frame.
    overlays.layerMotion != null ||
    overlays.motion != null ||
    // A file a layer plays, such as a Lottie frame's, is drawn at the moment it is at.
    overlays.moments != null
  )
}

function scenePictureMissReason(
  r: SkiaRenderer,
  overlays: RenderOverlays,
  page: PageKey,
  hasPositionPreview: boolean
): string {
  if (hasPositionPreview) return 'position-preview'
  if (hasTransientPreviews(r, page.graph)) return 'transient-preview'
  if (sceneContentDependsOnOverlay(overlays)) return 'volatile-overlay'
  const recorded = r.wholeScene.page
  if (r.wholeScene.pictures.size === 0 || !recorded) return 'missing-picture'
  if (page.positionPreviewVersion !== recorded.positionPreviewVersion)
    return 'position-preview-version'
  if (page.sceneVersion !== recorded.sceneVersion) return 'scene-version'
  if (r.fontGeneration !== r.wholeScene.fontGeneration) return 'font-generation'
  if (page.pageId !== recorded.pageId) return 'page'
  if (page.graph !== recorded.graph) return 'document'
  if (!scenePictureToReplay(r)) {
    return 'image-sampling'
  }
  return 'unknown'
}

interface SceneReplay {
  picture: SkPicture
  sampledAlike: boolean
}

function scenePictureToReplay(r: SkiaRenderer): SceneReplay | undefined {
  const { pictures } = r.wholeScene
  const sampledAlike = pictures.at(r.images.detailScale)
  if (sampledAlike) {
    return { picture: sampledAlike.picture, sampledAlike: true }
  }
  const latest = navigating(r.navigationPhase) ? pictures.latest : undefined
  return latest && { picture: latest.picture, sampledAlike: false }
}

function scenePicturesRecordedFor(r: SkiaRenderer, page: PageKey): boolean {
  return r.wholeScene.page === page && r.fontGeneration === r.wholeScene.fontGeneration
}

function canUseScenePicture(
  r: SkiaRenderer,
  page: PageKey,
  requiresUncachedSceneRender: boolean
): boolean {
  return (
    !requiresUncachedSceneRender &&
    scenePicturesRecordedFor(r, page) &&
    scenePictureToReplay(r) !== undefined
  )
}

function getSceneRenderPolicy(
  r: SkiaRenderer,
  overlays: RenderOverlays,
  page: PageKey,
  layer: RenderLayer,
  interactive: boolean
) {
  // Only the preview moved since the pictures were recorded. A canvas drawn without a version
  // (-1) never records one.
  const recorded = r.wholeScene.page
  const hasPositionPreview =
    page.positionPreviewVersion !== (recorded?.positionPreviewVersion ?? -1) &&
    page.sceneVersion === (recorded?.sceneVersion ?? -1)
  // Image previews arrive over time; the uncached path redraws everything to show each one, the
  // tiled path redraws only the nodes that drew the image (flushDecodedPreviews).
  const tilesHoldPreviews = layer === 'scene'
  const requiresUncachedSceneRender =
    (r.viewportImageRendering && !tilesHoldPreviews) ||
    interactive ||
    hasPositionPreview ||
    sceneContentDependsOnOverlay(overlays) ||
    hasTransientPreviews(r, page.graph)
  return {
    requiresUncachedSceneRender,
    canUsePicture: canUseScenePicture(r, page, requiresUncachedSceneRender),
    cacheMissReason: interactive
      ? 'active-edit'
      : scenePictureMissReason(r, overlays, page, hasPositionPreview)
  }
}

const now = typeof performance !== 'undefined' ? () => performance.now() : () => 0

function measure<T>(fn: () => T): { value: T; duration: number } {
  const start = now()
  const value = fn()
  return { value, duration: now() - start }
}

/** Labels, editing overlays, and rulers; a previewing canvas keeps only the rulers' chrome pass. */
function drawAboveScene(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  selectedIds: Set<string>,
  overlays: RenderOverlays,
  page: PageKey
): void {
  canvas.save()
  canvas.scale(r.dpr, r.dpr)
  clipToStage(r, canvas, graph)
  r.labelCache.update(graph, page.pageId, page.sceneVersion, page.positionPreviewVersion)
  r.statusLabels = []
  r.titleHits = emptyTitleHits()
  if (!overlays.playing) {
    if (overlays.showGuides !== false) r.layoutGrids.draw(r, canvas, page, overlays)
    drawLabelPass(r, canvas, graph, selectedIds, overlays)
  }
  canvas.restore()

  canvas.save()
  canvas.scale(r.dpr, r.dpr)
  if (!overlays.playing) drawOverlayPass(r, canvas, graph, selectedIds, overlays, page)
  drawChromePass(r, canvas, graph, selectedIds, overlays)
  canvas.restore()
}

export function render(
  r: SkiaRenderer,
  graph: SceneGraph,
  selectedIds: Set<string>,
  overlays: RenderOverlays = {},
  sceneVersion = -1,
  layer: RenderLayer = 'full',
  interactive = false
): void {
  // Every entry point draws in the profile of the graph it is given.
  r.useDocumentColorSpace(graph.documentColorSpace)
  r.recordPicturesIn(graph.documentColorSpace)
  r.editingTextId = overlays.editingTextId ?? null
  emitNavigationTrace('render:start', {
    layer,
    sceneVersion,
    panX: r.panX,
    panY: r.panY,
    zoom: r.zoom
  })
  r.syncFontGeneration()
  r.prepareImagePreviews(graph)
  r.nodePaths.releaseUncached()
  r.frameGeometry = null
  const page = pageKeyFor(r.pageKey, graph, r.pageId, sceneVersion)
  r.pageKey = page
  const p = r.profiler
  p.beginFrame()
  p.setScenePictureDrawTime(0)
  p.setScenePictureRecordTime(0)
  p.setFlushTime(0)

  graph.clearAbsPosCache()

  const canvas = r.surface.getCanvas()
  // The scene draws in the document's color space, on the screen or on a surface shown on it.
  const documentSurface = layer === 'overlays' ? null : documentSurfaceFor(r)
  const sceneCanvas = documentSurface?.getCanvas() ?? canvas
  if (layer === 'overlays') {
    canvas.clear(r.ck.Color4f(0, 0, 0, 0))
  }

  r.worldViewport = {
    x: -r.panX / r.zoom,
    y: -r.panY / r.zoom,
    w: r.viewportWidth / r.zoom,
    h: r.viewportHeight / r.zoom
  }
  r.images.detailScale = r.zoom * r.dpr
  if (layer !== 'overlays') r.beginImagePreviewDemands(r.navigationGeneration, page.sceneVersion)

  const { requiresUncachedSceneRender, canUsePicture, cacheMissReason } = getSceneRenderPolicy(
    r,
    overlays,
    page,
    layer,
    interactive
  )

  if (layer !== 'overlays') {
    if (requiresUncachedSceneRender) passOverTiles(r)
    const beginScene = () => {
      const origin = { x: r.panX * r.dpr, y: r.panY * r.dpr }
      paintPageBackground(r, sceneCanvas, origin, r.zoom * r.dpr)
      sceneCanvas.scale(r.dpr, r.dpr)
      clipToStage(r, sceneCanvas, graph)
    }
    const sceneSaves = sceneCanvas.save()
    try {
      p.beginPhase('render:scene')
      if (layer === 'scene' && !requiresUncachedSceneRender) {
        // The scene layer is tiles, idle or moving; the whole-scene picture serves one canvas.
        const tiled = r.tiledScene.renderFrame(
          r,
          sceneCanvas,
          graph,
          sceneVersion,
          r.navigationGeneration,
          beginScene
        )
        r.tiledScenePending = tiled.pending
        r.tiledSceneBackgroundPending = tiled.backgroundPending
        r.tiledSceneCovered = tiled.covered
        p.setScenePictureMode('hit', tiled.covered ? 'tiled' : 'tiled-fallback')
      } else {
        beginScene()
        sceneCanvas.translate(r.panX, r.panY)
        sceneCanvas.scale(r.zoom, r.zoom)
        renderSceneContent(
          r,
          sceneCanvas,
          graph,
          overlays,
          page,
          canUsePicture,
          cacheMissReason,
          requiresUncachedSceneRender
        )
      }
      p.endPhase('render:scene')
    } finally {
      sceneCanvas.restoreToCount(sceneSaves)
    }
    if (documentSurface) presentDocumentSurface(canvas, documentSurface)
  }

  if (layer !== 'scene') drawAboveScene(r, canvas, graph, selectedIds, overlays, page)
  if (layer !== 'overlays') r.requestImagePreviews(graph)

  p.beginPhase('render:flush')
  const { duration: flushDuration } = measure(() => r.surface.flush())
  p.setFlushTime(flushDuration)
  p.endPhase('render:flush')

  p.setNodeCounts(r.drawCounts.nodes, r.drawCounts.culled)
  p.endFrame()
  emitNavigationTrace('render:end', {
    layer,
    sceneVersion,
    panX: r.panX,
    panY: r.panY,
    zoom: r.zoom,
    flushMs: flushDuration,
    nodes: r.drawCounts.nodes,
    culledNodes: r.drawCounts.culled
  })
}

/** Takes the slide on the stage for the frame about to be drawn. */
function stageSlide(r: SkiaRenderer, state: EditorState, graph: SceneGraph): void {
  r.stagedSlideId = stagedSlide(graph, state)?.id ?? null
}

/** Leaves only the slide on the stage, if there is one, to what is drawn next. */
function clipToStage(r: SkiaRenderer, canvas: Canvas, graph: SceneGraph): void {
  const slide = r.stagedSlideId ? graph.getNode(r.stagedSlideId) : undefined
  if (!slide) return
  const { x, y, width, height } = worldRectToScreen(r, getAxisAlignedWorldBounds(slide, graph))
  canvas.clipRect(r.ck.XYWHRect(x, y, width, height), r.ck.ClipOp.Intersect, true)
}

function renderSceneContent(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  overlays: RenderOverlays,
  page: PageKey,
  canUsePicture: boolean,
  cacheMissReason: string,
  requiresUncachedSceneRender: boolean
): void {
  const p = r.profiler
  if (canUsePicture) {
    const replay = scenePictureToReplay(r)
    p.setScenePictureMode('hit', replay?.sampledAlike === false ? 'navigating-sampling' : '')
    p.beginPhase('render:drawPicture')
    if (replay) {
      const { duration } = measure(() => canvas.drawPicture(replay.picture))
      p.setScenePictureDrawTime(duration)
    }
    p.endPhase('render:drawPicture')
  } else if (requiresUncachedSceneRender) {
    p.setScenePictureMode('volatile', cacheMissReason)
    r.drawCounts.nodes = 0
    r.drawCounts.culled = 0
    p.beginPhase('render:volatile')
    renderPageChildren(r, canvas, graph, overlays)
    p.endPhase('render:volatile')
  } else {
    p.setScenePictureMode('record', cacheMissReason)
    r.drawCounts.nodes = 0
    r.drawCounts.culled = 0
    p.beginPhase('render:recordPicture')
    const { duration } = measure(() => recordScenePicture(r, canvas, graph, page))
    p.setScenePictureRecordTime(duration)
    p.endPhase('render:recordPicture')
  }
}

function renderPageChildren(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  overlays: RenderOverlays
): void {
  if (renderPageWithPreviews(r, canvas, graph, overlays)) return
  const pageNode = graph.getNode(r.pageId ?? graph.rootId)
  if (!pageNode) return
  for (const childId of pageNode.childIds) {
    r.renderNode(canvas, graph, childId, overlays)
  }
}

function recordScenePicture(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  page: PageKey
): void {
  if (!scenePicturesRecordedFor(r, page)) {
    r.wholeScene.pictures.release()
  }
  const prevViewport = r.worldViewport
  r.worldViewport = { x: -1e6, y: -1e6, w: 2e6, h: 2e6 }
  try {
    const pageNode = graph.getNode(r.pageId ?? graph.rootId)
    const sceneContentBounds = pageNode ? computeContentBounds(graph, pageNode.childIds) : null
    const sceneBounds = sceneContentBounds
      ? {
          x: sceneContentBounds.minX,
          y: sceneContentBounds.minY,
          width: sceneContentBounds.maxX - sceneContentBounds.minX,
          height: sceneContentBounds.maxY - sceneContentBounds.minY
        }
      : { x: 0, y: 0, width: 1, height: 1 }
    const padding = 1024
    const bounds = r.ck.LTRBRect(
      sceneBounds.x - padding,
      sceneBounds.y - padding,
      sceneBounds.x + sceneBounds.width + padding,
      sceneBounds.y + sceneBounds.height + padding
    )
    const { value: picture, detail } = recordSamplingDetail(r, () =>
      recordPicture(r, bounds, (recCanvas) => {
        for (const childId of pageNode?.childIds ?? []) {
          r.renderNode(recCanvas, graph, childId, {})
        }
      })
    )
    r.wholeScene.pictures.put({ picture, samplingDetail: detail })
    r.wholeScene.page = page
    r.wholeScene.fontGeneration = r.fontGeneration
    canvas.drawPicture(picture)
  } finally {
    r.worldViewport = prevViewport
  }
}
