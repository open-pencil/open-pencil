import { isEqual, noop } from 'es-toolkit'

import type { ColorProfile, Effect, SceneNode, SceneGraph, Fill } from '@open-pencil/scene-graph'
import { toExtendedSRGB } from '@open-pencil/scene-graph/color'
import { getAxisAlignedWorldBounds } from '@open-pencil/scene-graph/coordinate'
import { unionVisualBounds, type VisualBounds } from '@open-pencil/scene-graph/geometry'
import type { Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Color, Rect, Vector } from '@open-pencil/scene-graph/primitives'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'

import { createImageFilterCache, createMaskFilterCache } from '#core/canvas/effects'
import { createGlassMapCache } from '#core/canvas/glass/map'
import { materializeImagePreview } from '#core/canvas/images/materialize'
import {
  previewEdgeForPixels,
  previewPixels,
  type ImagePreviewDemand
} from '#core/canvas/images/previews'
import { clearPreviewMemory, createRendererImages } from '#core/canvas/images/state'
import { LabelCache } from '#core/canvas/labels/cache'
import * as LabelHitTest from '#core/canvas/labels/hit-test'
import { LabelParagraphCache } from '#core/canvas/labels/paragraphs'
import { labelHitOptions } from '#core/canvas/labels/style'
import { createMeshCache } from '#core/canvas/mesh/fill'
import { createDashEffectCache } from '#core/canvas/overlays/outline'
import { NodePathCaches } from '#core/canvas/paths/cache'
import { forgetPatternTarget, invalidatePatternTargets } from '#core/canvas/patterns/tiles'
import * as RenderText from '#core/canvas/text'
import { createTextCaches } from '#core/canvas/text/caches'
import { savedTextInk } from '#core/canvas/text/ink-bounds'
import { TextPreparationCache } from '#core/canvas/text/preparation/cache'
/* eslint-disable max-lines -- SkiaRenderer facade owns CanvasKit state and delegates domain drawing */
import {
  DEFAULT_SELECTION_THEME,
  COMPONENT_COLOR,
  SLOT_COLOR,
  CANVAS_BG_COLOR,
  IS_BROWSER
} from '#core/constants'
import type { EditorState } from '#core/editor/types'
import { screenToWorld } from '#core/geometry/viewport'
import { RenderProfiler } from '#core/profiler'
import type { FontResolutionSnapshot } from '#core/text/resolver'

import { releaseDocumentSurface, type DocumentSurface } from './document-surface'
import { createChromeFonts, createTextFontState } from './fonts'
import * as RendererFonts from './fonts'
import { destroyRenderer, releaseLiveImages } from './lifecycle'
import type { PageKey } from './page-key'
import {
  initializeRendererPaints,
  initializeRulerPaintColors,
  initializeSelectionPaintColors
} from './paints'
import * as RenderPipeline from './pipeline'
import type { SamplingSlots } from './sampling-slots'
import { createCompiledShaders } from './shaders'
import { createFeedbackMarks, createWholeScenePicture, type NodePictureEntry } from './state'
import * as RendererState from './state'
export type {
  MeasurementMode,
  PresenceCursor,
  RenderOverlays,
  RulerTheme,
  SelectionTheme
} from './types'
import type {
  Canvas,
  CanvasKit,
  Font,
  ImageFilter,
  MaskFilter,
  Paint,
  Path,
  Surface,
  TextureSource,
  TypefaceFontProvider
} from '@open-pencil/canvaskit'
import type { PathTrim } from '@open-pencil/scene-graph/motion'

import { drawingScreen } from '#core/canvas/dither/render'
import * as Effects from '#core/canvas/effects'
import * as Fills from '#core/canvas/fills/paint'
import { IssueMarkerStage } from '#core/canvas/issues/stage'
import type { PlacedIssueMarker } from '#core/canvas/issues/types'
import type { PlacedStatusLabel } from '#core/canvas/labels/status'
import { emptyTitleHits } from '#core/canvas/labels/title/hits'
import type { TitleIcons } from '#core/canvas/labels/title/types'
import { LayoutGridOverlay } from '#core/canvas/overlays/layout-grids'
import type { NodeEditPaints } from '#core/canvas/overlays/node-edit'
import * as Scene from '#core/canvas/scene'
import * as Sections from '#core/canvas/sections'
import { type EffectPass, renderEffects as renderShadowEffects } from '#core/canvas/shadows/render'
import * as Shapes from '#core/canvas/shapes'
import * as Strokes from '#core/canvas/strokes/draw'
import { TextMatchStage } from '#core/canvas/text-matches/stage'
import * as TextRender from '#core/canvas/text/draw/text'
import type { WarmEffect } from '#core/canvas/warm-up'
import {
  createSceneGeometry,
  type MotionView,
  type RotationPreview,
  type SceneGeometry
} from '#core/geometry'

import { type InvalidationReason, TiledSceneController } from './tiles'
import type { TransientCanvasPreview } from './transient-previews'
import type { RenderOverlays, RulerTheme, SelectionTheme } from './types'
import { RenderedBoundsCache } from './visual-bounds'

/**
 * A picture uploaded as a texture that knows its size: an `ImageBitmap`, or a canvas, which
 * WebGL uploads as it does an image though CanvasKit's types leave it out. A canvas is uploaded
 * as it is when this is called, so a WebGPU canvas is passed in the task that drew it.
 */
export type LiveImageSource =
  | Extract<TextureSource, { width: number; height: number }>
  | HTMLCanvasElement

const textureSource = (source: LiveImageSource) => source as TextureSource

