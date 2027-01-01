/* eslint-disable max-lines -- scene node contracts are kept together as the public graph type surface */

import type { ExportFormatId } from './export-format'
import type { CanvasGuide } from './guides'
import type { InstanceOverrideState } from './instances/overrides'
import type {
  FlowStart,
  OverlaySettings,
  ScrollBehavior,
  ScrollDirection
} from './interactions/screens'
import type { Interaction } from './interactions/types'
import type { MotionPreset } from './motion/presets'
import type { KeyframeTrack, MotionTimeline } from './motion/types'
import type { Color, Matrix, Rect, Vector } from './primitives'
import type { ShapeWithTextType } from './shape-with-text/kinds'
import type { LayerAnimation, SlideSettings } from './slides/types'

export interface SceneGraphEvents {
  'node:created': (node: SceneNode) => void
  'node:updated': (id: string, changes: Partial<SceneNode>) => void
  'node:previewUpdated': (id: string, changes: Partial<SceneNode>) => void
  'node:deleted': (id: string, parentId: string | null) => void
  'node:reparented': (nodeId: string, oldParentId: string | null, newParentId: string) => void
  'node:reordered': (
    nodeId: string,
    parentId: string,
    index: number,
    previousParentId: string | null
  ) => void
}

export type SceneGraphEventHandlers = Partial<{
  created: (node: SceneNode) => void
  updated: (id: string, changes: Partial<SceneNode>) => void
  previewUpdated: (id: string, changes: Partial<SceneNode>) => void
  deleted: (id: string, parentId: string | null) => void
  reparented: (nodeId: string, oldParentId: string | null, newParentId: string) => void
  reordered: (
    nodeId: string,
    parentId: string,
    index: number,
    previousParentId: string | null
  ) => void
}>

/** The document's records besides its nodes, which edits report changing as they do nodes. */
export type DocumentRecordKind = 'variable' | 'collection'

/** Hears about nodes as an edit adds and changes them, synchronously and before each change. */
export interface NodeChangeObserver {
  /** A node is about to change and is still as it was. */
  before: (node: SceneNode) => void
  /** A node was just added. */
  created: (node: SceneNode) => void
  /** A node is about to take a preview's changes, which no history keeps. */
  previewed?: (node: SceneNode) => void
  /**
   * A variable or collection is about to change, be added, or be removed, and is still as it
   * was: absent, for one about to be added.
   */
  beforeRecord?: (kind: DocumentRecordKind, id: string) => void
  /**
   * Nodes just took new ids (`SceneGraph.renameNodes`), new by old. A history that puts the old
   * ids back hands the reverse to `renameKeptOverrides`, so what switches kept follows them.
   */
  renamed?: (renames: ReadonlyMap<string, string>) => void
  /**
   * The edit being observed waits on something outside it (`SceneGraph.waitOutsideEdit`): until
   * `resume`, nodes change for someone else's edit, not this one.
   */
  pause?: () => void
  resume?: () => void
}

/**
 * A color profile: the one a document's colors are stored in, or the one they are shown or
 * exported in. Figma files are sRGB or Display P3.
 */
export type ColorProfile = 'srgb' | 'display-p3'

/** What a document is for, as Figma keeps design files, FigJam boards and Slides decks apart. */
export const DOCUMENT_KINDS = ['design', 'board', 'slides'] as const
export type DocumentKind = (typeof DOCUMENT_KINDS)[number]

export interface FigmaSourcePayload {
  rawSize: Vector | null
  rawTransform: Matrix | null
  rawNodeFields: Record<string, unknown>
  layout: FigmaLayoutMetadata | null
  symbolOverrides: unknown[]
  componentPropAssignments: unknown[]
  /**
   * An instance's saved assignments of slot content that no layer shows, as when its variant
   * has no frame for the slot. Figma keeps them, and the content, for a variant that does.
   */
  hiddenSlotAssignments: unknown[]
  derivedSymbolData: unknown[]
  derivedSymbolDataLayoutVersion: number | null
  uniformScaleFactor: number | null
}

export interface SourceMetadata {
  format: 'fig' | null
  id: string | null
  orderKey: string | null
  editedFields: string[]
  fig: FigmaSourcePayload
}

export type HandleMirroring = 'NONE' | 'ANGLE' | 'ANGLE_AND_LENGTH'
export type WindingRule = 'NONZERO' | 'EVENODD'

export interface VectorVertex {
  x: number
  y: number
  strokeCap?: string
  strokeJoin?: string
  cornerRadius?: number
  handleMirroring?: HandleMirroring
}

export interface VectorSegment {
  start: number
  end: number
  tangentStart: Vector
  tangentEnd: Vector
}

export interface VectorRegion {
  windingRule: WindingRule
  loops: number[][]
  /** The region's own paints. Without them it draws the layer's fills, as in Figma. */
  fills?: Fill[]
  /** The shared fill style the region's paints come from. */
  fillStyleId?: string
}

export interface VectorNetwork {
  vertices: VectorVertex[]
  segments: VectorSegment[]
  regions: VectorRegion[]
}

export interface GeometryPath {
  windingRule: WindingRule
  commandsBlob: Uint8Array
}

export type NodeType =
  | 'CANVAS'
  | 'FRAME'
  | 'RECTANGLE'
  | 'ROUNDED_RECTANGLE'
  | 'ELLIPSE'
  | 'TEXT'
  | 'LINE'
  | 'STAR'
  | 'POLYGON'
  | 'VECTOR'
  | 'BOOLEAN_OPERATION'
  | 'GROUP'
  | 'SECTION'
  | 'COMPONENT'
  | 'COMPONENT_SET'
  | 'INSTANCE'
  | 'CONNECTOR'
  | 'SHAPE_WITH_TEXT'
  | 'STICKY'
  | 'SLIDE'
  | 'SLIDE_ROW'
  | 'SLIDE_GRID'
  /**
   * A Markdown document on the canvas, drawn as generated sublayers, one per block, each keeping
   * the Markdown it was written as in its `specBlock` plugin data (`generated/spec.ts`).
   */
  | 'SPEC'
  /**
   * A code component on the canvas: a Vue or React component rendered with this layer's props,
   * drawn as generated sublayers built from what it rendered. The component and props are its
   * `codeComponent` plugin data (`generated/component-render.ts`).
   */
  | 'COMPONENT_RENDER'
  /**
   * A Figma shader's definition on the internal page, which a shader paint names: its library key,
   * version and property definitions. OpenPencil keeps it for Figma and never draws it.
   */
  | 'CODE_COMPONENT'

export type FillType =
  | 'SOLID'
  | 'GRADIENT_LINEAR'
  | 'GRADIENT_RADIAL'
  | 'GRADIENT_ANGULAR'
  | 'GRADIENT_DIAMOND'
  | 'IMAGE'
  | 'VIDEO'
  | 'PATTERN'
  | 'NOISE'
  | 'CUSTOM'
