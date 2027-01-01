import type { CanvasKit } from '@open-pencil/canvaskit'
import type {
  ColorProfile,
  DocumentKind,
  SceneGraph,
  SceneGraphEvents,
  SceneNode,
  VectorNetwork,
  VectorSegment,
  VectorVertex
} from '@open-pencil/scene-graph'
import type { CanvasGuide } from '@open-pencil/scene-graph/guides'
import type { Color, Rect, Vector } from '@open-pencil/scene-graph/primitives'
import type { ShapeWithTextType } from '@open-pencil/scene-graph/shape-with-text'
import type { LayerFrame } from '@open-pencil/scene-graph/slides'
import type { SnapGuide } from '@open-pencil/scene-graph/snap'
import type { HistoryChange } from '@open-pencil/scene-graph/undo'

import type { GuideOverlayState } from '#core/canvas/guides/types'
import type { DesignIssueOverlay } from '#core/canvas/issues/types'
import type { TitleButtonRef, TitleLayout } from '#core/canvas/labels/title/types'
import type { RenderLayer } from '#core/canvas/renderer/pipeline'
import type { RulerTheme, SkiaRenderer } from '#core/canvas/renderer/skia'
import type { MeasurementMode, PresenceCursor, SelectionTheme } from '#core/canvas/renderer/types'
import type { TextMatchOverlay } from '#core/canvas/text-matches/types'
import type { InterfaceTheme } from '#core/constants'
import type { ConnectorTarget } from '#core/editor/connectors/attach'
import type { createUndoReplay, EditorUndoManager, EditorUndoStep } from '#core/editor/history/step'
import type { DecidedMove } from '#core/editor/move-policy'
import type { SnappingPreferences } from '#core/editor/preferences'
import type { ShaderRasterizer } from '#core/editor/shaders/types'
import type { PenPressEvent, PenReleaseEvent } from '#core/editor/shapes/pen/gesture'
import type { NodeEditState } from '#core/editor/vector/types'
import type { ViewportInsets } from '#core/editor/viewport/actions'
import type { CanvasView, EditorRestrictions, LiveRun } from '#core/editor/views/types'
import type { HeldMotion, QuickAddHover, RotationPreview, ShapeHandleKind } from '#core/geometry'
import type { IconProvider } from '#core/icons/provider'
import type { MutationWithLayout } from '#core/layout/mutations'
import type { TextEditor } from '#core/text/editor'
import type { FontResolutionEvent, FontResolutionSnapshot } from '#core/text/resolver'

export type Tool =
  | 'SELECT'
  | 'FRAME'
  | 'SECTION'
  | 'RECTANGLE'
  | 'ELLIPSE'
  | 'LINE'
  | 'POLYGON'
  | 'STAR'
  | 'TEXT'
  | 'STICKY'
  | 'SPEC'
  | 'SHAPE_WITH_TEXT'
  | 'CONNECTOR'
  | 'PEN'
  | 'PENCIL'
  | 'HAND'
  | 'COMMENT'
  | 'EYEDROPPER'
  | 'SCALE'
  | 'ZOOM'

/** The gradient whose handles the canvas shows while its paint picker is open. */
export interface GradientEdit {
  nodeId: string
  paint: 'fills' | 'strokes'
  index: number
  /** The selected stop, shared by the canvas handles and the picker. */
  stop: number
}

/**
 * The mesh gradient whose points the canvas shows while its paint picker is open. Like a
 * selected stop, the selected point is shared by the canvas and the picker.
 */
export interface MeshEdit {
  nodeId: string
  paint: 'fills' | 'strokes'
  index: number
  /** The selected point, whose handles the canvas shows and whose colour the picker edits. */
  point: number | null
  /** Whether dragging a handle turns the handle across the point with it. */
  mirror: boolean
}

/** The image paint being cropped, whose whole picture the canvas shows behind its layer. */
export interface ImageCropEdit {
  nodeId: string
  paint: 'fills' | 'strokes'
  index: number
  /** The image the crop started on; another image in the paint's place ends the crop. */
  imageHash: string
  /** The ratio last given to the layer, which its handles keep while the layer has it. */
  aspectRatio: number | 'original' | 'free'
}

/** The progressive blur whose start and end handles the canvas shows while its settings are open. */
export interface BlurRampEdit {
  nodeId: string
  /** The blur's place in the layer's effects. */
  index: number
}

/**
 * The shader component whose props the canvas shows handles for while its settings are open: a
 * paint's shader, by its list and place, or a Shader effect's, and the component of its preset.
 */