export class SkiaRenderer {
  // CanvasKit, its surface, and the paints every draw shares.
  ck: CanvasKit
  surface: Surface
  destroyed = false
  readonly profiler: RenderProfiler
  declare fillPaint: Paint
  declare strokePaint: Paint
  declare selectionPaint: Paint
  declare snapPaint: Paint
  declare auxFill: Paint
  declare auxStroke: Paint
  declare opacityPaint: Paint
  declare effectLayerPaint: Paint
  /** Whether the shared fill and stroke paints carry a shader, so clearing one is a call only when needed. */
  fillPaintShaded = false
  strokePaintShaded = false
  declare rulerBgPaint: Paint
  declare rulerTickPaint: Paint
  declare rulerTextPaint: Paint
  declare rulerHlPaint: Paint
  declare rulerBadgePaint: Paint
  declare rulerLabelPaint: Paint
  declare penPathPaint: Paint
  declare penLiveStrokePaint: Paint
  /** The pencil stroke being drawn; its colour and width are set per frame. */
  declare pencilStrokePaint: Paint
  declare penHandlePaint: Paint
  declare penVertexFill: Paint
  declare penVertexStroke: Paint
  declare nodeEditPaints: NodeEditPaints
  readonly shaders = createCompiledShaders()
  imageFilterCache = createImageFilterCache()
  maskFilterCache = createMaskFilterCache()
  glassMaps = createGlassMapCache()
  /** Mesh gradients drawn and read, kept between frames. */
  readonly meshes = createMeshCache()
  /** Dashes the overlay pass draws with, kept between frames. */
  readonly dashEffects = createDashEffectCache()
  private readonly colors = new Map<string, Float32Array>()
  private readonly tmpColor = new Float32Array(4)
  private readonly tmpRect = new Float32Array(4)

  // The viewport and page being drawn.
  panX = 0
  panY = 0
  zoom = 1
  dpr = 1
  viewportWidth = 0
  viewportHeight = 0
  worldViewport = { x: 0, y: 0, w: 0, h: 0 }
  pageId: string | null = null
  /** The page as this frame draws it, which caches built from the page compare by identity. */
  pageKey: PageKey | null = null
  /** The slide on the stage, outside which nothing of the page is drawn; null shows the page. */
  stagedSlideId: string | null = null
  pageColor = CANVAS_BG_COLOR
  /** The board grid the page's dots follow, in canvas units, or null for a page without dots. */
  pageDotGrid: number | null = null
  /** What section titles are coloured from, as the document's profile says. */
  sectionTitles: 'fill' | 'outline' = 'fill'
  showRulers = true
  rulerTheme: RulerTheme | null = null
  /** Selection chrome, set from editor state each frame through {@link setSelectionTheme}. */
  selectionTheme: SelectionTheme = DEFAULT_SELECTION_THEME
  /** The color space of the surface this renderer presents on, which the screen shows. */
  presentationColorSpace: ColorProfile = 'srgb'
  /**
   * The color space of the document being drawn: the surfaces it is drawn on hold its colors in it,
   * and its blend modes work in it. Set with {@link useDocumentColorSpace}.
   */
  documentColorSpace: ColorProfile = 'srgb'
  /**
   * The profile of the document the saved pictures were recorded from: a picture holds that
   * document's colors as they read in it, so a document that takes another profile draws anew.
   */
  picturesColorSpace: ColorProfile = 'srgb'
  /** A surface in the document's color space the size of the screen's, while the two differ. */
  documentSurface: DocumentSurface | null = null
  navigationPhase: EditorState['navigation']['phase'] = 'idle'
  navigationGeneration = 0
  tracksSceneSettlement = true
  /**
   * Where an open Motion timeline draws its layers this frame, which edit chrome follows so a
   * selection box sits on the layer as drawn; unset outside Motion.
   */
  chromeMotion: MotionView | undefined = undefined
  /** Scene geometry shared by everything drawn in one frame; `pipeline` starts each frame afresh. */
  frameGeometry: {
    graph: SceneGraph
    preview: RotationPreview | null
    geometry: SceneGeometry
  } | null = null
  /** Layers drawn and skipped in the frame or recording in progress. */
  readonly drawCounts = { nodes: 0, culled: 0 }
  boundEffectLayersToViewport = false

  // Fonts: the document's provider and the faces the chrome draws with.
  fontProvider: TypefaceFontProvider | null = null
  fontsLoaded = false
  fontGeneration = 0
  onFontResolutionSettled:
    | ((snapshot: FontResolutionSnapshot, nodeIds: readonly string[]) => void)
    | undefined
  readonly chromeFonts = createChromeFonts()
  /** Which text waits for fonts, and what each layer's fonts answered for this generation. */
  readonly textFonts = createTextFontState()
  readonly textPreparationCache = new TextPreparationCache()
  readonly textCaches = createTextCaches()
  /** Label widths by font and text, so chrome measures a label once. */
  readonly glyphWidths = new WeakMap<Font, Map<string, number>>()
  readonly labelCache = new LabelCache()
  /** The page's layout grids, drawn over the scene only in the editor. */
  readonly layoutGrids = new LayoutGridOverlay()
  readonly labelParagraphCache = new LabelParagraphCache(undefined, undefined, {
    onMissingGlyphs: (missing) => RendererFonts.resolveLabelFontCoverage(this, missing)
  })