export type BlendMode =
  | 'NORMAL'
  | 'DARKEN'
  | 'MULTIPLY'
  | 'LINEAR_BURN'
  | 'COLOR_BURN'
  | 'LIGHTEN'
  | 'SCREEN'
  | 'LINEAR_DODGE'
  | 'COLOR_DODGE'
  | 'OVERLAY'
  | 'SOFT_LIGHT'
  | 'HARD_LIGHT'
  | 'DIFFERENCE'
  | 'EXCLUSION'
  | 'HUE'
  | 'SATURATION'
  | 'COLOR'
  | 'LUMINOSITY'
  | 'PASS_THROUGH'
export type ImageScaleMode = 'FILL' | 'FIT' | 'CROP' | 'TILE'
export type NoiseType = 'MULTITONE' | 'MONOTONE' | 'DUOTONE'
export type PatternTileType = 'RECTANGULAR' | 'HORIZONTAL_HEXAGONAL' | 'VERTICAL_HEXAGONAL'
export type PatternAlignment = 'START' | 'CENTER' | 'END'

export interface GradientStop {
  color: Color
  position: number
}

export type GradientTransform = Matrix

export interface LibraryAssetRef {
  key: string
  version?: string
}

/**
 * The Figma shader a paint or effect applies: its definition, by the Figma ID of the definition's
 * node in the file or by its library key and version, and the values set on its properties, as
 * `.fig` writes them. OpenPencil keeps them for Figma and draws none.
 */
export interface FigmaShaderFields {
  customEffectId?: string
  customEffectAssetRef?: LibraryAssetRef
  componentPropAssignments?: unknown[]
}

/** Figma's adjustments of an image paint, each from -1 to 1; 0 leaves the image as it is. */
export interface ImageFilters {
  exposure?: number
  contrast?: number
  saturation?: number
  temperature?: number
  tint?: number
  highlights?: number
  shadows?: number
}

export interface Fill extends FigmaShaderFields {
  type: FillType
  color: Color
  opacity: number
  visible: boolean
  blendMode?: BlendMode
  gradientStops?: GradientStop[]
  gradientTransform?: GradientTransform
  /** The image an IMAGE paint draws, or the poster frame a VIDEO paint draws in its clip's place. */
  imageHash?: string
  /** A VIDEO paint's clip, which `imageHash`'s poster frame stands in for when drawn. */
  videoHash?: string
  imageScaleMode?: ImageScaleMode
  /** A crop's image-space window; Fill, Fit and Tile ignore it. */
  imageTransform?: GradientTransform
  /** Clockwise turn of a Fill, Fit or Tile image, in multiples of 90°; a crop holds its own. */
  imageRotation?: number
  /** An image's adjustments, in Figma's plugin API units. */
  filters?: ImageFilters
  sourceNodeId?: string
  scale?: number
  spacing?: number
  patternSpacing?: Vector
  patternTileType?: PatternTileType
  verticalAlignment?: PatternAlignment
  horizontalAlignment?: PatternAlignment
  noiseType?: NoiseType
  density?: number
  noiseSize?: Vector
}

export type StrokeCap =
  | 'NONE'
  | 'ROUND'
  | 'SQUARE'
  | 'ARROW_LINES'
  | 'ARROW_EQUILATERAL'
  | 'TRIANGLE_FILLED'
  | 'DIAMOND_FILLED'
  | 'CIRCLE_FILLED'
export type StrokeJoin = 'MITER' | 'BEVEL' | 'ROUND'
export type SharedStyleType = 'FILL' | 'TEXT' | 'EFFECT' | 'GRID'
export type SharedStyleKind = 'fill' | 'stroke' | 'text' | 'effect' | 'grid'
export type MaskType = 'ALPHA' | 'VECTOR' | 'LUMINANCE'

export interface LayoutGrid {
  visible?: boolean
  color?: Color
  /** `STRIPES` is the archive's name for columns or rows, along `axis`. */
  pattern?: 'COLUMNS' | 'ROWS' | 'GRID' | 'STRIPES'
  axis?: 'X' | 'Y'
  type?: 'MIN' | 'CENTER' | 'MAX' | 'STRETCH'
  alignment?: 'MIN' | 'CENTER' | 'MAX' | 'STRETCH'
  numSections?: number
  /** Figma's plugin API reports an Auto count as `null` and accepts `Infinity` for it. */
  count?: number | null
  offset?: number
  sectionSize?: number
  gutterSize?: number
}

export interface SharedStyle {
  id: string
  nodeId: string
  name: string
  type: SharedStyleType
}

/** A stroke is a paint with the geometry that decides where it is drawn. */
export interface Stroke extends Fill {
  weight: number
  align: 'INSIDE' | 'CENTER' | 'OUTSIDE'
  cap?: StrokeCap
  join?: StrokeJoin
  dashPattern?: number[]
}

/**
 * A Glass effect's lens, in Figma's plugin terms: how far in from the edge it bends what is
 * behind the layer (`depth`, 1 to 100 px) and how strongly (`refraction`, 0 to 1), the light it
 * catches (`lightAngle` in degrees, 0 lighting the top edge, and `lightIntensity`, 0 to 1), and how
 * far the colours split (`dispersion`, 0 to 1). The effect's `radius` frosts the glass.
 */
export interface GlassEffectParams {
  refraction: number
  depth: number
  lightAngle: number
  lightIntensity: number
  dispersion: number
}

/**
 * A progressive blur's ramp, in Figma's plugin terms: the blur grows from `startRadius` at
 * `startOffset` to the effect's `radius` at `endOffset`, both points fractions of the layer's
 * size, and holds each end's radius beyond it.
 */
export interface ProgressiveBlur {
  startRadius: number
  startOffset: Vector
  endOffset: Vector
}

/**
 * A Noise effect's grain, in Figma's plugin terms: `MONOTONE` grains in the effect's colour,
 * `DUOTONE` in it and `secondaryColor`, `MULTITONE` in many colours at `opacity`. `noiseSize` is a
 * grain's size in px, which Figma keeps within 0 to 100, and `density` how much of the layer the
 * grains cover, 0 to 1. `seed` picks the pattern; Figma's plugin API neither shows nor sets it.
 */
export interface NoiseEffectParams {
  noiseType: NoiseType
  noiseSize: Vector
  density: number
  secondaryColor?: Color
  opacity?: number
  seed?: number
}

/**
 * A Texture effect's grain, which roughens the layer's edges: `noiseSize` is the grain's size in
 * px, within 0 to 100 as Figma keeps it, and `clipToShape` keeps the roughened layer inside its
 * own outline. The effect's `radius` is how far the grain moves the edges. `.fig` files name the
 * effect `GRAIN`.
 */
export interface TextureEffectParams {
  noiseSize: Vector
  clipToShape: boolean
  seed?: number
}