export interface ShaderEdit {
  nodeId: string
  list: 'fills' | 'strokes' | 'effects'
  index: number
  component: number
}

/** The selected shape's radius, point count, and ratio handles, shown while the pointer is over it. */
export interface ShapeHandleHover {
  nodeId: string
  /** Whether a drag changes only the corner it holds; each handle then shows a dot. */
  single: boolean
  /** The handle under the pointer or being dragged, whose value the label shows. */
  handle: ShapeHandleKind | null
  /** The handle's name in the label, in the interface language. */
  label: string
  /** The pointer in screen coordinates, which the label follows. */
  pointer: Vector
}

/** A slide's build playing on the canvas: the slide, and where its animating layers are now. */
export interface BuildPreview {
  slideId: string
  layers: ReadonlyMap<string, LayerFrame>
  /** The layer whose animation is under way, as the Animate tab marks its step. */
  animatingId: string | null
}

/** Where the Motion timeline's playhead stands: the frame whose timeline it is, in seconds. */
export interface MotionPlayhead {
  frameId: string
  time: number
  /** Whether the timeline plays from `time` on, as its Play button runs it. */
  playing: boolean
  /** Layers being resized or turned, drawn by their motion when the edit began. */
  held?: Readonly<Record<string, HeldMotion>>
}

/** Where a presentation is, for what shows around it: the presenter's view, the slide count. */
export interface PresentationStatus {
  /** Names this presentation, as a presenter's window looks for it. */
  id: string
  /** The slides presented, in order, skipped ones left out. */
  slideIds: readonly string[]
  /** The slide on show, by its place among them. */
  index: number
  /** How many steps of its build have played, of how many. */
  played: number
  steps: number
  /** Whether a transition or a step is moving, as live islands wait for it to end. */
  moving: boolean
  /** When it started, in milliseconds since the epoch, for the presenter's timer. */
  startedAt: number
}

/** A prototype played on its own: the screen it starts on, and its run. */
export interface FullScreenPreview {
  startId: string
  run: LiveRun
}

export interface EditorSharedState {
  activeTool: Tool
  /** The kind the shape-with-text tool places: the one picked last, as in FigJam. */
  shapeWithTextKind: ShapeWithTextType
  /**
   * What the host takes away from every canvas, such as editing for a viewer or an earlier version;
   * read through `resolveEditorProfile`, set with `setReadOnly`.
   */
  /** What the open document is for, as its graph records it; set with `setDocumentKind`. */
  documentKind: DocumentKind
  hostRestrictions: EditorRestrictions
  snappingPreferences: SnappingPreferences
  /** Draw the pixel grid once zoomed in far enough, as Figma's View › Pixel grid; shown unless false. */
  showPixelGrid?: boolean
  /** Show ruler guides and each frame's locally visible layout guides in the editor. */
  showGuides?: boolean
  /** Draw the selection's width × height under it, as Figma does; shown unless false. */
  showSizeLabels?: boolean
  /**
   * What the titles above frames and components show: their marks, such as a size beside the name,
   * and the buttons at their right end, such as Play on the frames that can play.
   */
  titleLayout?: TitleLayout
  /** The gradient being edited, whose handles the canvas draws and drags. */
  gradientEdit?: GradientEdit | null
  /** The progressive blur being edited, whose start and end the canvas draws and drags. */
  blurRampEdit?: BlurRampEdit | null
  shaderEdit?: ShaderEdit | null
  /** The mesh gradient being edited, whose points and handles the canvas draws and drags. */
  meshEdit?: MeshEdit | null
  /** The Crop image being edited, whose source viewport and handles the canvas draws and drags. */
  imageCropEdit?: ImageCropEdit | null
  presenceCursors: PresenceCursor[]
  documentName: string
  /** Design check markers and highlight, shared by every canvas pane. */
  designIssues: DesignIssueOverlay | null
  /** Where Find found its query, marked in every canvas pane; null while nothing is searched. */
  textMatches: TextMatchOverlay | null
  /** The layer of the code element around the cursor in a code editor, shown in every pane. */
  codeFocusNodeId: string | null
  /** The deck being presented, or null when none is. */
  presentation: PresentationStatus | null
  /** The prototype playing on its own, full screen, or null when none does. */
  fullScreenPreview: FullScreenPreview | null
  /**
   * A slide's build playing on the canvas, as the Animate tab's Play shows it: where each of its
   * animating layers is drawn at this moment. Null when none plays.
   */
  buildPreview: BuildPreview | null
  /** The Motion timeline's playhead, whose moment the canvas draws; null outside Motion. */
  motionPlayhead: MotionPlayhead | null
  rulerTheme?: RulerTheme
  /** Selection chrome on the canvas, following the interface accent; the default blue when unset. */
  selectionTheme?: SelectionTheme
  /** The interface theme new sections take their fill from; light when unset. */
  theme?: InterfaceTheme
  /** Bumped by every document change; views, saving, and recovery follow it. */
  sceneVersion: number
  /**
   * Bumped by document changes the canvas draws. Changes it does not draw, such as a variable's
   * name or CSS name, bump only `sceneVersion`, so the canvas keeps its recorded pictures.
   */
  canvasVersion: number
}