  // Images and the geometry, pictures, and tiles that hold the drawn scene.
  readonly images = createRendererImages()
  viewportImageRendering = false
  dithering = false
  nodePaths = new NodePathCaches()
  /** Each node's picture of itself with its effects, good for the font generation it was recorded at. */
  readonly nodePictures = new Map<string, SamplingSlots<NodePictureEntry>>()
  /** What each node and its subtree put on screen, which the layers it opens are bounded by. */
  readonly renderedBounds = new RenderedBoundsCache()
  /** The one picture of the whole page a single-canvas consumer draws from. */
  readonly wholeScene = createWholeScenePicture()
  readonly tiledScene = new TiledSceneController()
  tiledScenePending = false
  /** Tile work beyond the visible tiles remains; the frame loop keeps idle frames coming. */
  tiledSceneBackgroundPending = false
  /** The effects whose programs WebGL has built (`warmUpEffectPrograms`). */
  readonly warmEffects = new Set<WarmEffect>()
  recordingPictures = 0
  readonly backdropFreeLayers: boolean[] = []
  /**
   * The page and document version last found without effects left to warm up, so a page is
   * scanned again only once the document changes.
   */
  effectWarmUpScan: { pageId: string; sceneVersion: number } | null = null
  /** The page whose warm-up failed, which is not retried; another page may still warm up. */
  effectWarmUpFailedPage: string | null = null
  tiledSceneCovered = false
  readonly transientPreviews = new Map<string, TransientCanvasPreview>()

  // What the overlays show and leave behind for hit testing.
  /**
   * Selections draw handles to resize, rotate, and reshape; off while the canvas offers no edits
   * or the host lets layers only move or not change (`layerEdits`), as the input then takes none.
   */
  editHandles = true
  /**
   * What an empty sticky note shows while it is edited on this canvas, in the interface language;
   * null for a canvas that draws only the document, such as an export.
   */
  stickyPlaceholder: string | null = null
  /** How much of its path the layer being drawn strokes, while a timeline trims it. */
  strokeTrim: PathTrim | null = null
  /**
   * The text being edited on this canvas, drawn from the live layout its caret and selection
   * come from rather than from its saved glyphs, which another font build may have shaped.
   */
  editingTextId: string | null = null
  /** What an empty connector label shows while it is typed into; null draws nothing. */
  connectorLabelPlaceholder: string | null = null
  /** The marked layers staged in world space, placed anew each frame. */
  readonly issueMarkerStage = new IssueMarkerStage()
  readonly textMatchStage = new TextMatchStage()
  /** Issue markers placed in the last overlay pass; hit testing reads the same layout. */
  issueMarkers: PlacedIssueMarker[] = []
  /** Status labels drawn in the last label pass; clicks on them open the status menu. */
  statusLabels: PlacedStatusLabel[] = []
  /** Where the titles drawn in the last label pass put their buttons, rows and names. */
  titleHits = emptyTitleHits()
  /** What title buttons draw, from the host; without them the buttons are plain targets. */
  titleIcons: TitleIcons | null = null
  /** Screen rectangles of UI floating over this canvas, which overlays such as edge pins avoid. */
  overlayObstacles: readonly Rect[] = []
  /** Layers flashing for attention and those the AI is working on or just finished. */
  readonly feedback = createFeedbackMarks()

  color4f(r: number, g: number, b: number, a: number): Float32Array {
    const c = this.tmpColor
    c[0] = r
    c[1] = g
    c[2] = b
    c[3] = a
    return c
  }

  ltrb(l: number, t: number, r: number, b: number): Float32Array {
    const rc = this.tmpRect
    rc[0] = l
    rc[1] = t
    rc[2] = r
    rc[3] = b
    return rc
  }

  /** A colour the chrome draws with every frame, allocated once per theme; callers do not write to it. */
  private cachedColor(key: string, r: number, g: number, b: number, a: number): Float32Array {
    const cached = this.colors.get(key)
    if (cached) return cached
    const color = this.ck.Color4f(r, g, b, a)
    this.colors.set(key, color)
    return color
  }

  selColor(alpha = 1) {
    const { r, g, b } = this.selectionTheme.color
    return this.cachedColor(`sel:${alpha}`, r, g, b, alpha)
  }

  selForegroundColor() {
    const { r, g, b } = this.selectionTheme.foreground
    return this.cachedColor('selfg', r, g, b, 1)
  }

  /** Switches selection chrome to `theme`, repainting the paints that keep it between frames. */
  setSelectionTheme(theme: SelectionTheme = DEFAULT_SELECTION_THEME): void {
    if (isEqual(theme, this.selectionTheme)) return
    this.selectionTheme = { color: { ...theme.color }, foreground: { ...theme.foreground } }
    this.colors.clear()
    initializeSelectionPaintColors(this)
  }

  /** Recolours the ruler paints when the theme changes, rather than on every frame. */
  setRulerTheme(theme: RulerTheme | null): void {
    if (isEqual(theme, this.rulerTheme)) return
    this.rulerTheme = theme
    initializeRulerPaintColors(this)
  }

  /** The geometry of this frame, shared by every overlay that draws from the graph. */
  sceneGeometry(graph: SceneGraph, preview?: RotationPreview | null): SceneGeometry {
    const current = this.frameGeometry
    // A caller that knows no preview takes the frame's geometry as it stands, previewed or not:
    // a flash follows the layer where it is shown, and the frame keeps one geometry.
    if (current?.graph === graph && (preview === undefined || current.preview === preview)) {
      return current.geometry
    }
    const geometry = createSceneGeometry(graph, preview, this.chromeMotion)
    this.frameGeometry = { graph, preview: preview ?? null, geometry }
    return geometry
  }

  compColor(alpha = 1) {
    return this.cachedColor(
      `comp:${alpha}`,
      COMPONENT_COLOR.r,
      COMPONENT_COLOR.g,
      COMPONENT_COLOR.b,
      alpha
    )
  }