/**
 * A Shader effect draws the layer through a shader that changes what it is given, such as a blur
 * or a ripple: `image` is the frame it last drew, which the layer's shader entry of that image
 * names with its preset (`OPEN_PENCIL_PLUGIN_DATA.shader`), as a shader fill's image does.
 */
export interface ShaderEffectParams {
  image: string
}

/**
 * An effect. A `SHADER` effect is OpenPencil's, its frame in `shader`, or Figma's, which names its
 * shader with the `FigmaShaderFields` and draws the layer as it is.
 */
export interface Effect extends FigmaShaderFields {
  type:
    | 'DROP_SHADOW'
    | 'INNER_SHADOW'
    | 'LAYER_BLUR'
    | 'BACKGROUND_BLUR'
    | 'FOREGROUND_BLUR'
    | 'GLASS'
    | 'NOISE'
    | 'TEXTURE'
    | 'SHADER'
  color: Color
  offset: Vector
  radius: number
  spread: number
  visible: boolean
  blendMode?: BlendMode
  showShadowBehindNode?: boolean
  /** Set on a `GLASS` effect, and only there. */
  glass?: GlassEffectParams
  /** Set on a layer or background blur that is progressive, and only there. */
  progressive?: ProgressiveBlur
  /** Set on a `NOISE` effect, and only there. */
  noise?: NoiseEffectParams
  /** Set on a `TEXTURE` effect, and only there. */
  texture?: TextureEffectParams
  /** Set on a `SHADER` effect, and only there. */
  shader?: ShaderEffectParams
}

export type ConstraintType = 'MIN' | 'CENTER' | 'MAX' | 'STRETCH' | 'SCALE'
export type TextAutoResize = 'NONE' | 'HEIGHT' | 'WIDTH_AND_HEIGHT'

/** Where a connector end attaches to a layer: a side, the side Figma picks, or a fixed point. */
export type ConnectorMagnet =
  | 'NONE'
  | 'AUTO'
  | 'AUTO_HORIZONTAL'
  | 'TOP'
  | 'RIGHT'
  | 'BOTTOM'
  | 'LEFT'
  | 'CENTER'
  | 'EDGE'
  | 'ABSOLUTE'

/**
 * One end of a connector. Bound to a layer, it follows the layer by `magnet`, or by `position`
 * in the layer's own axes when the magnet is `NONE`. Free, `nodeId` is null and `position` is in
 * the connector's parent's axes.
 */
export interface ConnectorEndpoint {
  nodeId: string | null
  magnet: ConnectorMagnet
  position: Vector
}

export type ConnectorLineType = 'ELBOWED' | 'STRAIGHT' | 'CURVED'

/**
 * A segment of an elbow connector that was dragged into place: the line it runs along, through
 * `position`, in the connector's own axes. `position` lies midway along the segment as last drawn.
 */
export interface ConnectorControlPoint {
  position: Vector
  direction: 'HORIZONTAL' | 'VERTICAL'
}

/**
 * Where a connector's label was dragged along its line: `offset` of the way from the middle of
 * the line towards one end, by length, on the line or to one side of it. `ABOVE` is the side to
 * the left of the line's direction.
 */
export interface ConnectorLabelPosition {
  section: 'MIDDLE_TO_START' | 'MIDDLE_TO_END'
  offset: number
  offAxis: 'NONE' | 'ABOVE' | 'BELOW'
}
export type TextAlignVertical = 'TOP' | 'CENTER' | 'BOTTOM'
/**
 * How a text's letters are cased: as typed, re-cased, or drawn as small caps, which take the
 * font's own small capitals for lower-case letters and, forced, for capitals too.
 */
export type TextCase = 'ORIGINAL' | 'UPPER' | 'LOWER' | 'TITLE' | 'SMALL_CAPS' | 'SMALL_CAPS_FORCED'
export type TextDecoration = 'NONE' | 'UNDERLINE' | 'STRIKETHROUGH'
export type TextDecorationStyle = 'SOLID' | 'DOTTED' | 'WAVY'
export type LeadingTrim = 'NONE' | 'CAP_HEIGHT'
export type TextDirection = 'AUTO' | 'LTR' | 'RTL'
export type LayoutDirection = 'AUTO' | 'LTR' | 'RTL'
/**
 * Whether a paragraph is an item of a numbered list, a bulleted list, a checklist, or no list.
 * A checklist item is drawn after a box that `checked` ticks, as Figma stores `CHECKLIST` lines.
 */
export type TextListType = 'NONE' | 'ORDERED' | 'UNORDERED' | 'CHECKLIST'

/** How one paragraph of a text node (a line ending at a newline) sits in a list. */
/** Spacing a text sets for all its paragraphs and a paragraph can set for itself. */
export type TextParagraphSpacingField = 'listSpacing' | 'paragraphSpacing' | 'paragraphIndent'

export interface TextParagraphStyle {
  listType: TextListType
  /** Nesting level: 1–5 for list items; kept but not drawn for plain paragraphs. */
  indentation: number
  /** Whether a checklist item's box is ticked; other paragraphs leave it out. */
  checked?: boolean
  /** This paragraph's own spacing, in place of the text's; absent ones follow the text. */
  listSpacing?: number
  paragraphSpacing?: number
  paragraphIndent?: number
}

export interface FontVariation {
  axis: string
  value: number
}

export interface FontFeature {
  tag: string
  enabled: boolean
}

/** Where a stretch of text links to, as Figma's `HyperlinkTarget`: a URL, or a node by its ID. */
export interface HyperlinkTarget {
  type: 'URL' | 'NODE'
  value: string
}

/** The text fields a range of characters can bind to a variable, as Figma lists them. */
export const TEXT_BINDABLE_FIELDS = [
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontWeight',
  'letterSpacing',
  'lineHeight',
  'paragraphSpacing',
  'paragraphIndent'
] as const

export type TextBindableField = (typeof TEXT_BINDABLE_FIELDS)[number]

/**
 * Variable IDs a range binds, by field: a `TextBindableField`, or the colour of one of the range's
 * own fills, as `fills/0/color`, the way a layer names its paints' bindings.
 */
export type TextBoundVariables = Record<string, string>

/**
 * A line height, letter spacing, or underline length as Figma keeps it: pixels, or a percent of
 * the font size that follows the size when it changes.
 */
export interface TextLength {
  value: number
  unit: 'PIXELS' | 'PERCENT'
}