/**
 * The path a pen continues, in page coordinates, and where the pen's chain sits in it. The pen
 * walks one chain out of the network; committing writes the chain back and keeps the rest.
 */
export interface ResumedPath {
  network: VectorNetwork
  /** Each chain vertex's index in `network`. */
  vertices: number[]
  /** Each chain segment's index in `network`, and whether the chain runs it from end to start. */
  segments: Array<{ index: number; reversed: boolean }>
}

export interface PencilState {
  points: Vector[]
  /** The point Shift was pressed at; the stroke runs straight from it while Shift is held. */
  straightFrom: number | null
  /** How the stroke shows while it is drawn. */
  preview: { color: Color; weight: number }
}

export interface EditorViewState {
  currentPageId: string
  selectedIds: Set<string>
  /**
   * Whether the selection holds a layer a generated frame drew and lets be read, such as one a
   * code component rendered: layers do not change while it does (`resolveEditorProfile`).
   */
  inspecting: boolean
  marquee: Rect | null
  snapGuides: SnapGuide[]
  /**
   * Points the host adds to what the pen and vector edit mode snap to, on the current page
   * (`setSnapTargets`), such as where a traced shape starts and ends.
   */
  snapTargets: { points: Vector[] }
  guides: GuideOverlayState
  rotationPreview: RotationPreview | null
  dropTargetId: string | null
  layoutInsertIndicator: {
    parentId: string
    index: number
    x: number
    y: number
    length: number
    direction: 'HORIZONTAL' | 'VERTICAL'
  } | null
  hoveredNodeId: string | null
  /**
   * The point of the selection's box the Scale tool keeps in place, as fractions of its width and
   * height: the center when the tool is picked, then where a drag or the panel's anchor puts it.
   */
  scaleAnchor: Vector
  /** A pointer move, resize, or rotation is in progress. */
  transforming: boolean
  measurementMode: MeasurementMode
  editingTextId: string | null
  /** The layer whose name a field over the canvas renames; the canvas leaves its title to the field. */
  renamingLabelId: string | null
  /**
   * The `/` menu of the spec block being typed into: its text, where the `/` that opened it is,
   * and the option highlighted.
   */
  specInsertMenu: { textId: string; slash: number; highlighted: number } | null
  penState: {
    vertices: VectorVertex[]
    segments: VectorSegment[]
    dragTangent: Vector | null
    oppositeDragTangent: Vector | null
    pendingClose?: boolean
    /**
     * The last point's outgoing handle while the pen closes the path: the closing segment starts
     * with it, and `dragTangent` holds the drag at the first point.
     */
    closeTangent?: Vector | null
    closingToFirst: boolean
    /** The frame or page a new path goes into: the one under its first point. */
    parentId?: string
    resumingNodeId?: string
    resumedPath?: ResumedPath
    resumedFills?: SceneNode['fills']
    resumedStrokes?: SceneNode['strokes']
  } | null
  penCursorX: number | null
  penCursorY: number | null
  /** The freehand stroke being drawn with the pencil, in canvas coordinates. */
  pencilState: PencilState | null
  autoLayoutHover: {
    nodeId: string
    kind: 'frame' | 'children' | 'spacing' | 'spacing-value' | 'padding' | 'padding-value'
    index?: number
    side?: 'top' | 'right' | 'bottom' | 'left'
  } | null
  shapeHandleHover: ShapeHandleHover | null
  /** The quick-add handle of the selected shape the pointer is near. */
  quickAddHover: QuickAddHover | null
  /** The layer a connector end being drawn or dragged would attach to, and by which magnet. */
  connectorTarget: ConnectorTarget | null
  panX: number
  pageColor: Color
  panY: number
  zoom: number
  navigation: NavigationState
  renderVersion: number
  /** Bumped when the caret or selection of the text being edited moves, which changes nothing else. */
  textSelectionVersion: number
  enteredContainerId: string | null
  /** The vector path being edited point by point, or null outside vector edit mode. */
  nodeEditState: NodeEditState | null
  cursorCanvasX?: number | null
  cursorCanvasY?: number | null
  /** The slide on the stage in a deck's Slide view, or null while the whole deck shows. */
  focusedSlideId: string | null
  /** What this canvas shows: the design being edited, or running as a preview. */
  canvasView: CanvasView
  /**
   * The frames playing in place while the rest of the canvas is edited, each on its own run, by
   * ID. Read through `liveFrames`, which leaves out the ones that cannot play now.
   */
  playingFrames: ReadonlyMap<string, LiveRun>
  /** The title button under the pointer, which the canvas draws on a tint. */
  hoveredTitleButton: TitleButtonRef | null
  /** The layer whose title row the pointer is on, whose buttons shown on hover stay shown. */
  hoveredTitleRow: string | null
}