  slotColor(alpha = 1) {
    return this.cachedColor(`slot:${alpha}`, SLOT_COLOR.r, SLOT_COLOR.g, SLOT_COLOR.b, alpha)
  }

  /**
   * The outline colour for a node: pink for slots, purple for components, instances and every
   * layer inside them, as in Figma, blue otherwise.
   */
  outlineColor(node: SceneNode, graph: SceneGraph) {
    if (slotPropertyId(node)) return this.slotColor()
    return this.isInComponent(node, graph) ? this.compColor() : this.selColor()
  }

  /** Text drawn on {@link outlineColor}: white on slot and component colors, else the selection foreground. */
  outlineForegroundColor(node: SceneNode, graph: SceneGraph) {
    if (slotPropertyId(node) || this.isInComponent(node, graph)) return this.ck.WHITE
    return this.selForegroundColor()
  }

  /** A component, instance or set, or a layer inside one; content placed in a slot is not. */
  isInComponent(node: SceneNode, graph: SceneGraph): boolean {
    const owner = graph.closest(
      node.id,
      (layer) => this.isComponentType(layer.type) || slotPropertyId(layer) !== undefined
    )
    return owner !== undefined && !slotPropertyId(owner)
  }

  isComponentType(type: string): boolean {
    return type === 'COMPONENT' || type === 'COMPONENT_SET' || type === 'INSTANCE'
  }

  isRectangularType(type: string): boolean {
    return (
      type === 'FRAME' ||
      type === 'SLIDE' ||
      type === 'RECTANGLE' ||
      type === 'ROUNDED_RECTANGLE' ||
      type === 'COMPONENT' ||
      type === 'INSTANCE' ||
      type === 'SECTION' ||
      type === 'GROUP'
    )
  }

  constructor(ck: CanvasKit, surface: Surface, gl?: WebGL2RenderingContext | null) {
    this.ck = ck
    this.surface = surface
    this.profiler = new RenderProfiler(ck, gl ?? null)
    initializeRendererPaints(this)
  }

  getFontProvider(): TypefaceFontProvider | null {
    return RendererFonts.getFontProvider(this)
  }

  isDestroyed(): boolean {
    return this.destroyed
  }

  async loadFonts(onFallbackFontsLoaded?: () => void): Promise<void> {
    await RendererFonts.loadFonts(this, onFallbackFontsLoaded)
    if (this.fontsLoaded) this.resolveFontsLoaded()
  }

  private resolveFontsLoaded: () => void = noop
  private readonly fontsLoadedPromise = new Promise<void>((resolve) => {
    this.resolveFontsLoaded = resolve
  })

  /**
   * Settles once the canvas has the faces it draws and creates text with, or once it is destroyed
   * without them, so nothing waits on a canvas that is gone.
   */
  whenFontsLoaded(): Promise<void> {
    return this.fontsLoaded ? Promise.resolve() : this.fontsLoadedPromise
  }

  syncFontGeneration(): void {
    RendererFonts.syncFontGeneration(this)
  }

  trackFontDemand(node: SceneNode, key: string): void {
    RendererFonts.trackFontDemand(this, node, key)
  }

  isTextPictureCurrent(node: SceneNode): boolean {
    return RendererFonts.isTextPictureCurrent(this, node)
  }

  async prepareForExport(graph: SceneGraph, pageId: string, nodeIds: string[]): Promise<void> {
    return RendererFonts.prepareForExport(this, graph, pageId, nodeIds)
  }

  /**
   * Draws into `surface` from now on. A surface on the same GPU context, such as the canvas
   * resized, keeps the rendered tiles and live textures, which belong to the context; only
   * newly exposed tiles render. A new context starts them over.
   */
  replaceSurface(surface: Surface, { sameContext = false }: { sameContext?: boolean } = {}): void {
    if (sameContext) {
      for (const live of this.images.live.values()) {
        if (live.surface === this.surface) live.surface = surface
      }
    } else {
      this.tiledScene.destroy()
      // Live textures belong to the old surface's context, so they go before it does, as do glass
      // geometry maps and the node pictures that may have recorded them.
      releaseLiveImages(this)
      this.glassMaps.clear()
      releaseDocumentSurface(this)
      this.invalidateAllPictures()
    }
    this.surface.dispose()
    this.surface = surface
    this.invalidateScenePicture()
  }

  invalidateScenePicture(): void {
    RendererState.invalidateScenePicture(this)
  }

  noteImageFillUser(hash: string, nodeId: string): void {
    const users = this.images.fillUsers.get(hash)
    if (users) users.add(nodeId)
    else this.images.fillUsers.set(hash, new Set([nodeId]))
  }

  /** Sets the camera/content/DPR snapshot whose image work the frame will request. */
  beginImagePreviewDemands(navigationGeneration: number, sceneVersion: number): void {
    const signature = `${navigationGeneration}:${this.pageId}:${sceneVersion}:${this.dpr}:${this.zoom}:${this.panX}:${this.panY}:${this.viewportWidth}:${this.viewportHeight}`
    if (this.images.previewDemandSignature === signature) return
    this.images.previewDemandSignature = signature
    this.images.previewDowngradeSince.clear()
    this.images.usedPreviewKeys.clear()
  }