export interface CharacterStyleOverride {
  fontWeight?: number
  italic?: boolean
  /** The characters' face by its font's own name for it; `null` is the face their weight picks. */
  fontStyle?: string | null
  textDecoration?: TextDecoration
  textDecorationStyle?: TextDecorationStyle
  /** `null` is automatic, from the font, as an underline's offset is. */
  textDecorationThickness?: TextLength | null
  textDecorationFills?: Fill[]
  textDecorationSkipInk?: boolean
  textUnderlineOffset?: TextLength | null
  fontSize?: number
  fontFamily?: string
  letterSpacing?: TextLength
  /** `null` is automatic, from the font. */
  lineHeight?: TextLength | null
  fills?: Fill[]
  fontVariations?: FontVariation[]
  /** Whether the characters' optical size follows their font size, in place of the text's own. */
  opticalSizeFromFontSize?: boolean
  fontFeatures?: FontFeature[]
  textLanguage?: string | null
  textCase?: TextCase
  /** A link over the characters; `null`, like leaving it out, links nowhere. */
  hyperlink?: HyperlinkTarget | null
  /** The text style the characters use in place of the text's own; `null` uses none. */
  textStyleId?: string | null
  /** The fill style the characters use in place of the text's own; `null` uses none. */
  fillStyleId?: string | null
  /** The characters' text field bindings, in place of the text's own. */
  boundVariables?: TextBoundVariables
}

export interface StyleRun {
  start: number
  length: number
  style: CharacterStyleOverride
}

export interface ArcData {
  startingAngle: number
  endingAngle: number
  innerRadius: number
}

export type LayoutMode = 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID'
/** A node's sizing along one axis; fill is stored on the child, see `layoutSizing`. */
export type LayoutSizing = 'FIXED' | 'HUG' | 'FILL'

/**
 * What a relative size is a share of: the parent's box inside its padding, as CSS `%` measures
 * a child in the flow, or the viewport, the top-level frame the layer is in, as `vw` and `vh`.
 */
export type RelativeBasis = 'PARENT' | 'VIEWPORT'
export const RELATIVE_BASES = ['PARENT', 'VIEWPORT'] as const satisfies readonly RelativeBasis[]

/** A size as a percentage of its basis: `{ percent: 50, basis: 'PARENT' }` is CSS `50%`. */
export interface RelativeSize {
  percent: number
  basis: RelativeBasis
}
/** Whether an auto-layout frame keeps its size or hugs its children along one of its axes. */
export type AxisSizingMode = 'FIXED' | 'HUG'

export type GridTrackSizing = 'FIXED' | 'FR' | 'AUTO'

export interface GridTrack {
  sizing: GridTrackSizing
  value: number
}

export interface GridPosition {
  column: number
  row: number
  columnSpan: number
  rowSpan: number
}
/** Where a layer sits in its grid cell along one axis; `AUTO` is the cell's start. */
export type GridChildAlign = 'AUTO' | 'MIN' | 'CENTER' | 'MAX'
/** Whether a grid keeps as many rows as its layers use, or those it is given. */
export type GridAutoTracks = 'NONE' | 'ROWS'
/** Whether a grid's layers sit in cells of their own or flow row by row in layer order. */
export type GridItemsPositioning = 'MANUAL' | 'ROW_AUTO_FLOW'
export type LayoutAlign = 'MIN' | 'CENTER' | 'MAX' | 'SPACE_BETWEEN'
export type LayoutCounterAlign = 'MIN' | 'CENTER' | 'MAX' | 'STRETCH' | 'BASELINE'
export type LayoutAlignSelf = 'AUTO' | 'MIN' | 'CENTER' | 'MAX' | 'STRETCH' | 'BASELINE'
export type LayoutWrap = 'NO_WRAP' | 'WRAP'

export interface PluginDataEntry {
  pluginId: string
  key: string
  value: string
}

/** A fixed width or height in pixels an export is scaled to, instead of a multiplier. */
export interface ExportSize {
  type: 'WIDTH' | 'HEIGHT'
  value: number
}

/** The colour profile an export is written in; the document's own unless set. */
export type ExportColorProfile = 'DOCUMENT' | 'SRGB' | 'DISPLAY_P3_V4'

/**
 * One export a layer keeps. The options past `scale` and `format` are Figma's and read as Figma's
 * defaults when left out.
 */
export interface ExportSetting {
  scale: number
  format: ExportFormatId
  /** Appended to the file name. */
  suffix?: string
  /** A size that replaces `scale`. */
  size?: ExportSize
  /** Only the layer, without what overlaps it (default true). */
  contentsOnly?: boolean
  /** The layer's box rather than everything it draws, for text (default false). */
  useAbsoluteBounds?: boolean
  colorProfile?: ExportColorProfile
  /** SVG: text as outlines rather than `<text>` (default true). */
  svgOutlineText?: boolean
  /** SVG: every layer's name as its element's `id` (default false). */
  svgIdAttribute?: boolean
  /** SVG: strokes as strokes where possible rather than masked outlines (default true). */
  svgSimplifyStroke?: boolean
}

export interface PluginRelaunchDataEntry {
  pluginId: string
  command: string
  message: string
  isDeleted: boolean
}

/**
 * One derived glyph outline for display (path text / missing-font fidelity).
 * Figma import is one producer; OpenPencil editing and reflow can regenerate it.
 * commandsBlob is in font units; paint multiplies by fontSize (and scaleX/Y).
 */
export interface TextPathData {
  network: VectorNetwork
  normalizedSize: Vector
  /** Where on the start segment the text starts, from 0 at its start to 1 at its end. */
  tValue: number
  forward: boolean
  /** The segment the text starts on, which Figma marks in the network blob; 0 when unmarked. */
  startSegment?: number
}

export interface DerivedTextGlyph {
  /** UTF-16 source-text cluster start, when supplied by the shaping source. */
  firstCharacter?: number
  commandsBlob: Uint8Array
  x: number
  y: number
  fontSize: number
  /** Figma Glyph.rotation — radians, not degrees. Zero for axis-aligned text. */
  rotation?: number
  /**
   * Horizontal advance in pixels at `fontSize`, before `scaleX`, when the shaping source gave
   * one; where the glyph ends, so decorations stop at the text rather than the layer's edge.
   */
  advance?: number
  /**
   * Accumulated non-uniform resize scale (default 1). Paint order is
   * translate → scale(scaleX,Y) → rotate → scale(fontSize,-fontSize) so
   * anisotropic stretch matches scaleGeometryPaths(strokeGeometry).
   * Do not fold this into fontSize or rotated letters desync from outlines.
   */
  scaleX?: number
  scaleY?: number
  /**
   * The code points of the emoji this glyph stands for, sequence and all. Its outline is only a
   * placeholder square a 1 em wide; the emoji's image is drawn there instead, as Figma does.
   */
  emojiCodePoints?: number[]
  /** The image set Figma draws the emoji from, when the file names one other than Apple's. */
  emojiImageSet?: 'NOTO'
}

export interface SymbolLink {
  uri: string
  displayName?: string
  displayText?: string
}

export interface VariantPropSpec {
  propDefId: string
  value: string
}