export type NavigationPhase = 'idle' | 'pan' | 'zoom' | 'momentum' | 'settling'

export interface NavigationState {
  phase: NavigationPhase
  generation: number
  lastInputAt: number
}

export interface EditorState extends EditorSharedState, EditorViewState {}

export interface ClipboardImageResolution {
  total: number
  missing: number
  fetchAttempted: boolean
}

export type FigmaClipboardImageResolver = (
  fileKey: string,
  hashes: string[]
) => Promise<ReadonlyMap<string, Uint8Array>>

/**
 * What a frame draws: `sceneVersion` counts the document's content, `renderVersion` everything
 * on screen, the viewport included.
 */
export interface RenderVersions {
  renderVersion: number
  sceneVersion: number
}

/** A repaint of the scene alone, as each frame of Motion preview needs, or of everything. */
export interface RepaintRequest extends RenderVersions {
  layer: Exclude<RenderLayer, 'overlays'>
}

export interface EditorEvents extends SceneGraphEvents {
  'render:requested': (versions: RenderVersions) => void
  'repaint:requested': (request: RepaintRequest) => void
  /** An animation over the canvas, such as a flash, moved on: only overlays are drawn again. */
  'overlays:animated': () => void
  /**
   * A canvas drawing the editor's own state showed a frame of these versions with the whole
   * visible scene on screen, nothing left to fill in. Overlay-only canvases and split panes
   * showing another view do not report.
   */
  'render:presented': (versions: RenderVersions) => void
  /**
   * Such a canvas drew more of a frame of these versions without finishing it: tiles of the
   * visible scene are still to come. A wait for the frame tells a slow draw from a stuck one by it.
   */
  'render:progressed': (versions: RenderVersions) => void
  /** A canvas drew the scene into a frame, whether or not tiles of it are still to come. */
  'canvas:drawn': () => void
  'graph:replaced': (graph: SceneGraph) => void
  /** Typing into a text ended: the edit was committed, whatever it recorded. */
  'text:edit-ended': (nodeId: string) => void
  'document:color-space-changed': (colorSpace: ColorProfile) => void
  'document:libraries-changed': () => void
  /**
   * Go to main component chose a library's component, which only the library's own file edits;
   * the host opens that file there. The document holds a read-only copy on a hidden page.
   */
  'component:library-main-requested': (componentId: string) => void
  'document:read-only-changed': (readOnly: boolean) => void
  /** The host's restrictions changed (`setHostRestrictions`); read them from the profile. */
  'document:restrictions-changed': () => void
  'document:kind-changed': (kind: DocumentKind) => void
  /**
   * Committed history changed: a new step was recorded, with the step; a change joined it
   * (`'join'`); a run of edits came back to where it started and its step went (`'drop'`, with
   * that step); or undo, redo, or clearing ran. A host that responds to the person's edits
   * responds to `'record'`, joining its response to the step (`recordEdit`'s `joinStep`); undo and
   * redo bring back a document that was already responded to.
   */
  'history:changed': (change: HistoryChange, step?: EditorUndoStep) => void
  /**
   * An edit or batch ended without a step, rolled back or changing nothing, so what it changed
   * meanwhile is undone. The history is unchanged.
   */
  'edit:discarded': () => void
  /**
   * An edit ended without a step but kept what it changed, as one whose layers were renamed while
   * it waited does, so the document holds changes outside the history.
   */
  'edit:unrecorded': () => void
  /** A press of the pen, before it acts; `cancelGesture` refuses it. */
  'pen:pressed': (event: PenPressEvent) => void
  /** The release ending a press of the pen, before it commits; `cancelGesture` takes it back. */
  'pen:released': (event: PenReleaseEvent) => void
  /** The gesture in progress was taken back (`cancelGesture`); the canvas drops what it holds. */
  'gesture:cancelled': () => void
  'selection:changed': (selectedIds: string[], previousIds: string[]) => void
  'rotation:preview-changed': (preview: RotationPreview | null) => void
  'tool:changed': (tool: Tool, previousTool: Tool) => void
  'page:changed': (pageId: string, previousPageId: string) => void
  /** A page switch finished, its layers loaded, including one to the page already current. */
  'page:shown': (pageId: string) => void
  /**
   * A page's layers start loading from the file it was opened from, which may take several
   * batches; `page:loaded` follows once the load ends, loaded or not.
   */
  'page:loading': (pageId: string) => void
  'page:loaded': (pageId: string) => void
  'guides:changed': (ownerId: string, guides: readonly CanvasGuide[]) => void
  'clipboard:images-missing': (resolution: ClipboardImageResolution) => void
  'font:resolution-changed': (event: FontResolutionEvent, snapshot: FontResolutionSnapshot) => void
  /** A font face finished loading, however it was asked for. */
  'font:loaded': (family: string, style: string) => void
  'viewport:changed': (
    viewport: { panX: number; panY: number; zoom: number },
    previous: { panX: number; panY: number; zoom: number }
  ) => void
  'navigation:changed': (navigation: NavigationState, previous: NavigationState) => void
}