  /**
   * Turns the image fills recorded while drawing into demands for the current viewport. Using
   * persistent fill users rather than draw calls matters because a cached chunk picture can be
   * replayed without visiting `applyImageFill`; the picture still depends on the preview.
   */
  requestImagePreviews(graph: SceneGraph): void {
    const signature = this.images.previewDemandSignature
    if (signature === null || !this.viewportImageRendering) return
    const navigating = this.navigationPhase === 'pan' || this.navigationPhase === 'zoom'
    const merged = new Map<string, ImagePreviewDemand>()
    for (const [hash, nodeIds] of this.images.fillUsers) {
      for (const nodeId of nodeIds) {
        const node = graph.getNode(nodeId)
        if (!node) continue
        const demand = this.imagePreviewDemand(hash, node, graph)
        if (!demand || (navigating && demand.priority > 0)) continue
        const key = `${hash}:${demand.edge}`
        const existing = merged.get(key)
        if (existing) {
          existing.priority = Math.min(
            existing.priority,
            demand.priority
          ) as ImagePreviewDemand['priority']
          existing.area = Math.max(existing.area, demand.area)
        } else {
          merged.set(key, demand)
        }
      }
    }
    this.images.previews.requestDemands(graph, signature, [...merged.values()], navigating)
    if (this.images.previews.overPressure) this.images.previews.trimUnwanted()
    if (this.images.cache.weight >= this.images.cache.capacity * 0.9) {
      this.images.cache.deleteWhere(
        (_image, key) => key.includes(':preview:') && !this.images.usedPreviewKeys.has(key)
      )
    }
  }

  private imagePreviewDemand(
    hash: string,
    node: SceneNode,
    graph: SceneGraph
  ): ImagePreviewDemand | undefined {
    const viewport = this.worldViewport
    if (viewport.w <= 0 || viewport.h <= 0) return undefined
    const bounds = getAxisAlignedWorldBounds(node, graph)
    const marginX = Math.min(this.viewportWidth * 0.25, 256) / this.zoom
    const marginY = Math.min(this.viewportHeight * 0.25, 256) / this.zoom
    const visibleArea = overlapArea(bounds, viewport)
    const guardArea = overlapArea(bounds, {
      x: viewport.x - marginX,
      y: viewport.y - marginY,
      w: viewport.w + marginX * 2,
      h: viewport.h + marginY * 2
    })
    if (guardArea <= 0) return undefined

    const visible = visibleArea > 0
    const neededPixels = previewPixels(node, this.images.detailScale)
    const resident = this.images.previews.residentEdge(graph, hash)
    let edge: number = previewEdgeForPixels(neededPixels)
    let priority: ImagePreviewDemand['priority']
    if (resident === undefined) {
      // A guard image only gets its lowest level. A visible image gets a cheap base (at most
      // 256 px) first so something can be shown before its target level is ready.
      edge = visible ? Math.min(edge, 256) : 128
      priority = visible ? 0 : 2
    } else if (!visible) {
      return undefined
    } else if (edge > resident) {
      this.images.previewDowngradeSince.delete(hash)
      if (neededPixels <= resident * 1.25) return undefined
      priority = 1
    } else if (edge < resident && neededPixels <= resident * 0.5) {
      if (this.navigationPhase !== 'idle') return undefined
      const started = this.images.previewDowngradeSince.get(hash)
      if (started === undefined) {
        this.images.previewDowngradeSince.set(hash, monotonicNow())
        return undefined
      }
      if (monotonicNow() - started < 500) return undefined
      priority = 1
    } else {
      this.images.previewDowngradeSince.delete(hash)
      return undefined
    }
    return { hash, edge, priority, area: visible ? visibleArea : guardArea }
  }
  /** Runs the frame-budgeted CanvasKit side of preview loading, then refines changed tiles. */
  prepareImagePreviews(graph: SceneGraph): void {
    materializeImagePreview(this, graph)
    this.flushDecodedPreviews(graph)
  }

  clearPreviewMemory(): void {
    clearPreviewMemory(this.images)
  }

  /**
   * Redraws the nodes whose images gained a sharper preview since the last frame: their pictures
   * and tiles are invalidated together, so one frame picks up every preview decoded in between.
   */
  flushDecodedPreviews(graph: SceneGraph): void {
    if (this.images.decodedPreviewHashes.size === 0) return
    for (const hash of this.images.decodedPreviewHashes) {
      for (const nodeId of this.images.fillUsers.get(hash) ?? []) {
        this.redrawNode(nodeId, graph, 'refinement')
      }
    }
    this.tiledScene.startRecordingPassForPreviews(this.images.decodedPreviewKeys)
    this.images.decodedPreviewHashes.clear()
    this.images.decodedPreviewKeys.clear()
  }

  /** Redraws the text that just gained its fonts; tiles keep everything else. */
  invalidateNodesForFonts(graph: SceneGraph, nodeIds: readonly string[]): void {
    const pending = [...nodeIds]
    const seen = new Set<string>()
    while (pending.length > 0) {
      const id = pending.pop()
      if (id === undefined || seen.has(id)) continue
      seen.add(id)
      const node = graph.getNode(id)
      if (!node) continue
      if (node.type === 'TEXT') {
        this.redrawNode(id, graph)
        this.invalidateBooleanAncestors(graph, node)
      }
      for (const childId of node.childIds) pending.push(childId)
    }
  }

  /**
   * A boolean operation keeps its result between draws, and a text operand whose outline waited
   * for its font gave it none: the fonts arriving drop the results of the operations above.
   */
  private invalidateBooleanAncestors(graph: SceneGraph, node: SceneNode): void {
    const seen = new Set<string>()
    let parent = node.parentId ? graph.getNode(node.parentId) : undefined
    while (parent && !seen.has(parent.id)) {
      seen.add(parent.id)
      if (parent.type === 'BOOLEAN_OPERATION') {
        this.invalidateVectorPath(parent.id)
        this.redrawNode(parent.id, graph)
      }
      parent = parent.parentId ? graph.getNode(parent.parentId) : undefined
    }
  }