export type FigmaLayoutMetadata = Partial<
  Record<
    | 'stackMode'
    | 'stackCounterAlign'
    | 'stackJustify'
    | 'stackCounterAlignItems'
    | 'stackCounterAlignContent'
    | 'stackPrimaryAlignItems'
    | 'stackPrimarySizing'
    | 'stackCounterSizing'
    | 'stackWrap'
    | 'stackPositioning'
    | 'stackChildAlignSelf',
    string
  > &
    Record<
      | 'stackSpacing'
      | 'stackPadding'
      | 'stackPaddingRight'
      | 'stackPaddingBottom'
      | 'stackVerticalPadding'
      | 'stackHorizontalPadding'
      | 'stackChildPrimaryGrow'
      | 'stackCounterSpacing',
      number
    > &
    Record<'bordersTakeSpace' | 'stackReverseZIndex', boolean>
>

export interface LibraryAssetIdentity {
  libraryId: string
  assetKey: string
  revisionId: string
}

export interface LibraryAssetSource {
  identity: LibraryAssetIdentity
  sourceNodeId: string | null
  readOnly: boolean
  /**
   * On an asset's root, the asset's content hash in the revision it was copied from, so the
   * document compares it with a newer revision without reading that one back.
   */
  contentHash?: string
}

/**
 * Where a document finds a library it uses, saved with the document so it finds it on any
 * machine: a file by its path from the document's folder, a document in a storage bucket, a
 * Cloud workspace, or the community gallery.
 */
export type LibraryLocation =
  | {
      kind: 'file'
      /**
       * From the folder of the document that uses it, with `/` between folders whatever the
       * system; absolute where no relative path exists, as between Windows drives.
       */
      path: string
    }
  | { kind: 'bucket'; endpoint: string; bucket: string; documentId: string }
  | { kind: 'cloud'; origin: string; workspaceId: string }
  | { kind: 'community' }

/** What a document keeps of an asset of the library version it uses, to compare a newer one. */
export interface LibraryAssetRecord {
  key: string
  type: 'COMPONENT' | 'COMPONENT_SET' | 'STYLE' | 'VARIABLE_COLLECTION'
  name: string
  description: string
  contentHash: string
}

export interface EnabledLibraryBinding {
  libraryId: string
  revisionId: string
  enabled: boolean
  /** The library's name as of that version, to name it while it can't be read. */
  name?: string
  /** Where the library is; none for a library enabled before documents kept it. */
  location?: LibraryLocation
  /**
   * The assets of the version in use, so the document compares it with a newer one without
   * reading that version back; none for a library enabled before documents kept them.
   */
  assets?: LibraryAssetRecord[]
}

/** The library a document publishes as. */
export interface SourceLibraryPublication {
  libraryId: string
  revisionId: string
  name: string
  catalogSource?: string
}

/** A reply in a canvas comment thread. */
export interface CommentReply {
  id: string
  author: string
  /** The author's collaboration color when they wrote it, for their avatar. */
  authorColor?: Color
  /** The agent that wrote it, for `author` or as itself. */
  agent?: string
  /** Markdown: bold, italic, strikethrough, links and lists. */
  text: string
  createdAt: string
  deleted?: boolean
}

/** A canvas comment thread, kept in the document's root plugin data. */
export interface CommentThread {
  id: string
  pageId: string
  /** Page name when the pin was placed, for readers of the raw data. */
  pageName?: string
  /** Top-level layer under the pin; the pin follows it when it moves. */
  nodeId?: string | null
  nodeName?: string | null
  /** Offset from the layer's top-left corner, in canvas units. */
  offsetX?: number
  offsetY?: number
  /** Canvas position when the pin was last saved; used when the layer is gone. */
  x: number
  y: number
  author: string
  /** The author's collaboration color when they wrote it, for their avatar. */
  authorColor?: Color
  /** The agent that wrote it, for `author` or as itself. */
  agent?: string
  /** Markdown: bold, italic, strikethrough, links and lists. */
  text: string
  createdAt: string
  /** Bumped on every change. */
  updatedAt: string
  resolved: boolean
  resolvedAt?: string | null
  /** Deleted threads stay as tombstones so a stale copy cannot bring them back. */
  deleted?: boolean
  replies: CommentReply[]
}

export interface SceneNode {
  id: string
  type: NodeType
  name: string
  parentId: string | null
  childIds: string[]

  x: number
  y: number
  width: number
  height: number
  rotation: number
  /**
   * How far the layer's y axis leans from square to its x axis, in degrees within ±`MAX_SKEW`.
   * Both axes keep their length, as in Figma, which holds a skew in a layer's transform matrix.
   */
  skew: number
  source: SourceMetadata
  /** Materialized layout hint imported or generated outside the live layout pass. */
  derivedLayout: Partial<Rect> | null

  fills: Fill[]
  strokes: Stroke[]
  effects: Effect[]
  layoutGrids: LayoutGrid[]
  guides: CanvasGuide[]
  fillStyleId: string | null
  strokeStyleId: string | null
  textStyleId: string | null
  effectStyleId: string | null
  gridStyleId: string | null
  sharedStyleType: SharedStyleType | null
  opacity: number

  cornerRadius: number
  topLeftRadius: number
  topRightRadius: number
  bottomRightRadius: number
  bottomLeftRadius: number
  independentCorners: boolean
  cornerSmoothing: number

  visible: boolean
  locked: boolean
  clipsContent: boolean

  blendMode: BlendMode

  text: string
  fontSize: number
  fontFamily: string
  fontWeight: number
  italic: boolean
  /**
   * The face by the name its font gives it ("Semi Bold", "Book", "Condensed Bold"), which Figma
   * finds a font's face by; `null` is the face the weight and slant pick in the family.
   */
  fontStyle: string | null
  textAlignHorizontal: 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED'
  textDirection: TextDirection
  textLanguage: string | null
  textAlignVertical: TextAlignVertical
  textAutoResize: TextAutoResize
  textCase: TextCase
  textDecoration: TextDecoration
  textDecorationStyle: TextDecorationStyle
  textDecorationThickness: TextLength | null
  textDecorationFills: Fill[]
  textDecorationSkipInk: boolean
  textUnderlineOffset: TextLength | null
  leadingTrim: LeadingTrim
  /** `null` is automatic, from the font. */
  lineHeight: TextLength | null
  letterSpacing: TextLength
  maxLines: number | null
  /**
   * One entry per paragraph of `text`, in order. Missing entries are plain paragraphs, so text
   * without lists keeps this empty.
   */
  textParagraphs: TextParagraphStyle[]
  /** Space after a list item followed by another; a paragraph's own value comes first. */
  listSpacing: number
  /** Space after a paragraph other than between two list items. */
  paragraphSpacing: number
  /** Indent of the first line of each plain paragraph. */
  paragraphIndent: number
  /** Whether list markers hang outside the text box instead of indenting the items. */
  hangingList: boolean

  styleRuns: StyleRun[]
  fontVariations: FontVariation[]
  /**
   * Whether a variable font's optical size follows the font size, as Figma's "Set optical size
   * automatically" does by default; when it does not, the `opsz` in `fontVariations` applies.
   */
  opticalSizeFromFontSize: boolean
  fontFeatures: FontFeature[]