export type EditorEventName = keyof EditorEvents

export interface EditorOptions {
  graph?: SceneGraph
  state?: EditorState
  loadFont?: (
    family: string,
    style: string,
    characters?: string,
    signal?: AbortSignal
  ) => Promise<ArrayBuffer | null>
  resolveFigmaClipboardImages?: FigmaClipboardImageResolver
  /**
   * The canvas's size in screen pixels. Without it the editor uses the size the canvas last gave
   * `setViewportSize`, and the window's before that.
   */
  getViewportSize?: () => { width: number; height: number }
  /** The name of whoever is editing, which a sticky note they place is signed with. */
  getUserName?: () => string
  /** Where icons are searched and fetched; defaults to Iconify. */
  icons?: IconProvider
  /** What draws shader frames, which needs a GPU; without one, saved frames stay. */
  shaderRasterizer?: ShaderRasterizer | null
  skipInitialGraphSetup?: boolean
}

export interface EditorContext {
  get graph(): SceneGraph
  set graph(g: SceneGraph)
  undo: EditorUndoManager
  state: EditorState
  loadFont: (
    family: string,
    style: string,
    characters?: string,
    signal?: AbortSignal
  ) => Promise<ArrayBuffer | null>
  resolveFigmaClipboardImages: FigmaClipboardImageResolver | null
  getViewportSize: () => { width: number; height: number }
  /** Screen pixels of floating UI over each canvas edge, which fitted layers keep clear of. */
  getViewportChrome: () => ViewportInsets
  getUserName: () => string
  icons: IconProvider
  getCk: () => CanvasKit | null
  getRenderer: () => SkiaRenderer | null
  /** Every canvas drawing the document, such as each pane's scene and overlays. */
  getRenderers: () => Iterable<SkiaRenderer>
  getTextEditor: () => TextEditor | null
  requestRender: () => void
  /** A change to a layer with its position as the host's move policy decides it (`setMovePolicy`). */
  constrainMove: <T extends Partial<SceneNode>>(
    node: SceneNode,
    changes: T,
    preview?: boolean
  ) => DecidedMove<T>
  /** A document change the canvas does not draw: views and saving follow, nothing is redrawn. */
  requestRefresh: () => void
  /**
   * Draws the canvas again for what the document does not count as a change: everything, or one
   * layer of it, such as the overlays for an overlay animation's next frame.
   */
  requestRepaint: (layer?: RenderLayer) => void
  beginInteractiveEdit: () => () => void
  onEditorEvent: <K extends EditorEventName>(event: K, handler: EditorEvents[K]) => () => void
  emitEditorEvent: <K extends EditorEventName>(
    event: K,
    ...args: Parameters<EditorEvents[K]>
  ) => void
  setSelectedIds: (ids: Set<string>) => void
  setActiveTool: (tool: Tool) => void
  setNavigationPhase: (phase: NavigationPhase, inputAt?: number) => void
  runLayoutForNode: (id: string) => void
  runLayoutForParents: (parentIds: Iterable<string>) => void
  runMutationWithLayout: <T>(
    operation: () => T | Promise<T>,
    fallbackId?: string
  ) => Promise<MutationWithLayout<T>>
  subscribeToGraph: () => void
  /**
   * Registers how the module owning one kind of undo change replays it (`history/step.ts`);
   * each kind has one owner. Returns the function that unregisters it.
   */
  handleUndoChange: ReturnType<typeof createUndoReplay>['handle']
}