  invalidateAllPictures(): void {
    RendererState.invalidateAllPictures(this)
  }

  /**
   * Draws `source` where `nodeIds` paint the image `hash`, until it is set to null, and redraws
   * them and the layers that showed it before. Frames of the same size reuse one texture, except
   * while tiles wait for their programs: their draws still read it, and lose it to an update. When
   * no second texture can be made then, the last frame stays until a later one replaces it. Returns
   * whether a live image is shown, which a browser that cannot upload `source` leaves false.
   */
  setLiveImage(hash: string, source: LiveImageSource | null, nodeIds: Iterable<string>): boolean {
    const live = this.images.live.get(hash)
    const playing = new Set(nodeIds)
    const changed = new Set([...(live?.nodeIds ?? []), ...playing])
    // A texture made on a surface since replaced has no context left to update or free it in.
    const current = live?.surface === this.surface ? live.image : null
    const fits = source && current?.width() === source.width && current.height() === source.height
    if (fits && this.tiledScene.awaiting.size() === 0) {
      this.surface.updateTextureFromSource(current, textureSource(source))
      if (live) live.nodeIds = playing
    } else {
      const image = source && this.surface.makeImageFromTextureSource(textureSource(source))
      if (image || !fits) {
        current?.delete()
        this.images.live.delete(hash)
      } else if (live) live.nodeIds = playing
      if (image) this.images.live.set(hash, { image, surface: this.surface, nodeIds: playing })
    }
    this.redrawLiveNodes(changed)
    return this.images.live.has(hash)
  }

  /**
   * Leaves a live image to `nodeIds` alone, as when one of several layers sharing a shader stops,
   * and redraws the layers that join or leave it without waiting for the next frame.
   */
  setLiveImageUsers(hash: string, nodeIds: ReadonlySet<string>): void {
    const live = this.images.live.get(hash)
    if (!live) return
    const before = live.nodeIds
    live.nodeIds = nodeIds
    this.redrawLiveNodes([...before, ...nodeIds].filter((id) => before.has(id) !== nodeIds.has(id)))
  }

  /** Redraws layers whose live image changed, which the whole scene's picture recorded too. */
  private redrawLiveNodes(nodeIds: Iterable<string>): void {
    for (const id of nodeIds) this.redrawNode(id)
    this.invalidateScenePicture()
  }

  /**
   * Forgets the decoded image `hash` after its bytes were replaced, such as a shader's frame
   * rendered again, and redraws whatever showed it. Previews notice new bytes themselves.
   */
  forgetImage(hash: string): void {
    const keys = Array.from(this.images.cache.entries(), ([key]) => key)
    for (const key of keys) {
      if (key === hash || key.startsWith(`${hash}:`)) this.images.cache.delete(key)
    }
    this.invalidateAllPictures()
  }

  /** Forgets a layer that left the document: its drawing and the fonts it was waiting for. */
  forgetNode(nodeId: string): void {
    this.textFonts.pending.delete(nodeId)
    this.textFonts.pictureGenerations.delete(nodeId)
    this.invalidateNodePicture(nodeId)
    forgetPatternTarget(this, nodeId)
  }

  /** Drops `nodeId`'s cached drawing; `changedKeys`, when known, lets text keep its glyph coverage. */
  invalidateNodePicture(nodeId: string, changedKeys?: readonly (keyof SceneNode)[]): void {
    RendererState.invalidateNodePicture(this, nodeId, changedKeys)
  }

  redrawPatternTargetsAround(nodeId: string): void {
    invalidatePatternTargets(this, nodeId)
  }

  /** Draws `nodeId` afresh next frame: its picture and the tiles that hold it are dropped. */
  redrawNode(nodeId: string, graph?: SceneGraph, reason?: InvalidationReason): void {
    this.invalidateNodePicture(nodeId)
    this.tiledScene.invalidateNode(nodeId, graph, reason)
  }

  flashNode(nodeId: string): void {
    RendererState.flashNode(this, nodeId)
  }

  aiMarkActive(nodeIds: string[]): void {
    RendererState.aiMarkActive(this, nodeIds)
  }

  aiMarkDone(nodeIds: string[]): void {
    RendererState.aiMarkDone(this, nodeIds)
  }

  aiFlashDone(nodeIds: string[]): void {
    RendererState.aiFlashDone(this, nodeIds)
  }

  aiClearActive(nodeIds?: readonly string[]): void {
    RendererState.aiClearActive(this, nodeIds)
  }

  aiClearAll(): void {
    RendererState.aiClearAll(this)
  }

  get hasActiveFlashes(): boolean {
    return RendererState.hasActiveFlashes(this)
  }

  hitTestSectionTitle(
    graph: SceneGraph,
    canvasX: number,
    canvasY: number,
    preview?: RenderOverlays['rotationPreview'],
    filter: Pick<LabelHitTest.LabelHitOptions, 'locked'> = {}
  ): SceneNode | null {
    return LabelHitTest.hitTestSectionTitle(
      graph,
      canvasX,
      canvasY,
      this.zoom,
      this.pageId ?? graph.rootId,
      this.chromeFonts.sectionTitle,
      this.labelCache,
      { ...labelHitOptions(this, graph, preview), ...filter }
    )
  }

  hitTestComponentLabel(
    graph: SceneGraph,
    canvasX: number,
    canvasY: number,
    preview?: RenderOverlays['rotationPreview'],
    filter: Pick<LabelHitTest.LabelHitOptions, 'locked'> = {}
  ): SceneNode | null {
    return LabelHitTest.hitTestComponentLabel(
      graph,
      canvasX,
      canvasY,
      this.zoom,
      this.pageId ?? graph.rootId,
      this.chromeFonts.componentLabel,
      this.labelCache,
      { ...labelHitOptions(this, graph, preview), ...filter }
    )
  }