  horizontalConstraint: ConstraintType
  verticalConstraint: ConstraintType

  layoutMode: LayoutMode
  layoutDirection: LayoutDirection
  layoutWrap: LayoutWrap
  primaryAxisAlign: LayoutAlign
  counterAxisAlign: LayoutCounterAlign
  primaryAxisSizing: AxisSizingMode
  counterAxisSizing: AxisSizingMode
  itemSpacing: number
  /** Space between wrapped lines; null follows `itemSpacing`. Read it with `counterAxisSpacingOf`. */
  counterAxisSpacing: number | null
  paddingTop: number
  paddingRight: number
  paddingBottom: number
  paddingLeft: number

  layoutPositioning: 'AUTO' | 'ABSOLUTE'
  layoutGrow: number
  layoutAlignSelf: LayoutAlignSelf

  vectorNetwork: VectorNetwork | null
  handleMirroring: HandleMirroring
  booleanOperation: 'UNION' | 'SUBTRACT' | 'INTERSECT' | 'EXCLUDE' | undefined
  fillGeometry: GeometryPath[]
  strokeGeometry: GeometryPath[]

  arcData: ArcData | null

  strokeCap: StrokeCap
  strokeJoin: StrokeJoin
  dashPattern: number[]

  borderTopWeight: number
  borderRightWeight: number
  borderBottomWeight: number
  borderLeftWeight: number
  independentStrokeWeights: boolean

  /**
   * The weight and alignment a node keeps for its strokes, as Figma keeps them on the node: they
   * last while it has no strokes, and a stroke added to it takes them. Each stroke still carries
   * its own `weight` and `align`, which win while the node has strokes.
   */
  strokeWeight: number
  strokeAlign: Stroke['align']

  strokeMiterLimit: number

  minWidth: number | null
  maxWidth: number | null
  minHeight: number | null
  maxHeight: number | null
  /**
   * A width that follows a share of its parent or of the viewport, as CSS `%` and `vw` do, kept
   * by OpenPencil beside the width it last laid out at, which Figma reads as fixed. Null is a
   * width of the layer's own.
   */
  relativeWidth: RelativeSize | null
  /** As `relativeWidth`, for the height: CSS `%` of the parent, or `vh`. */
  relativeHeight: RelativeSize | null
  /**
   * The size whose proportions the layer keeps, as Figma stores it: the width and height it had
   * when the ratio was locked, not a reduced ratio. Null leaves the proportions free.
   */
  targetAspectRatio: Vector | null

  /** A connector's ends and the line between them; null on other layers. */
  connectorStart: ConnectorEndpoint | null
  connectorEnd: ConnectorEndpoint | null
  connectorLineType: ConnectorLineType
  connectorStartCap: StrokeCap
  connectorEndCap: StrokeCap
  /**
   * An elbow connector's segments between its first and last, in order, once one was dragged;
   * empty while it routes itself. Kept, unused, while the line is straight or curved.
   */
  connectorControlPoints: ConnectorControlPoint[]
  /**
   * A curved connector's two cubic control points, in the connector's own axes, once its curve
   * was dragged; null while it curves by itself. Kept, unused, while the line is not curved.
   */
  connectorCurveHandles: [Vector, Vector] | null
  /** Where a connector's label was dragged to; null while it sits midway along the line. */
  connectorLabelPosition: ConnectorLabelPosition | null

  isMask: boolean
  maskType: MaskType
  maskIsOutline: boolean

  gridTemplateColumns: GridTrack[]
  gridTemplateRows: GridTrack[]
  gridColumnGap: number
  gridRowGap: number
  gridPosition: GridPosition | null
  gridAutoTracks: GridAutoTracks
  gridItemsPositioning: GridItemsPositioning
  gridChildHorizontalAlign: GridChildAlign
  gridChildVerticalAlign: GridChildAlign

  counterAxisAlignContent: 'AUTO' | 'SPACE_BETWEEN'
  itemReverseZIndex: boolean
  strokesIncludedInLayout: boolean
  /**
   * Laid out as Figma's auto layout was before its version 1: the frame can be smaller than its
   * padding, and Fill siblings share room equally whatever theirs is.
   */
  shrinksPastPadding: boolean

  expanded: boolean
  textTruncation: 'DISABLED' | 'ENDING'
  autoRename: boolean

  pointCount: number
  starInnerRadius: number
  /** The FigJam kind a SHAPE_WITH_TEXT draws; its label is the node's own text. */
  shapeWithTextType: ShapeWithTextType
  /**
   * What the layer does in a prototype. A copy in an instance shows its component's with its
   * owner's claims applied (`interactions/<id>`), and a slide's move to the next is its
   * `slide.transition` instead.
   */
  interactions: Interaction[]
  /** Which way a frame scrolls what does not fit it while a prototype plays. */
  scrollDirection: ScrollDirection
  /** What the layer does while the frame around it scrolls. */
  scrollBehavior: ScrollBehavior
  /** How the frame opens over a screen; null opens it as `DEFAULT_OVERLAY` does. */
  overlay: OverlaySettings | null
  /** The flow that starts on the frame, or null for none. */
  flowStart: FlowStart | null
  /** What a slide keeps besides its layers; null on other layers. */
  slide: SlideSettings | null
  /** How the layer comes onto or leaves the slide it is on while presenting; null for none. */
  animation: LayerAnimation | null
  /**
   * The layer's keyframe tracks by the address of what each animates, such as `opacity`,
   * `motion/translationX` or `fills/0/color` (`@open-pencil/scene-graph/motion`).
   */
  keyframeTracks: Record<string, KeyframeTrack>
  /** How the frame's timeline plays when it set its own; null plays the defaults. */
  timeline: MotionTimeline | null
  /** Figma motion presets the layer applies, played after its own tracks. */
  motionPresets: MotionPreset[]
  /** The height a shape with text was given; it grows past it to fit its label. 0 is unset. */
  shapeUserHeight: number
  /**
   * Whether a shape with text keeps its height and cuts its label off with "…" instead of growing,
   * as FigJam does once the shape's height was set.
   */
  shapeTruncates: boolean

  componentId: string | null
  instanceOverrides: InstanceOverrideState
  componentPropertyDefinitions: ComponentPropertyDefinition[]
  componentPropertyReferences: ComponentPropertyReference[]
  componentPropertyAssignments: Record<string, string>
  componentPropertyValues: Record<string, string>
  componentKey: string | null
  sourceLibraryKey: string | null
  publishId: string | null
  overrideKey: string | null
  sharedSymbolVersion: string | null
  publishedVersion: string | null
  librarySource: LibraryAssetSource | null
  /**
   * The layer of a library's source document that a library definition's layer copies, which pairs
   * it with the same layer in the library's next revision whatever that layer is called by then.
   */
  libraryLayerId: string | null
  isPublishable: boolean
  isSymbolPublishable: boolean
  /**
   * On an instance inside a component: its properties show on instances of that component,
   * as Figma's `isExposedInstance`.
   */
  isExposedInstance: boolean
  symbolDescription: string
  symbolLinks: SymbolLink[]
  variantPropSpecs: VariantPropSpec[]

  boundVariables: Record<string, string>
  /** Multipliers from bound numeric values to this occurrence's scene units. */
  variableBindingScales: Partial<Record<string, number>>
  /** Numeric units for new declarations owned by this node's occurrence scope. */
  variableAssignmentScales: Partial<Record<string, number>>
  /** Explicit coordinate scale relative to the containing component definition. */
  componentScale: number
  variableModes: VariableModeMap
  exportSettings: ExportSetting[]
  /**
   * The id of the status a team gave the layer, a state of the document's workflow such as Ready
   * for dev. It stays while the layer sits where it cannot show one; `effectiveStatus` tells
   * whether it shows.
   */
  status: string | null

  pluginData: PluginDataEntry[]
  pluginRelaunchData: PluginRelaunchDataEntry[]

  internalOnly: boolean
  /**
   * Where a main component sat before it was deleted while instances still used it: the page and
   * layers above it, outermost first, as Figma's "Restore main component" reads them. Such a
   * component waits on the internal page; any other layer has none.
   */
  deletedFrom: string[]

  flipX: boolean
  flipY: boolean

  textPicture: Uint8Array | null
  derivedTextGlyphs: DerivedTextGlyph[] | null
  /**
   * How tall a text's lines are, from the top of the first to the bottom of the last: measured at
   * its width when its text or width changes, or read from the lines a file saved, and never saved
   * itself. A fixed-size box does not clip them, as in Figma, so its visual bounds reach past the
   * box on the side away from its vertical alignment (`textLinesReach`). Null when not known.
   */
  derivedTextHeight: number | null
  /** Format-neutral layout path for text-on-path nodes. */
  textPathData: TextPathData | null
  /** Node-local box that maps textPathData into the node coordinate space. */
  textPathBox: Rect | null
}

export type ComponentPropertyType = 'VARIANT' | 'TEXT' | 'BOOLEAN' | 'INSTANCE_SWAP' | 'SLOT'

/** `SLOT_CONTENT` marks a frame whose children are the slot's content. */
export type ComponentPropertyReferenceField = 'VISIBLE' | 'TEXT' | 'INSTANCE_SWAP' | 'SLOT_CONTENT'

export interface OwnContent {
  componentId: string
  /** Of the text or visibility, so a text replaced since does not reach rooms and libraries. */
  digest: string
}

export interface ComponentPropertyReference {
  propertyId: string
  field: ComponentPropertyReferenceField
  /**
   * What the layer showed in this component when its `.fig` was opened, where that is not the
   * default. While it still does, instances without a value show the default, as in Figma.
   */
  ownContent?: OwnContent
  /**
   * `ownContent` as a published library holds it: that instances show the default, without what
   * the layer showed. Builds that do not know it hash it like any other field.
   */
  showsDefault?: true
}

/** Guidance for a slot property; Figma reports a breach but still accepts the content. */
export interface SlotSettings {
  minChildren?: number
  maxChildren?: number
  allowPreferredValuesOnly: boolean
  displayEmptyByDefault: boolean
  /** Content added to the slot fills its counter axis. */
  stretchChildOnInsert: boolean
}

/**
 * For a `SLOT` property, an instance assignment (whatever its value) means the instance owns
 * that slot's content: the slot frame's children in the instance, which component sync keeps.
 */
export interface ComponentPropertyDefinition {
  id: string
  name: string
  type: ComponentPropertyType
  defaultValue: string
  variantOptions?: string[]
  preferredValues?: string[]
  description?: string
  slotSettings?: SlotSettings
}

/** A TIMING variable holds a duration in seconds; an EASING one, an `Easing`. */
export const VARIABLE_TYPES = ['COLOR', 'FLOAT', 'STRING', 'BOOLEAN', 'EASING', 'TIMING'] as const
export type VariableType = (typeof VARIABLE_TYPES)[number]

/**
 * The curves and springs an easing can be, by the names `.fig` files give them. `CUSTOM_CUBIC`
 * and `CUSTOM_SPRING` hold the curve or spring they were given; the rest are presets, and
 * `HOLD` jumps to the end without easing.
 */
export const EASING_CURVES = [
  'IN_CUBIC',
  'OUT_CUBIC',
  'INOUT_CUBIC',
  'LINEAR',
  'IN_BACK_CUBIC',
  'OUT_BACK_CUBIC',
  'INOUT_BACK_CUBIC',
  'CUSTOM_CUBIC',
  'SPRING',
  'GENTLE_SPRING',
  'CUSTOM_SPRING',
  'SPRING_PRESET_ONE',
  'SPRING_PRESET_TWO',
  'SPRING_PRESET_THREE',
  'HOLD',
  'EASE_IN'
] as const
export type EasingCurve = (typeof EASING_CURVES)[number]

/** A CSS `cubic-bezier()`: the two control points between (0, 0) and (1, 1). */
export interface CubicBezier {
  x1: number
  y1: number
  x2: number
  y2: number
}

/**
 * A spring as its physics. `type` says how it is edited: by its bounce (`NORMALIZED`, the
 * default) or by these three numbers (`PHYSICAL`), whose meaning `platform` sets.
 */
export interface Spring {
  stiffness: number
  damping: number
  mass: number
  type?: 'NORMALIZED' | 'PHYSICAL'
  platform?: 'IOS_WEB' | 'ANDROID'
}

/** An EASING variable's value: a curve or spring, and the numbers it holds as a file saves them. */
export interface Easing {
  easing: EasingCurve
  bezier?: CubicBezier
  spring?: Spring
}

export interface VariableAlias {
  aliasId: string
}

/** Figma's two-argument color expression; opacity is a percentage, not an alpha multiplier. */
export interface VariableColorExpression {
  expression: 'COMPOSE_COLOR'
  color: Color | VariableAlias
  opacity: number | VariableAlias
}

export type VariableLiteral = Color | number | string | boolean | Easing
/** The types a formula computes with and gives; easings and timings are not among them. */
export type VariableFormulaType = 'COLOR' | 'FLOAT' | 'STRING' | 'BOOLEAN'
export type VariableFormulaLiteral = Color | number | string | boolean
/** The arithmetic, comparison, logic and conversions a formula combines values with. */
export const VARIABLE_FORMULA_OPERATORS = [
  'add',
  'subtract',
  'multiply',
  'divide',
  'negate',
  'equal',
  'notEqual',
  'less',
  'lessOrEqual',
  'greater',
  'greaterOrEqual',
  'and',
  'or',
  'not',
  'text',
  'truthy',
  'if'
] as const
export type VariableFormulaOperator = (typeof VARIABLE_FORMULA_OPERATORS)[number]
export interface VariableFormulaOperation {
  operator: VariableFormulaOperator
  operands: VariableFormulaNode[]
}
export type VariableFormulaNode = VariableFormulaLiteral | VariableAlias | VariableFormulaOperation
export interface VariableFormula {
  expression: 'FORMULA'
  type: VariableFormulaType
  value: VariableFormulaNode
}
/**
 * An imported expression OpenPencil cannot evaluate, kept as the file wrote it so saving writes it
 * back. `references` holds one entry per alias in `value`, in the order the format walks them, and
 * `null` where the alias names a variable this document does not have. `modes` holds the mode id of
 * each mode key in `value`, in the same walk order.
 */