  hitTestFrameTitle(
    graph: SceneGraph,
    canvasX: number,
    canvasY: number,
    preview?: RenderOverlays['rotationPreview'],
    filter: Pick<LabelHitTest.LabelHitOptions, 'locked'> = {}
  ): SceneNode | null {
    return LabelHitTest.hitTestFrameTitle(
      graph,
      canvasX,
      canvasY,
      this.zoom,
      this.pageId ?? graph.rootId,
      this.chromeFonts.label,
      this.labelCache,
      { ...labelHitOptions(this, graph, preview), ...filter }
    )
  }

  renderSceneToCanvas(
    canvas: Canvas,
    graph: SceneGraph,
    pageId: string,
    overlays: RenderOverlays = {}
  ): void {
    RenderPipeline.renderSceneToCanvas(this, canvas, graph, pageId, overlays)
  }

  /** Runs `fn`, an export's bounds and drawing, with the text being edited taken as it is saved. */
  withoutTextEdit<T>(fn: () => T): T {
    return RenderPipeline.withoutTextEdit(this, fn)
  }

  renderFromEditorState(
    state: EditorState,
    graph: SceneGraph,
    textEditor: unknown,
    viewportWidth: number,
    viewportHeight: number,
    showRulers = true,
    layer: RenderPipeline.RenderLayer = 'full',
    interactive = false
  ): void {
    const dpr = IS_BROWSER ? window.devicePixelRatio || 1 : 1
    drawingScreen(this, () =>
      RenderPipeline.renderFromEditorState(
        this,
        state,
        graph,
        textEditor,
        viewportWidth,
        viewportHeight,
        showRulers,
        dpr,
        layer,
        interactive
      )
    )
  }

  render(
    graph: SceneGraph,
    selectedIds: Set<string>,
    overlays: RenderOverlays = {},
    sceneVersion = -1,
    layer: RenderPipeline.RenderLayer = 'full'
  ): void {
    RenderPipeline.render(this, graph, selectedIds, overlays, sceneVersion, layer)
  }

  invalidateVectorPath(nodeId: string): void {
    this.nodePaths.invalidate(nodeId)
  }

  measureTextNode(node: SceneNode, maxWidth?: number): { width: number; height: number } | null {
    return RenderText.measureTextNode(this, node, maxWidth)
  }

  /** Where `node`'s glyphs draw ink in its box, as `measureTextInkAsDrawn` finds it. */
  measureTextInk(node: SceneNode): VisualBounds | null | undefined {
    if (TextRender.drawsOnlySavedGlyphs(this, node)) {
      return savedTextInk(this, node)
    }
    const laidOut = RenderText.measureTextInkAsDrawn(this, node)
    if (laidOut === undefined || !TextRender.drawsSomeSavedGlyphs(this, node)) return laidOut
    return unionVisualBounds(laidOut, savedTextInk(this, node))
  }

  /** How far down `node`'s box its first baseline is drawn, as `measureTextBaseline` finds it. */
  measureTextBaseline(node: SceneNode): number | undefined {
    return RenderText.measureTextBaseline(this, node)
  }

  measureTextAsDrawn(node: SceneNode, maxWidth?: number): { width: number; height: number } | null {
    return RenderText.measureTextAsDrawn(this, node, maxWidth)
  }

  nodeFontReadiness(node: SceneNode): RenderText.NodeFontReadiness {
    if (node.type !== 'TEXT') return 'ready'
    const cached = this.textFonts.readiness.get(node.id)
    if (cached?.node === node && cached.generation === this.fontGeneration) {
      return cached.readiness
    }
    const readiness = RenderText.nodeFontReadiness(this, node)
    // A text waiting on a demand another text raised is told nothing when that demand settles,
    // so a pending reading is asked again each frame until the fonts arrive or give up.
    if (readiness !== 'pending') {
      this.textFonts.readiness.set(node.id, { node, generation: this.fontGeneration, readiness })
    }
    return readiness
  }

  isNodeFontLoaded(node: SceneNode): boolean {
    return RenderText.isNodeFontLoaded(this, node)
  }

  buildTextPicture(node: SceneNode): Uint8Array | null {
    return RenderText.buildTextPicture(this, node)
  }

  buildParagraph(
    node: SceneNode,
    color?: Float32Array,
    opts?: RenderText.ParagraphBuildOptions
  ): RenderText.TextLayout {
    return RenderText.buildParagraph(this, node, color, opts)
  }

  /**
   * A color stored in the document, such as an effect's, as Skia is given it: in extended sRGB,
   * which Skia converts into the document's space of the surfaces the document is drawn on.
   */
  renderColor(color: Color): Color {
    return toExtendedSRGB(color, this.documentColorSpace)
  }

  /**
   * Draws on surfaces in `space` from now on. Saved pictures and glass maps stay: pictures hold
   * extended sRGB colors, which suit a surface in any space, and glass maps are kept per space.
   */
  useDocumentColorSpace(space: ColorProfile): void {
    this.documentColorSpace = space
  }

  /** Drops the saved pictures when the document they were recorded from took another profile. */
  recordPicturesIn(space: ColorProfile): void {
    if (space === this.picturesColorSpace) return
    this.picturesColorSpace = space
    this.invalidateAllPictures()
  }

  screenToCanvas(sx: number, sy: number): Vector {
    return screenToWorld(this, { x: sx, y: sy })
  }