export interface VariableUnsupportedExpression {
  expression: 'UNSUPPORTED'
  /** The function name the file gives, such as `VAR_MODE_LOOKUP`. */
  function: string
  value: Record<string, unknown>
  references: (string | null)[]
  modes: string[]
}
export type VariableValue =
  | VariableLiteral
  | VariableAlias
  | VariableColorExpression
  | VariableFormula
  | VariableUnsupportedExpression
export type VariableModeMap = Record<string, string>

/** Property pickers a variable is offered in, as Figma names them. */
export const VARIABLE_SCOPES = [
  'ALL_SCOPES',
  'TEXT_CONTENT',
  'CORNER_RADIUS',
  'WIDTH_HEIGHT',
  'GAP',
  'ALL_FILLS',
  'FRAME_FILL',
  'SHAPE_FILL',
  'TEXT_FILL',
  'STROKE',
  'STROKE_FLOAT',
  'EFFECT_FLOAT',
  'EFFECT_COLOR',
  'OPACITY',
  'FONT_STYLE',
  'FONT_FAMILY',
  'FONT_SIZE',
  'LINE_HEIGHT',
  'LETTER_SPACING',
  'PARAGRAPH_SPACING',
  'PARAGRAPH_INDENT',
  'FONT_VARIATIONS',
  'TRANSFORM'
] as const
export type VariableScope = (typeof VARIABLE_SCOPES)[number]

export const CODE_SYNTAX_PLATFORMS = ['WEB', 'ANDROID', 'iOS'] as const
export type CodeSyntaxPlatform = (typeof CODE_SYNTAX_PLATFORMS)[number]

/**
 * The CSS unit a numeric token is written in. Lengths (`px`, `rem`) stay in canvas pixels in
 * the document and convert only when written as CSS; the other units store the number as written.
 */
export const TOKEN_UNITS = ['none', 'px', 'rem', '%', 'ms', 's', 'deg'] as const
export type TokenUnit = (typeof TOKEN_UNITS)[number]

/**
 * CSS written in place of a number mode's value, such as `clamp(1rem, 4vw, 1.5rem)`. While the
 * mode holds a plain number, `resolved` records it, so a number later edited elsewhere, Figma
 * included, shows the CSS no longer describes it.
 */
export interface TokenExpression {
  css: string
  resolved?: number
}

export interface Variable {
  id: string
  name: string
  type: VariableType
  collectionId: string
  valuesByMode: Record<string, VariableValue>
  description: string
  hiddenFromPublishing: boolean
  /** Absent means every scope. */
  scopes?: VariableScope[]
  /**
   * Per-platform code snippets, as Figma's Dev Mode shows them. A `WEB` snippet of `--x` or
   * `var(--x)` names the token's CSS custom property; otherwise the name is derived.
   */
  codeSyntax?: Partial<Record<CodeSyntaxPlatform, string>>
  /** FLOAT only. Absent means inferred when written as CSS. */
  unit?: TokenUnit
  /** Raw CSS by mode id, for values a number cannot express (`clamp()`, `calc()`). */
  expressions?: Record<string, TokenExpression>
  pluginData?: PluginDataEntry[]
  /** Published library key (from NodeChange.key). Used for assetRef resolution in colorVar. */
  key?: string
  /** Published library version (from NodeChange.version). Used for assetRef resolution in colorVar. */
  version?: string
  /**
   * Deleted as Figma deletes a variable: gone from its collection's `variableIds` and from every
   * list of variables, while layers bound to it still resolve it and the file keeps it.
   */
  deleted?: true
}

/** Scalar numeric node fields accepted by numeric property controls; some may also be null. */
export type NumericNodeProperty = {
  [K in keyof SceneNode]-?: SceneNode[K] extends number | null
    ? number extends SceneNode[K]
      ? K
      : never
    : never
}[keyof SceneNode]

export interface VariableCollectionMode {
  modeId: string
  name: string
  /**
   * The library mode this one came from, for a mode of a collection copied from a library. A
   * library that renames its mode renames this one with it, so the layers and the document set
   * to it keep following the library.
   */
  libraryModeId?: string
  /**
   * Where the mode applies in CSS: a selector (`[data-theme="dark"]`, `.compact`) or an
   * at-rule prelude (`@media (max-width: 640px)`). Absent means the default for its axis.
   */
  condition?: string
  /** Where Figma lists the mode, as the file saved it; Figma orders a collection's modes by it. */
  sortPosition?: string
}

export interface VariableCollection {
  id: string
  name: string
  /** The default mode comes first, as in Figma. */
  modes: VariableCollectionMode[]
  defaultModeId: string
  variableIds: string[]
  /** Whether publishing the file as a library leaves the collection out; absent means it does not. */
  hiddenFromPublishing?: boolean
  /**
   * The attribute that switches a mode with no condition of its own, `data-theme` for
   * `[data-theme="dark"]`. Absent means one named after the collection.
   */
  modeAttribute?: string
  pluginData?: PluginDataEntry[]
  /**
   * Published library key, for a collection the file copies from a library. Such a collection
   * belongs to the library: Figma lists it with the library's, not the file's own.
   */
  key?: string
  /** Published library version, which references by key carry with it. */
  version?: string
  /**
   * Deleted as Figma deletes a collection: gone from every list of collections, with its variables
   * deleted too, while layers bound to them still resolve them and the file keeps them.
   */
  deleted?: true
}

/** Whether a collection is a library's copy, which takes no variables or modes of the file's. */
export function isLibraryCollection(collection: Pick<VariableCollection, 'key'>): boolean {
  return !!collection.key
}

export function isLibraryVariable(variable: Pick<Variable, 'key'>): boolean {
  return !!variable.key
}

/** Figma saves library copies as unpublishable, so only a file's own variables can be hidden. */
export function isHiddenFromPublishing(
  variable: Pick<Variable, 'key' | 'hiddenFromPublishing'>
): boolean {
  return !isLibraryVariable(variable) && variable.hiddenFromPublishing
}

/** An HTML attribute name a stylesheet can select on unescaped: `data-theme`, `theme`. */
export const MODE_ATTRIBUTE_PATTERN = /^[A-Za-z_][\w-]*$/

export function isModeAttributeName(name: string): boolean {
  return name.length <= 100 && MODE_ATTRIBUTE_PATTERN.test(name)
}