  /**
   * The scene walk's recursion and the geometry and effect caches, reached through the renderer:
   * the modules below need not import one another in a cycle, and a test can stand a double in.
   */
  renderNode(
    canvas: Canvas,
    graph: SceneGraph,
    nodeId: string,
    overlays: RenderOverlays,
    parentAbsX?: number,
    parentAbsY?: number,
    frame?: Mat3 | null
  ): void {
    Scene.renderNode(this, canvas, graph, nodeId, overlays, parentAbsX, parentAbsY, frame)
  }

  renderNodeSelf(
    canvas: Canvas,
    graph: SceneGraph,
    nodeId: string,
    overlays?: RenderOverlays
  ): void {
    Scene.renderNodeSelf(this, canvas, graph, nodeId, overlays)
  }

  renderSection(canvas: Canvas, node: SceneNode, graph: SceneGraph): void {
    Sections.renderSection(this, canvas, node, graph)
  }

  renderComponentSet(canvas: Canvas, node: SceneNode, graph: SceneGraph): void {
    Sections.renderComponentSet(this, canvas, node, graph)
  }

  renderShape(canvas: Canvas, node: SceneNode, graph: SceneGraph): void {
    Scene.renderShape(this, canvas, node, graph)
  }

  renderShapeUncached(canvas: Canvas, node: SceneNode, graph: SceneGraph): void {
    Scene.renderShapeUncached(this, canvas, node, graph)
  }

  paintShapeContent(canvas: Canvas, node: SceneNode, graph: SceneGraph): void {
    Scene.paintShapeContent(this, canvas, node, graph)
  }

  renderEffects(canvas: Canvas, node: SceneNode, graph: SceneGraph, pass: EffectPass): void {
    renderShadowEffects(this, canvas, node, graph, pass)
  }

  renderText(canvas: Canvas, node: SceneNode, fill?: Fill): void {
    TextRender.renderText(this, canvas, node, fill)
  }

  drawTextOwnPaints(canvas: Canvas, node: SceneNode, graph: SceneGraph): void {
    TextRender.drawTextOwnPaints(this, canvas, node, graph)
  }

  applyFill(fill: Fill, node: SceneNode, graph: SceneGraph): boolean {
    return Fills.applyFill(this, fill, node, graph)
  }

  drawNodeFill(canvas: Canvas, node: SceneNode, fill?: Fill): void {
    Fills.drawNodeFill(this, canvas, node, fill)
  }

  drawNodeStroke(canvas: Canvas, node: SceneNode): void {
    Strokes.drawNodeStroke(this, canvas, node)
  }

  drawStrokeWithAlign(
    canvas: Canvas,
    node: SceneNode,
    align: 'INSIDE' | 'CENTER' | 'OUTSIDE'
  ): void {
    Strokes.drawStrokeWithAlign(this, canvas, node, align)
  }

  clipNodeShape(canvas: Canvas, node: SceneNode): void {
    Shapes.clipNodeShape(this, canvas, node)
  }

  getVectorPaths(node: SceneNode): Path[] | null {
    return Shapes.getVectorPaths(this, node)
  }

  getFillGeometry(node: SceneNode): Path[] | null {
    return Shapes.getFillGeometry(this, node)
  }

  getStrokeGeometry(node: SceneNode): Path[] | null {
    return Shapes.getStrokeGeometry(this, node)
  }

  makeNodeShapePath(node: SceneNode): Path {
    return Shapes.makeNodeShapePath(this, node)
  }

  makePolygonPath(node: SceneNode): Path {
    return Shapes.makePolygonPath(this, node)
  }

  makeRRect(node: SceneNode): Float32Array {
    return Shapes.makeRRect(node)
  }

  makeRRectWithSpread(node: SceneNode, spread: number): Float32Array {
    return Shapes.makeRRectWithSpread(node, spread)
  }

  getCachedBlur(sigma: number): ImageFilter | null {
    return Effects.getCachedBlur(this, sigma)
  }

  getCachedLayerBlur(
    effect: Pick<Effect, 'radius' | 'progressive'>,
    width: number,
    height: number,
    bounds: VisualBounds | null,
    toFilter?: (point: Vector) => Vector
  ): ImageFilter | null {
    return Effects.getCachedLayerBlur(this, effect, width, height, bounds, toFilter)
  }

  getCachedDecalBlur(sigma: number): ImageFilter | null {
    return Effects.getCachedDecalBlur(this, sigma)
  }

  getCachedDropShadow(offset: Vector, sigma: number, color: Color): ImageFilter | null {
    return Effects.getCachedDropShadow(this, offset, sigma, color)
  }

  getCachedShadowColoring(color: Color): ImageFilter | null {
    return Effects.getCachedShadowColoring(this, color)
  }

  getCachedMaskBlur(sigma: number): MaskFilter | null {
    return Effects.getCachedMaskBlur(this, sigma)
  }

  applyClippedBlur(
    canvas: Canvas,
    node: SceneNode,
    effect: Pick<Effect, 'radius' | 'progressive'>,
    shape?: Path | null,
    mask?: () => void
  ): void {
    Effects.applyClippedBlur(this, canvas, node, effect, shape, mask)
  }

  destroy(): void {
    destroyRenderer(this)
    this.resolveFontsLoaded()
  }
}

interface ViewportArea {
  x: number
  y: number
  w: number
  h: number
}

function overlapArea(a: Rect, b: ViewportArea): number {
  const width = Math.min(a.x + a.width, b.x + b.w) - Math.max(a.x, b.x)
  const height = Math.min(a.y + a.height, b.y + b.h) - Math.max(a.y, b.y)
  return width > 0 && height > 0 ? width * height : 0
}

const monotonicNow = typeof performance === 'undefined' ? Date.now : () => performance.now()
