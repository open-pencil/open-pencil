import { clamp, omitBy } from 'es-toolkit'

import { guidToString, isUnsetGuid } from '@open-pencil/kiwi/fig/guid'
import {
  DEFAULT_FONT_FAMILY,
  DEFAULT_STROKE_MITER_LIMIT,
  DEFAULT_STROKE_WEIGHT,
  TRANSPARENT
} from '@open-pencil/scene-graph/constants'
import { localTransformFromWorld } from '@open-pencil/scene-graph/coordinate'
import { enforcedAspectRatio, hasLayoutGridAlignment } from '@open-pencil/scene-graph/layout'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { createDefaultSourceMetadata } from '@open-pencil/scene-graph/node-defaults'
import { OPEN_PENCIL_PLUGIN_DATA } from '@open-pencil/scene-graph/plugin-data'
import { POINT_COUNT_RANGE } from '@open-pencil/scene-graph/polygon'
import { isShapeWithTextType } from '@open-pencil/scene-graph/shape-with-text'
import { pixelLength } from '@open-pencil/scene-graph/text'
import { parseVariantName } from '@open-pencil/scene-graph/variant-name'
/* eslint-disable max-lines -- kiwi↔scene conversion helpers are tightly coupled */

import { importCanvasGuides } from './canvas-guides'
import { convertFigmaDerivedTextGlyphs } from './derived-text/glyphs'
import { convertFontFeatures } from './font/features'
import { convertFontVariations } from './font/variations'
import { GENERATED_FRAMES_WRITTEN_AS_FRAMES } from './generated/frames'
import { gridCellProps, gridLayoutProps, savedGrid, type SavedGrid } from './grid/read'
import { shrinksPastPaddingAt } from './layout-version'
import { motionTimelineOf } from './motion'
import { convertEffects, convertFills, convertStrokeAlign, convertStrokes } from './paint'
import { expandPathTextLayoutBox } from './path/text-layout'
import { preserveFigmaPayloadBlobs } from './payload'
import {
  extractBoundVariables,
  extractExportSettings,
  extractLibraryLayerId,
  extractLibrarySource,
  extractTextPathBox,
  extractPluginData,
  extractPluginRelaunchData,
  readNodeChangePluginData
} from './plugin-data'
import { extractRelativeSizes } from './relative-size'
import { extractInteractions, extractSlideSettings } from './slides'
import { extractNodeStatus } from './status'
import { styleRefId } from './style/refs'
import { importStyleRuns } from './style/runs'
import { importParagraphStyles, importTextDirection } from './text/lines'
import {
  convertLetterSpacing,
  convertLineHeight,
  decorationLength,
  isFigmaAutoLineHeight,
  mapTextDecoration
} from './text/values'
import {
  alignGeometryWindingRules,
  resolveGeometryPaths,
  resolveVectorNetwork
} from './vector/geometry'
import { decodeVectorNetworkBlob, textPathStartSegment, type StyleOverride } from './vector/network'

export { convertEffects, convertFills, convertStrokes, setVariableColorResolver } from './paint'
export { importStyleRuns } from './style/runs'
export {
  convertLetterSpacing,
  convertLineHeight,
  figmaLetterSpacing,
  figmaLineHeight,
  mapTextDecoration
} from './text/values'
export { resolveGeometryPaths } from './vector/geometry'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type {
  SceneNode,
  TextLength,
  NodeType,
  Fill,
  StrokeCap,
  StrokeJoin,
  LayoutMode,
  AxisSizingMode,
  LayoutAlign,
  LayoutAlignSelf,
  LayoutCounterAlign,
  ConstraintType,
  TextAutoResize,
  TextAlignVertical,
  TextCase,
  ArcData,
  LayoutGrid,
  SharedStyleType,
  VectorNetwork,
  ComponentPropertyDefinition,
  SlotSettings,
  ComponentPropertyReference,
  ComponentPropertyType,
  SymbolLink,
  VariantPropSpec,
  VariableModeMap
} from '@open-pencil/scene-graph'
import type { Vector, GUID } from '@open-pencil/scene-graph/primitives'

import { savedFace } from './font/style'
import { numericVariableAssignmentScales, sourceVariableBindingScales } from './variable/bindings'
export { VARIABLE_BINDING_FIELDS, VARIABLE_BINDING_FIELDS_INVERSE } from './variable/bindings'
import { maxOf, minOf } from '@open-pencil/std/arrays'

import type { FigVariableModeMap } from './variable/maps'

export function extractVariableModes(nc: NodeChange): VariableModeMap {
  const result: VariableModeMap = {}
  const modeMap = nc.variableModeBySetMap as FigVariableModeMap | undefined
  for (const entry of modeMap?.entries ?? []) {
    const collectionGuid = entry.variableSetID?.guid
    const modeGuid = entry.variableModeID
    if (!collectionGuid || !modeGuid) continue
    result[guidToString(collectionGuid)] = guidToString(modeGuid)
  }
  return result
}

const NODE_TYPE_MAP: Record<string, NodeType | 'DOCUMENT' | 'VARIABLE'> = {
  DOCUMENT: 'DOCUMENT',
  VARIABLE: 'VARIABLE',
  CANVAS: 'CANVAS',
  FRAME: 'FRAME',
  RECTANGLE: 'RECTANGLE',
  ROUNDED_RECTANGLE: 'ROUNDED_RECTANGLE',
  ELLIPSE: 'ELLIPSE',
  TEXT: 'TEXT',
  LINE: 'LINE',
  STAR: 'STAR',
  REGULAR_POLYGON: 'POLYGON',
  VECTOR: 'VECTOR',
  BOOLEAN_OPERATION: 'BOOLEAN_OPERATION',
  GROUP: 'GROUP',
  SECTION: 'SECTION',
  COMPONENT: 'COMPONENT',
  COMPONENT_SET: 'COMPONENT_SET',
  INSTANCE: 'INSTANCE',
  SYMBOL: 'COMPONENT',
  CONNECTOR: 'CONNECTOR',
  SHAPE_WITH_TEXT: 'SHAPE_WITH_TEXT',
  STICKY: 'STICKY',
  SLIDE: 'SLIDE',
  SLIDE_ROW: 'SLIDE_ROW',
  SLIDE_GRID: 'SLIDE_GRID',
  CODE_COMPONENT: 'CODE_COMPONENT',
  // A Figma code layer, whose code is a project on Figma's servers: the picture of its last
  // render the record keeps (`recordFillPaints`), in a rectangle.
  CODE_INSTANCE: 'RECTANGLE',
  // Map to TEXT while retaining a format-neutral text path for rendering/editing.
  TEXT_PATH: 'TEXT'
}

/**
 * A record's fill paints. A Figma code layer has none of its own: the picture of its last render
 * stands in for them.
 */
function recordFillPaints(nc: NodeChange): NodeChange['fillPaints'] {
  if (nc.fillPaints) return nc.fillPaints
  return nc.type === 'CODE_INSTANCE' ? nc.codeSnapshot?.paints : undefined
}

function mapNodeType(type?: string): NodeType | 'DOCUMENT' | 'VARIABLE' {
  if (type) return NODE_TYPE_MAP[type] ?? 'RECTANGLE'
  return 'RECTANGLE'
}

function mapBooleanOperation(nc: NodeChange): SceneNode['booleanOperation'] {
  if (nc.type !== 'BOOLEAN_OPERATION') return undefined
  const operation = nc.booleanOperation as NodeChange['booleanOperation'] | 'EXCLUDE' | undefined
  switch (operation) {
    case 'SUBTRACT':
    case 'INTERSECT':
      return operation
    case 'EXCLUDE':
    case 'XOR':
      return 'EXCLUDE'
    default:
      return 'UNION'
  }
}

function mapStackMode(mode?: string): LayoutMode {
  switch (mode) {
    case 'HORIZONTAL':
      return 'HORIZONTAL'
    case 'VERTICAL':
      return 'VERTICAL'
    default:
      return 'NONE'
  }
}

export function mapStackSizing(sizing?: string): AxisSizingMode {
  switch (sizing) {
    case 'RESIZE_TO_FIT':
    case 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE':
      return 'HUG'
    default:
      return 'FIXED'
  }
}

export function mapStackJustify(justify?: string): LayoutAlign {
  switch (justify) {
    case 'CENTER':
      return 'CENTER'
    case 'MAX':
      return 'MAX'
    case 'SPACE_BETWEEN':
    case 'SPACE_EVENLY':
      return 'SPACE_BETWEEN'
    default:
      return 'MIN'
  }
}

export function mapStackCounterAlign(align?: string): LayoutCounterAlign {
  switch (align) {
    case 'CENTER':
      return 'CENTER'
    case 'MAX':
      return 'MAX'
    case 'STRETCH':
      return 'STRETCH'
    case 'BASELINE':
      return 'BASELINE'
    default:
      return 'MIN'
  }
}

export function mapAlignSelf(align?: string): LayoutAlignSelf {
  switch (align) {
    case 'MIN':
      return 'MIN'
    case 'CENTER':
      return 'CENTER'
    case 'MAX':
      return 'MAX'
    case 'STRETCH':
      return 'STRETCH'
    case 'BASELINE':
      return 'BASELINE'
    default:
      return 'AUTO'
  }
}

export function mapConstraint(c?: string): ConstraintType {
  switch (c) {
    case 'CENTER':
      return 'CENTER'
    case 'MAX':
      return 'MAX'
    case 'STRETCH':
      return 'STRETCH'
    case 'SCALE':
      return 'SCALE'
    default:
      return 'MIN'
  }
}

export function mapArcData(data?: Partial<ArcData>): ArcData | null {
  if (!data) return null
  return {
    startingAngle: data.startingAngle ?? 0,
    endingAngle: data.endingAngle ?? 2 * Math.PI,
    innerRadius: data.innerRadius ?? 0
  }
}

const UNSIZED_LAYER_SIDE = 100

function sizeAxis(value: number | undefined): number {
  if (value === undefined) {
    return UNSIZED_LAYER_SIDE
  }
  return Number.isFinite(value) ? value : 0
}

function finiteOrZero(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? value : 0
}

function hasFiniteLinearPart(transform: NonNullable<NodeChange['transform']>): boolean {
  return [transform.m00, transform.m01, transform.m10, transform.m11].every(Number.isFinite)
}

export function convertFigmaTransformProps(
  nc: NodeChange
): Pick<SceneNode, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'skew' | 'flipX' | 'flipY'> {
  const width = sizeAxis(nc.size?.x)
  const height = sizeAxis(nc.size?.y)
  const transform = nc.transform

  let x = finiteOrZero(transform?.m02)
  let y = finiteOrZero(transform?.m12)
  let rotation = 0
  let skew = 0
  let flipX = false
  const type = mapNodeType(nc.type)
  // Documents and variables are not placed; every layer type is.
  if (transform && hasFiniteLinearPart(transform) && type !== 'DOCUMENT' && type !== 'VARIABLE') {
    const { m00, m01, m10, m11 } = transform
    // A `.fig` transform says only whether a layer is mirrored, which reads as a horizontal flip.
    flipX = m00 * m11 - m01 * m10 < 0
    const matrix: Mat3 = [m00, m01, x, m10, m11, y, 0, 0, 1]
    const local = localTransformFromWorld({ type, width, height, flipX }, matrix, Matrix.identity())
    if (local) ({ x, y, rotation, skew } = local)
  }

  return { x, y, width, height, rotation, skew, flipX, flipY: false }
}

function convertCornerProps(
  nc: NodeChange
): Pick<
  SceneNode,
  | 'cornerRadius'
  | 'topLeftRadius'
  | 'topRightRadius'
  | 'bottomRightRadius'
  | 'bottomLeftRadius'
  | 'independentCorners'
  | 'cornerSmoothing'
> {
  return {
    cornerRadius: nc.cornerRadius ?? 0,
    topLeftRadius: nc.rectangleTopLeftCornerRadius ?? nc.cornerRadius ?? 0,
    topRightRadius: nc.rectangleTopRightCornerRadius ?? nc.cornerRadius ?? 0,
    bottomRightRadius: nc.rectangleBottomRightCornerRadius ?? nc.cornerRadius ?? 0,
    bottomLeftRadius: nc.rectangleBottomLeftCornerRadius ?? nc.cornerRadius ?? 0,
    independentCorners: nc.rectangleCornerRadiiIndependent ?? false,
    cornerSmoothing: nc.cornerSmoothing ?? 0
  }
}

/**
 * A polygon's sides or a star's points and inner ratio, which Figma writes for both kinds. The
 * wire format allows far more points than Figma keeps, and any inner scale, so both are held to
 * Figma's ranges before the outline is built from them.
 */
function convertPolygonProps(
  nc: NodeChange
): Partial<Pick<SceneNode, 'pointCount' | 'starInnerRadius'>> {
  const props: Partial<Pick<SceneNode, 'pointCount' | 'starInnerRadius'>> = {}
  if (nc.count !== undefined)
    props.pointCount = clamp(nc.count, POINT_COUNT_RANGE.min, POINT_COUNT_RANGE.max)
  if (nc.starInnerScale !== undefined && Number.isFinite(nc.starInnerScale))
    props.starInnerRadius = clamp(nc.starInnerScale, 0, 1)
  return props
}

/**
 * A text's line height. Figma writes auto as 100 percent, and OpenPencil once wrote none for
 * it; a text in auto lines up each line at its own font's height. Figma saves each line at the
 * larger of its line height and its tallest font's height, so a first line shorter than the
 * text's height in pixels was laid out at another one, which a style the text uses set. A first
 * line with a range of its own line height was laid out at the range's, not the text's.
 */
function importedTextLineHeight(nc: NodeChange): TextLength | null {
  if (!nc.lineHeight || isFigmaAutoLineHeight(nc.lineHeight)) return null
  const firstLine = nc.derivedTextData?.baselines?.[0]
  if (
    nc.lineHeight.units === 'PIXELS' &&
    firstLine !== undefined &&
    Number.isFinite(firstLine.lineHeight) &&
    firstLine.lineHeight < nc.lineHeight.value &&
    !rangeSetsLineHeight(nc, firstLine.firstCharacter, firstLine.endCharacter)
  )
    return pixelLength(firstLine.lineHeight)
  return convertLineHeight(nc.lineHeight)
}

/** Whether a character from `start` up to `end` has a line height from its range's style. */
function rangeSetsLineHeight(nc: NodeChange, start: number, end: number): boolean {
  const ids = new Set(
    (nc.textData?.styleOverrideTable ?? [])
      .filter((style) => style.lineHeight)
      .map((style) => style.styleID as number | undefined)
  )
  return (nc.textData?.characterStyleIDs ?? [])
    .slice(start, end)
    .some((id) => id !== 0 && ids.has(id))
}

type TextProps = Pick<
  SceneNode,
  | 'text'
  | 'fontSize'
  | 'fontFamily'
  | 'fontWeight'
  | 'italic'
  | 'fontStyle'
  | 'textAlignHorizontal'
  | 'textAlignVertical'
  | 'textAutoResize'
  | 'textCase'
  | 'textDecoration'
  | 'textDecorationStyle'
  | 'textDecorationThickness'
  | 'textDecorationFills'
  | 'leadingTrim'
  | 'lineHeight'
  | 'letterSpacing'
  | 'maxLines'
  | 'textParagraphs'
  | 'listSpacing'
  | 'paragraphSpacing'
  | 'paragraphIndent'
  | 'hangingList'
  | 'styleRuns'
  | 'fontVariations'
  | 'opticalSizeFromFontSize'
  | 'fontFeatures'
  | 'textTruncation'
  | 'textDirection'
  | 'derivedLayout'
  | 'derivedTextGlyphs'
>

function convertTextDecorationProps(
  nc: NodeChange
): Pick<
  SceneNode,
  | 'textDecoration'
  | 'textDecorationStyle'
  | 'textDecorationThickness'
  | 'textDecorationFills'
  | 'textDecorationSkipInk'
  | 'textUnderlineOffset'
> {
  return {
    textDecoration: mapTextDecoration(nc.textDecoration),
    textDecorationStyle: (nc.textDecorationStyle ?? 'SOLID') as SceneNode['textDecorationStyle'],
    textDecorationThickness: decorationLength(nc.textDecorationThickness),
    textDecorationFills: convertFills(nc.textDecorationFillPaints),
    textDecorationSkipInk: nc.textDecorationSkipInk ?? true,
    textUnderlineOffset: decorationLength(nc.textUnderlineOffset)
  }
}

function convertParagraphProps(
  nc: NodeChange
): Pick<
  SceneNode,
  'textParagraphs' | 'listSpacing' | 'paragraphSpacing' | 'paragraphIndent' | 'hangingList'
> {
  return {
    textParagraphs: importParagraphStyles(nc.textData?.lines, nc.textData?.styleOverrideTable),
    listSpacing: nc.listSpacing ?? 0,
    paragraphSpacing: nc.paragraphSpacing ?? 0,
    paragraphIndent: nc.paragraphIndent ?? 0,
    hangingList: nc.hangingList ?? false
  }
}

/** A size a record gives, or 0 (unset) when it is missing, negative or not a finite number. */
function givenSize(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

/**
 * A FigJam shape with text's kind, the height it was given and whether it keeps that height; its
 * label is read as a sublayer.
 */
function convertShapeWithTextProps(
  nc: NodeChange
): Partial<Pick<SceneNode, 'shapeWithTextType' | 'shapeUserHeight' | 'shapeTruncates'>> {
  if (nc.type !== 'SHAPE_WITH_TEXT') return {}
  const kind = isShapeWithTextType(nc.shapeWithTextType) ? nc.shapeWithTextType : 'SQUARE'
  return {
    shapeWithTextType: kind,
    shapeUserHeight: givenSize(nc.shapeUserHeight),
    shapeTruncates: nc.shapeTruncates === true
  }
}

function convertTextProps(nc: NodeChange, blobs: Uint8Array[]): TextProps {
  const face = nc.fontName ? savedFace(nc, nc.fontName) : { fontWeight: 400, italic: false }
  return {
    text: nc.textData?.characters ?? '',
    fontSize: nc.fontSize ?? 14,
    fontFamily: nc.fontName?.family ?? DEFAULT_FONT_FAMILY,
    fontWeight: face.fontWeight,
    italic: face.italic,
    // Figma finds the face by this exact name, which the weight and slant cannot always name.
    fontStyle: nc.fontName?.style || null,
    textAlignHorizontal: (nc.textAlignHorizontal ?? 'LEFT') as
      | 'LEFT'
      | 'CENTER'
      | 'RIGHT'
      | 'JUSTIFIED',
    textAlignVertical: (nc.textAlignVertical ?? 'TOP') as TextAlignVertical,
    textAutoResize: mapTextAutoResize(nc),
    textCase: (nc.textCase ?? 'ORIGINAL') as TextCase,
    ...convertTextDecorationProps(nc),
    leadingTrim: (nc.leadingTrim ?? 'NONE') as SceneNode['leadingTrim'],
    lineHeight: importedTextLineHeight(nc),
    letterSpacing: convertLetterSpacing(nc.letterSpacing),
    maxLines: (nc.maxLines ?? null) as number | null,
    ...convertParagraphProps(nc),
    styleRuns: importStyleRuns(nc),
    fontVariations: convertFontVariations(nc),
    opticalSizeFromFontSize: nc.detachOpticalSizeFromFontSize !== true,
    fontFeatures: convertFontFeatures(nc),
    textTruncation: (nc.textTruncation as string) === 'ENDING' ? 'ENDING' : 'DISABLED',
    textDirection:
      readNodeChangePluginData(nc, OPEN_PENCIL_PLUGIN_DATA.textDirection) ??
      importTextDirection(nc.textData?.lines),
    ...convertDerivedText(nc, blobs)
  }
}

function convertDerivedText(
  nc: NodeChange,
  blobs: Uint8Array[]
): Pick<SceneNode, 'derivedLayout' | 'derivedTextGlyphs' | 'derivedTextHeight'> {
  const layoutSize = nc.derivedTextData?.layoutSize
  return {
    derivedLayout: layoutSize ? { width: layoutSize.x, height: layoutSize.y } : null,
    derivedTextHeight: sizesToLines(nc) ? null : savedLinesHeight(nc),
    derivedTextGlyphs: convertFigmaDerivedTextGlyphs(
      nc.derivedTextData,
      blobs,
      nc.textData?.characters ?? ''
    )
  }
}

/** Whether a text's box grows to its lines, which then never run past it. */
function sizesToLines(nc: NodeChange): boolean {
  return nc.textAutoResize === 'HEIGHT' || nc.textAutoResize === 'WIDTH_AND_HEIGHT'
}

/**
 * How tall the lines Figma saved are, from the top of the first to the bottom of the last. Figma's
 * layout size is the box of a fixed-size text even when its lines draw past it, above it as well
 * as below, so the lines themselves tell.
 */
function savedLinesHeight(nc: NodeChange): number | null {
  const baselines = nc.derivedTextData?.baselines ?? []
  if (baselines.length === 0) {
    return null
  }
  const tops = baselines.map((line) => line.lineY ?? line.position.y - line.lineAscent)
  const bottoms = baselines.map((line, index) => tops[index] + line.lineHeight)
  return maxOf(bottoms) - minOf(tops)
}

function convertLayoutPadding(
  nc: NodeChange
): Pick<SceneNode, 'paddingTop' | 'paddingBottom' | 'paddingLeft' | 'paddingRight'> {
  const basePadding = nc.stackPadding ?? 0
  return {
    paddingTop: nc.stackVerticalPadding ?? basePadding,
    paddingBottom: nc.stackPaddingBottom ?? basePadding,
    paddingLeft: nc.stackHorizontalPadding ?? basePadding,
    paddingRight: nc.stackPaddingRight ?? basePadding
  }
}

function visibleContainerDerivedLayout(
  nc: NodeChange,
  layoutMode: SceneNode['layoutMode'],
  primaryAxisSizing: SceneNode['primaryAxisSizing'],
  counterAxisSizing: SceneNode['counterAxisSizing']
): SceneNode['derivedLayout'] | undefined {
  const hasHugAxis = primaryAxisSizing === 'HUG' || counterAxisSizing === 'HUG'
  const hasVisiblePaint =
    (nc.fillPaints?.some((paint) => paint.visible !== false) ?? false) ||
    (nc.strokePaints?.some((paint) => paint.visible !== false) ?? false)
  if (layoutMode === 'NONE' || !hasHugAxis || !hasVisiblePaint) return undefined

  const { x, y, width, height } = convertFigmaTransformProps(nc)
  return { x, y, width, height }
}

function minimumSizeDimension(size: NodeChange['minSize'], axis: 'x' | 'y'): number | null {
  const value = size?.value?.[axis]
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

function maximumSizeDimension(size: NodeChange['maxSize'], axis: 'x' | 'y'): number | null {
  const value = size?.value?.[axis]
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function targetAspectRatio(nc: NodeChange): SceneNode['targetAspectRatio'] {
  const value = nc.targetAspectRatio?.value
  if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return null
  return { x: value.x, y: value.y }
}

function mapTextAutoResize(nc: NodeChange): TextAutoResize {
  return (nc.textAutoResize ?? 'NONE') as TextAutoResize
}

export function recordAspectRatio(nc: NodeChange): number | null {
  const type = mapNodeType(nc.type)
  if (type === 'DOCUMENT' || type === 'VARIABLE' || isGroupRecord(nc)) {
    return null
  }
  return enforcedAspectRatio({
    type,
    targetAspectRatio: targetAspectRatio(nc),
    textAutoResize: mapTextAutoResize(nc)
  })
}

export function convertStackSizing(
  nc: NodeChange
): Pick<SceneNode, 'layoutMode' | 'primaryAxisSizing' | 'counterAxisSizing'> {
  const layoutMode = mapStackMode(nc.stackMode)
  // A grid that leaves it out hugs too (desktop 126, live).
  const primaryAxisSizing =
    nc.stackPrimarySizing === undefined && (layoutMode !== 'NONE' || nc.stackMode === 'GRID')
      ? 'HUG'
      : mapStackSizing(nc.stackPrimarySizing)
  return { layoutMode, primaryAxisSizing, counterAxisSizing: mapStackSizing(nc.stackCounterSizing) }
}

function convertLayoutProps(
  nc: NodeChange
): Pick<
  SceneNode,
  | 'layoutMode'
  | 'itemSpacing'
  | 'paddingTop'
  | 'paddingBottom'
  | 'paddingLeft'
  | 'paddingRight'
  | 'primaryAxisSizing'
  | 'counterAxisSizing'
  | 'primaryAxisAlign'
  | 'counterAxisAlign'
  | 'layoutWrap'
  | 'counterAxisSpacing'
  | 'layoutPositioning'
  | 'layoutGrow'
  | 'layoutAlignSelf'
  | 'counterAxisAlignContent'
  | 'itemReverseZIndex'
  | 'strokesIncludedInLayout'
  | 'shrinksPastPadding'
  | 'layoutDirection'
> &
  Partial<Pick<SceneNode, 'derivedLayout'>> {
  const { layoutMode, primaryAxisSizing, counterAxisSizing } = convertStackSizing(nc)
  const derivedLayout = visibleContainerDerivedLayout(
    nc,
    layoutMode,
    primaryAxisSizing,
    counterAxisSizing
  )

  return {
    layoutMode,
    itemSpacing: nc.stackSpacing ?? 0,
    ...convertLayoutPadding(nc),
    primaryAxisSizing,
    counterAxisSizing,
    primaryAxisAlign: mapStackJustify(nc.stackPrimaryAlignItems ?? nc.stackJustify),
    counterAxisAlign: mapStackCounterAlign(nc.stackCounterAlignItems ?? nc.stackCounterAlign),
    layoutWrap: nc.stackWrap === 'WRAP' ? 'WRAP' : 'NO_WRAP',
    // Figma saves NaN while the space between wrapped lines follows the item spacing.
    counterAxisSpacing: Number.isNaN(nc.stackCounterSpacing) ? null : (nc.stackCounterSpacing ?? 0),
    layoutPositioning: nc.stackPositioning === 'ABSOLUTE' ? 'ABSOLUTE' : 'AUTO',
    layoutGrow: nc.stackChildPrimaryGrow ?? 0,
    layoutAlignSelf: mapAlignSelf(nc.stackChildAlignSelf),
    counterAxisAlignContent:
      nc.stackCounterAlignContent === 'SPACE_BETWEEN' ? 'SPACE_BETWEEN' : 'AUTO',
    itemReverseZIndex: nc.stackReverseZIndex ?? false,
    strokesIncludedInLayout: nc.bordersTakeSpace ?? false,
    shrinksPastPadding: shrinksPastPaddingAt(nc.stackLayoutVersion, layoutMode),
    layoutDirection:
      readNodeChangePluginData(nc, OPEN_PENCIL_PLUGIN_DATA.layoutDirection) ?? 'AUTO',
    ...(derivedLayout ? { derivedLayout } : {})
  }
}

function getVectorStrokeCap(nc: NodeChange): StrokeCap {
  // Per-vertex caps stay on the vector network; promoting one to the node
  // cap would put a head on both ends of a one-ended arrow.
  return (nc.strokeCap ?? 'NONE') as StrokeCap
}

function getVectorStrokeJoin(nc: NodeChange, vectorNetwork: VectorNetwork | null): StrokeJoin {
  return (nc.strokeJoin ??
    vectorNetwork?.vertices.find((v) => v.strokeJoin)?.strokeJoin ??
    'MITER') as StrokeJoin
}

function sharedStyleType(value: string | undefined): SharedStyleType | null {
  if (value === 'FILL' || value === 'TEXT' || value === 'EFFECT' || value === 'GRID') return value
  return null
}

/**
 * A file's guides as Figma reads them: one without an alignment is dropped, and one without a
 * color is transparent (Figma desktop, live, pasting records that lost either field).
 */
function convertLayoutGrids(value: unknown): LayoutGrid[] {
  if (!Array.isArray(value)) return []
  return structuredClone(value as LayoutGrid[])
    .filter(hasLayoutGridAlignment)
    .map((grid) => ({ ...grid, color: grid.color ?? { ...TRANSPARENT } }))
}

function convertTextPathData(nc: NodeChange, blobs: Uint8Array[]): SceneNode['textPathData'] {
  if (nc.type !== 'TEXT_PATH') return null
  const vectorData = nc.vectorData as
    | {
        vectorNetworkBlob?: number
        normalizedSize?: Vector
        styleOverrideTable?: StyleOverride[]
      }
    | undefined
  const blobIndex = vectorData?.vectorNetworkBlob
  const normalizedSize = vectorData?.normalizedSize
  if (
    typeof blobIndex !== 'number' ||
    !normalizedSize ||
    normalizedSize.x <= 0 ||
    normalizedSize.y <= 0
  ) {
    return null
  }
  const blob = blobs[blobIndex]
  const textPathStart = nc.textPathStart as { tValue?: number; forward?: boolean } | undefined
  try {
    return {
      network: decodeVectorNetworkBlob(blob, vectorData.styleOverrideTable),
      normalizedSize: { x: normalizedSize.x, y: normalizedSize.y },
      tValue: textPathStart?.tValue ?? 0,
      forward: textPathStart?.forward ?? true,
      startSegment: textPathStartSegment(blob)
    }
  } catch {
    return null
  }
}

function convertVectorAndStrokeProps(nc: NodeChange, blobs: Uint8Array[]) {
  const vectorNetwork = resolveVectorNetwork(nc, blobs)
  const strokeCap = getVectorStrokeCap(nc)
  const strokeJoin = getVectorStrokeJoin(nc, vectorNetwork)
  const fillGeometry = alignGeometryWindingRules(
    resolveGeometryPaths(nc.fillGeometry, blobs),
    vectorNetwork
  )
  return {
    vectorNetwork,
    fillGeometry,
    strokeGeometry: resolveGeometryPaths(nc.strokeGeometry, blobs),
    arcData: mapArcData(nc.arcData as Partial<ArcData> | undefined),
    strokeCap,
    strokeJoin,
    dashPattern: nc.dashPattern ?? [],
    borderTopWeight: (nc.borderTopWeight ?? 0) as number,
    borderRightWeight: (nc.borderRightWeight ?? 0) as number,
    borderBottomWeight: (nc.borderBottomWeight ?? 0) as number,
    borderLeftWeight: (nc.borderLeftWeight ?? 0) as number,
    independentStrokeWeights: (nc.borderStrokeWeightsIndependent ?? false) as boolean,
    strokeMiterLimit: (nc.miterLimit ?? DEFAULT_STROKE_MITER_LIMIT) as number
  }
}

function resolveNodeType(nc: NodeChange): NodeType | 'DOCUMENT' | 'VARIABLE' {
  const nodeType = mapNodeType(nc.type)
  if (
    (nodeType === 'FRAME' && isComponentSetRecord(nc)) ||
    readNodeChangePluginData(nc, OPEN_PENCIL_PLUGIN_DATA.nodeType) === 'COMPONENT_SET'
  ) {
    return 'COMPONENT_SET'
  }
  // A spec or a code instance is written as a frame marked as one, its sublayers as the
  // frame's children.
  if (nodeType === 'FRAME') {
    const marked = readNodeChangePluginData(nc, OPEN_PENCIL_PLUGIN_DATA.nodeType)
    if (marked && GENERATED_FRAMES_WRITTEN_AS_FRAMES.has(marked)) return marked
  }
  if (isFrameStoredGroup(nc)) {
    return 'GROUP'
  }
  return nodeType
}

// Figma saves a plain group as a FRAME with resizeToFit; a hugging auto-layout frame has a stackMode.
function isFrameStoredGroup(nc: NodeChange): boolean {
  return (
    mapNodeType(nc.type) === 'FRAME' &&
    nc.resizeToFit === true &&
    (nc.stackMode === undefined || nc.stackMode === 'NONE')
  )
}

function isGroupRecord(nc: NodeChange): boolean {
  return mapNodeType(nc.type) === 'GROUP' || isFrameStoredGroup(nc)
}

/** Fields whose saved NaN means something: wrapped lines spaced as the items are. */
const MEANINGFUL_NAN_FIELDS: ReadonlySet<string> = new Set(['stackCounterSpacing'])

/**
 * The record with each other top-level NaN or Infinity left out, so the layer takes the field's
 * default. OpenPencil 0.16 saved NaN stroke weights, and one non-finite size or position hides a
 * whole page from the renderer's spatial index. Nested values keep theirs: Figma saves Infinity
 * for an axis without a maximum size.
 */
function withFiniteNumbers(nc: NodeChange): NodeChange {
  const dropped = (value: unknown, key: string) =>
    typeof value === 'number' &&
    !Number.isFinite(value) &&
    !(Number.isNaN(value) && MEANINGFUL_NAN_FIELDS.has(key))
  // Nearly every record is finite, so look before copying: this runs once per layer.
  const fields: Readonly<Record<string, unknown>> = nc
  if (!Object.keys(fields).some((key) => dropped(fields[key], key))) return nc
  return omitBy(nc, dropped)
}

/** Where a main component kept for its instances sat, as layer IDs. */
function deletedFrom(nc: NodeChange): string[] {
  return (nc.ancestorPathBeforeDeletion ?? []).map(guidToString)
}

/** A node change as scene node properties, with the kind of node it makes. */
export type NodeChangeProps = Partial<SceneNode> & { nodeType: NodeType | 'DOCUMENT' | 'VARIABLE' }

export function nodeChangeToProps(
  record: NodeChange,
  blobs: Uint8Array[],
  metadata: 'source' | 'occurrence' = 'source'
): NodeChangeProps {
  const { nodeType, props } = nodeChangeToLayer(record, blobs, metadata)
  return Object.assign(props, { nodeType })
}

/**
 * Graph creation takes the type separately, so it need not copy every field to remove it. A layer's
 * cell names tracks of `parentGrid`, the grid its parent's record saves; `grid` is the layer's own.
 */
export function nodeChangeToLayer(
  record: NodeChange,
  blobs: Uint8Array[],
  metadata: 'source' | 'occurrence' = 'source',
  parentGrid?: SavedGrid
) {
  const nc = withFiniteNumbers(record)
  const grid = savedGrid(nc)
  const nodeType = resolveNodeType(nc)

  const vectorAndStrokeProps = convertVectorAndStrokeProps(nc, blobs)
  const textPathData = convertTextPathData(nc, blobs)

  const props: Partial<SceneNode> = {
    name: nc.name ?? nodeType,
    source:
      metadata === 'source' ? extractSourceMetadata(nc, blobs) : extractOccurrenceMetadata(nc),
    ...convertFigmaTransformProps(nc),
    opacity: nc.opacity ?? 1,
    visible: nc.visible ?? true,
    locked: nc.locked ?? false,
    internalOnly: nc.internalOnly === true || sharedStyleType(nc.styleType) !== null,
    deletedFrom: deletedFrom(nc),
    blendMode: (nc.blendMode as Fill['blendMode']) ?? 'PASS_THROUGH',
    booleanOperation: mapBooleanOperation(nc),
    fills: convertFills(recordFillPaints(nc)),
    strokes: convertStrokes(
      nc.strokePaints,
      nc.strokeWeight,
      nc.strokeAlign,
      vectorAndStrokeProps.strokeCap,
      vectorAndStrokeProps.strokeJoin,
      nc.dashPattern ?? []
    ),
    strokeWeight: nc.strokeWeight ?? DEFAULT_STROKE_WEIGHT,
    strokeAlign: convertStrokeAlign(nc.strokeAlign),
    effects: convertEffects(nc.effects),
    layoutGrids: convertLayoutGrids(nc.layoutGrids),
    guides: importCanvasGuides(nc.guides),
    fillStyleId: styleRefId(nc.styleIdForFill),
    strokeStyleId: styleRefId(nc.styleIdForStrokeFill),
    textStyleId: styleRefId(nc.styleIdForText),
    effectStyleId: styleRefId(nc.styleIdForEffect),
    gridStyleId: styleRefId(nc.styleIdForGrid),
    sharedStyleType: sharedStyleType(nc.styleType),
    ...convertCornerProps(nc),
    ...convertPolygonProps(nc),
    ...convertTextProps(nc, blobs),
    ...convertShapeWithTextProps(nc),
    horizontalConstraint: mapConstraint(nc.horizontalConstraint),
    verticalConstraint: mapConstraint(nc.verticalConstraint),
    ...convertLayoutProps(nc),
    ...gridLayoutProps(nc, grid),
    ...gridCellProps(nc, parentGrid),
    ...vectorAndStrokeProps,
    minWidth: minimumSizeDimension(nc.minSize, 'x'),
    maxWidth: maximumSizeDimension(nc.maxSize, 'x'),
    minHeight: minimumSizeDimension(nc.minSize, 'y'),
    maxHeight: maximumSizeDimension(nc.maxSize, 'y'),
    targetAspectRatio: targetAspectRatio(nc),
    isMask: nc.mask ?? false,
    // A .fig file stores a vector mask as OUTLINE.
    maskType: (nc.maskType === 'OUTLINE' ? 'VECTOR' : (nc.maskType ?? 'ALPHA')) as
      | 'ALPHA'
      | 'VECTOR'
      | 'LUMINANCE',
    maskIsOutline: nc.maskIsOutline ?? false,
    expanded: true,
    autoRename: (nc.autoRename ?? true) as boolean,
    boundVariables: extractBoundVariables(nc),
    variableAssignmentScales: numericVariableAssignmentScales(),
    variableBindingScales: sourceVariableBindingScales(nc),
    variableModes: extractVariableModes(nc),
    exportSettings: extractExportSettings(nc),
    status: extractNodeStatus(nc),
    ...extractRelativeSizes(nc),
    interactions: extractInteractions(nc),
    slide: extractSlideSettings(nc),
    timeline: motionTimelineOf(nc),
    pluginData: extractPluginData(nc),
    librarySource: extractLibrarySource(nc),
    libraryLayerId: extractLibraryLayerId(nc),
    pluginRelaunchData: extractPluginRelaunchData(nc),
    clipsContent: nc.frameMaskDisabled === false && nc.resizeToFit !== true,
    componentId: extractSymbolId(nc),
    componentPropertyDefinitions: nodeType === 'INSTANCE' ? [] : extractComponentPropertyDefs(nc),
    componentPropertyReferences: extractComponentPropertyRefs(nc),
    componentPropertyAssignments: extractComponentPropertyAssignments(nc),
    componentPropertyValues: extractComponentPropertyValues(nc),
    ...extractComponentMetadata(nc)
  }

  // See path/text-layout.ts — expand the layout box before node creation so
  // clipsContent parents don't shave overflowing path lettering at first paint.
  expandPathTextLayoutBox(nodeType, props, textPathData)
  // A saved OpenPencil doc carries the true textPathBox (reflow may have
  // scaled it); the expand-time reconstruction is only right for pristine
  // Figma exports. Plugin box is in pre-expansion local coords — expand's
  // shift is textPathBox.x/y by construction, so re-home it.
  const pluginBox = extractTextPathBox(nc)
  if (pluginBox && props.textPathBox) {
    props.textPathBox = {
      x: pluginBox.x + props.textPathBox.x,
      y: pluginBox.y + props.textPathBox.y,
      width: pluginBox.width,
      height: pluginBox.height
    }
  }
  return { nodeType, props, grid }
}

const COMPONENT_PROP_TYPE_MAP: Record<string, ComponentPropertyType> = {
  VARIANT: 'VARIANT',
  TEXT: 'TEXT',
  BOOL: 'BOOLEAN',
  BOOLEAN: 'BOOLEAN',
  INSTANCE_SWAP: 'INSTANCE_SWAP',
  SLOT: 'SLOT'
}

function componentPropValueToString(value: unknown): string {
  if (!value || typeof value !== 'object') return ''
  const propValue = value as {
    boolValue?: boolean
    textValue?: string | { characters?: string }
    guidValue?: GUID
  }
  if (typeof propValue.boolValue === 'boolean') return String(propValue.boolValue)
  if (typeof propValue.textValue === 'string') return propValue.textValue
  if (propValue.textValue && typeof propValue.textValue === 'object') {
    return propValue.textValue.characters ?? ''
  }
  return propValue.guidValue ? guidToString(propValue.guidValue) : ''
}

interface RawComponentPropDef {
  id?: GUID
  name?: string
  type?: string
  initialValue?: unknown
  description?: string
  preferredValues?: {
    stringValues?: string[]
    instanceSwapValues?: Array<{ key?: string }>
  }
  slotPropConfig?: {
    stretchChildOnInsert?: boolean
    displayByDefault?: boolean
    minChildren?: number
    maxChildren?: number
    allowPreferredValuesOnly?: boolean
  }
}

function slotSettings(config: NonNullable<RawComponentPropDef['slotPropConfig']>): SlotSettings {
  const settings: SlotSettings = {
    allowPreferredValuesOnly: config.allowPreferredValuesOnly ?? false,
    displayEmptyByDefault: config.displayByDefault ?? false,
    stretchChildOnInsert: config.stretchChildOnInsert ?? false
  }
  if (config.minChildren !== undefined) settings.minChildren = config.minChildren
  if (config.maxChildren !== undefined) settings.maxChildren = config.maxChildren
  return settings
}

interface RawComponentPropRef {
  defID?: GUID
  componentPropNodeField?: string | number
  isDeleted?: boolean
}

interface RawComponentPropValue {
  boolValue?: boolean
  textValue?: string | { characters?: string }
  guidValue?: GUID
}

interface RawComponentPropAssignment {
  defID?: GUID
  value?: RawComponentPropValue
  varValue?: {
    value?: {
      boolValue?: boolean
      textValue?: string
      textDataValue?: { characters?: string }
      symbolIdValue?: { guid?: GUID }
    }
  }
}

interface RawSymbolData {
  symbolOverrides?: unknown[]
  uniformScaleFactor?: number
}

function extractComponentPropertyDefs(nc: NodeChange): ComponentPropertyDefinition[] {
  const defs = nc.componentPropDefs as RawComponentPropDef[] | undefined
  if (!defs?.length) return []
  const result: ComponentPropertyDefinition[] = []
  for (const def of defs) {
    if (!def.id || !def.name) continue
    const propType = COMPONENT_PROP_TYPE_MAP[def.type ?? ''] ?? 'VARIANT'
    // A set saved without its values keeps their order apart, which Figma reads them in.
    const valueOrder = nc.stateGroupPropertyValueOrders?.find(
      (order) => order.property === def.name
    )?.values
    const definition: ComponentPropertyDefinition = {
      id: guidToString(def.id),
      name: def.name,
      type: propType,
      defaultValue: componentPropValueToString(def.initialValue),
      variantOptions:
        propType === 'VARIANT' ? (def.preferredValues?.stringValues ?? valueOrder) : undefined,
      preferredValues:
        propType === 'INSTANCE_SWAP' || propType === 'SLOT'
          ? def.preferredValues?.instanceSwapValues
              ?.map((value) => value.key)
              .filter((value): value is string => value !== undefined)
          : undefined
    }
    if (def.description) definition.description = def.description
    if (propType === 'SLOT' && def.slotPropConfig)
      definition.slotSettings = slotSettings(def.slotPropConfig)
    result.push(definition)
  }
  return result
}

function extractComponentPropertyRefs(nc: NodeChange): ComponentPropertyReference[] {
  const refs = nc.componentPropRefs as RawComponentPropRef[] | undefined
  if (!refs?.length) return []
  const fieldMap: Record<string, ComponentPropertyReference['field'] | undefined> = {
    '0': 'VISIBLE',
    '1': 'TEXT',
    '2': 'INSTANCE_SWAP',
    '4': 'SLOT_CONTENT',
    VISIBLE: 'VISIBLE',
    TEXT_DATA: 'TEXT',
    OVERRIDDEN_SYMBOL_ID: 'INSTANCE_SWAP',
    SLOT_CONTENT_ID: 'SLOT_CONTENT'
  }
  return refs.flatMap((ref) => {
    const field = fieldMap[String(ref.componentPropNodeField)]
    return ref.defID && field && !ref.isDeleted
      ? [{ propertyId: guidToString(ref.defID), field }]
      : []
  })
}

function componentPropertyAssignmentValue(assignment: RawComponentPropAssignment): string {
  if (
    assignment.value &&
    (assignment.value.boolValue !== undefined ||
      assignment.value.textValue !== undefined ||
      assignment.value.guidValue !== undefined)
  ) {
    return componentPropValueToString(assignment.value)
  }
  const variableValue = assignment.varValue?.value
  if (variableValue?.symbolIdValue?.guid) return guidToString(variableValue.symbolIdValue.guid)
  if (variableValue?.boolValue !== undefined) return String(variableValue.boolValue)
  if (variableValue?.textValue !== undefined) return variableValue.textValue
  return variableValue?.textDataValue?.characters ?? ''
}

function extractComponentPropertyAssignments(nc: NodeChange): Record<string, string> {
  const assignments = nc.componentPropAssignments as RawComponentPropAssignment[] | undefined
  if (!assignments?.length) return {}
  return Object.fromEntries(
    assignments.flatMap((assignment) =>
      assignment.defID
        ? [[guidToString(assignment.defID), componentPropertyAssignmentValue(assignment)]]
        : []
    )
  )
}

export function extractVariantPropSpecs(nc: NodeChange): VariantPropSpec[] {
  const specs = nc.variantPropSpecs as Array<{ propDefId?: GUID; value?: string }> | undefined
  if (!specs?.length) return []
  return specs
    .filter((spec): spec is { propDefId: GUID; value?: string } => !!spec.propDefId)
    .map((spec) => ({ propDefId: guidToString(spec.propDefId), value: spec.value ?? '' }))
}

function extractComponentPropertyValues(nc: NodeChange): Record<string, string> {
  const specs = extractVariantPropSpecs(nc)
  const defs = new Map(extractComponentPropertyDefs(nc).map((def) => [def.id, def.name]))
  if (specs.length > 0 && defs.size > 0) {
    const values: Record<string, string> = {}
    for (const spec of specs) values[defs.get(spec.propDefId) ?? spec.propDefId] = spec.value
    return values
  }

  const name = nc.name
  if (!name?.includes('=')) return {}
  return parseVariantName(name)
}

type ComponentMetadataProps = Pick<
  SceneNode,
  | 'componentKey'
  | 'sourceLibraryKey'
  | 'publishId'
  | 'overrideKey'
  | 'sharedSymbolVersion'
  | 'publishedVersion'
  | 'isPublishable'
  | 'isSymbolPublishable'
  | 'isExposedInstance'
  | 'symbolDescription'
  | 'symbolLinks'
  | 'variantPropSpecs'
>

/** Null for a missing GUID and for the unset GUID, which many layers share and names none. */
function guidToStringOrNull(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null
  const guid = value as Partial<GUID>
  if (typeof guid.sessionID !== 'number' || typeof guid.localID !== 'number') return null
  const parsed = { sessionID: guid.sessionID, localID: guid.localID }
  return isUnsetGuid(parsed) ? null : guidToString(parsed)
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function stringOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function booleanOrFalse(value: unknown): boolean {
  return typeof value === 'boolean' ? value : false
}

function extractComponentMetadata(nc: NodeChange): ComponentMetadataProps {
  const symbolLinks = (nc.symbolLinks as Array<Partial<SymbolLink>> | undefined) ?? []
  return {
    componentKey: stringOrNull(nc.componentKey),
    sourceLibraryKey: stringOrNull(nc.sourceLibraryKey),
    publishId: guidToStringOrNull(nc.publishID),
    overrideKey: guidToStringOrNull(nc.overrideKey),
    sharedSymbolVersion: stringOrNull(nc.sharedSymbolVersion),
    publishedVersion: stringOrNull(nc.publishedVersion),
    isPublishable: booleanOrFalse(nc.isPublishable),
    isSymbolPublishable: booleanOrFalse(nc.isSymbolPublishable),
    isExposedInstance: booleanOrFalse(nc.propsAreBubbled),
    symbolDescription: stringOrEmpty(nc.symbolDescription),
    symbolLinks: symbolLinks
      .filter((link): link is SymbolLink => typeof link.uri === 'string')
      .map((link) => ({
        uri: link.uri,
        displayName: link.displayName,
        displayText: link.displayText
      })),
    variantPropSpecs: extractVariantPropSpecs(nc)
  }
}

/**
 * Whether a record is a component set: typed as one, or a frame that defines a variant property
 * or that OpenPencil marked one.
 */
export function isComponentSetRecord(nc: NodeChange): boolean {
  if (mapNodeType(nc.type) === 'COMPONENT_SET') return true
  const defs = nc.componentPropDefs as Array<{ type?: string }> | undefined
  return (
    !!defs?.some((d) => d.type === 'VARIANT') ||
    readNodeChangePluginData(nc, OPEN_PENCIL_PLUGIN_DATA.nodeType) === 'COMPONENT_SET'
  )
}

function extractFigmaLayoutMetadata(nc: NodeChange): SceneNode['source']['fig']['layout'] {
  return {
    stackMode: nc.stackMode,
    stackSpacing: nc.stackSpacing,
    stackPadding: nc.stackPadding,
    stackPaddingRight: nc.stackPaddingRight,
    stackPaddingBottom: nc.stackPaddingBottom,
    stackCounterAlign: nc.stackCounterAlign,
    stackJustify: nc.stackJustify,
    stackCounterAlignItems: nc.stackCounterAlignItems,
    stackCounterAlignContent: nc.stackCounterAlignContent,
    stackPrimaryAlignItems: nc.stackPrimaryAlignItems,
    stackPrimarySizing: nc.stackPrimarySizing,
    stackCounterSizing: nc.stackCounterSizing,
    stackVerticalPadding: nc.stackVerticalPadding,
    stackHorizontalPadding: nc.stackHorizontalPadding,
    stackWrap: nc.stackWrap,
    stackPositioning: nc.stackPositioning,
    stackChildPrimaryGrow: nc.stackChildPrimaryGrow,
    stackChildAlignSelf: nc.stackChildAlignSelf,
    stackCounterSpacing: nc.stackCounterSpacing,
    bordersTakeSpace: nc.bordersTakeSpace,
    stackReverseZIndex: nc.stackReverseZIndex
  }
}

function extractOccurrenceMetadata(nc: NodeChange): SceneNode['source'] {
  const source = createDefaultSourceMetadata()
  source.fig.layout = extractFigmaLayoutMetadata(nc)
  return source
}

function extractSourceMetadata(nc: NodeChange, blobs: Uint8Array[]): SceneNode['source'] {
  return {
    format: 'fig',
    id: nc.guid ? guidToString(nc.guid) : null,
    orderKey: nc.parentIndex?.position ?? null,
    editedFields: [],
    fig: {
      ...extractFigmaRawGeometry(nc, blobs),
      ...extractFigmaSymbolMetadata(nc, blobs),
      // The reader fills these in once it knows which slots the instance's layers show.
      hiddenSlotAssignments: [],
      layout: extractFigmaLayoutMetadata(nc)
    }
  }
}

export function sortChildren(
  children: string[],
  parentNc: NodeChange,
  nodeMap: Map<string, NodeChange>
): void {
  // Always sort by parentIndex.position first (canonical tree order)
  const stackMode = parentNc.stackMode as string | undefined
  const isHorizontal = stackMode === 'HORIZONTAL'
  const isVertical = stackMode === 'VERTICAL'

  children.sort((a, b) => {
    const aPos = nodeMap.get(a)?.parentIndex?.position ?? ''
    const bPos = nodeMap.get(b)?.parentIndex?.position ?? ''
    // Primary sort: parentIndex.position (exact tree order)
    if (aPos < bPos) return -1
    if (aPos > bPos) return 1

    // Tiebreaker for auto-layout: sort by transform position
    if (isHorizontal || isVertical) {
      const axis = isHorizontal ? 'm02' : 'm12'
      const aT = nodeMap.get(a)?.transform?.[axis] ?? 0
      const bT = nodeMap.get(b)?.transform?.[axis] ?? 0
      if (aT !== bT) return aT - bT
    }

    return 0
  })
}

export const FIGMA_RAW_NODE_FIELD_KEYS = [
  'styleIdForFill',
  'styleIdForStrokeFill',
  'styleIdForText',
  'styleIdForEffect',
  'styleIdForGrid',
  'styleType',
  'componentPropAssignments',
  'backgroundPaints',
  'layoutGrids',
  'exportSettings',
  'componentPropDefs',
  'componentPropRefs',
  'variantPropSpecs',
  'stateGroupPropertyValueOrders',
  'isStateGroup',
  'version',
  'sourceLibraryKey',
  'userFacingVersion',
  'description',
  'key',
  'sortPosition',
  'detachedSymbolId',
  'documentColorProfile',
  'variableConsumptionMap',
  'variableModeBySetMap',
  'parameterConsumptionMap',
  'editInfo',
  'backgroundColor',
  'blendMode',
  'pageType',
  'isPageDivider',
  'guides',
  'handoffStatusMap',
  'annotationCategories',
  'miterLimit',
  'mask',
  'maskType',
  'maskIsOutline',
  'strokeWeight',
  'strokeJoin',
  'borderStrokeWeightsIndependent',
  'borderTopWeight',
  'borderRightWeight',
  'borderBottomWeight',
  'borderLeftWeight',
  'minSize',
  'maxSize',
  'gridRows',
  'gridColumns',
  'gridRowGap',
  'gridColumnGap',
  'gridRowAnchor',
  'gridColumnAnchor',
  'gridRowSpan',
  'gridColumnSpan',
  'gridColumnsSizing',
  'gridRowsSizing',
  'gridChildVerticalAlign',
  'gridChildHorizontalAlign',
  'gridAutoTracks',
  'gridReflowEnabled',
  'textAutoResize',
  'textAlignHorizontal',
  'textAlignVertical',
  'textData',
  'lineHeight',
  'fontName',
  'fontSize',
  'letterSpacing',
  'textTracking',
  'fontVersion',
  'emojiImageSet',
  'textUserLayoutVersion',
  'textExplicitLayoutVersion',
  'fontVariations',
  'detachOpticalSizeFromFontSize',
  'fontVariantCommonLigatures',
  'fontVariantContextualLigatures',
  'toggledOnOTFeatures',
  'toggledOffOTFeatures',
  'leadingTrim',
  'textDecorationFillPaints',
  'textUnderlineOffset',
  'textDecorationThickness',
  'textDecorationStyle',
  'semanticWeight',
  'semanticItalic',
  'maxLines',
  'textPathStart',
  'derivedTextData',
  'fillPaints',
  'strokePaints',
  'effects',
  'sectionStatusInfo',
  'prototypeStartNodeID',
  'prototypeInteractions',
  'prototypeStartingPoint',
  'prototypeDevice',
  'prototypeBackgroundColor',
  'overlayPositionType',
  'overlayRelativePosition',
  'overlayBackgroundInteraction',
  'overlayBackgroundAppearance',
  'scrollDirection',
  'scrollBehavior',
  'transitionInfo',
  'codeSyntax',
  'lockMode',
  'slideThemeMap',
  'objectAnimations',
  'animationPresets',
  'slideSpeakerNotes',
  'codeObjectType',
  'customToolArtifactRef',
  'isSoftDeleted',
  'brushType',
  'scatterStrokeSettings',
  'vectorOperationVersion',
  'vectorData',
  'fillGeometry',
  'strokeGeometry'
] as const satisfies readonly (keyof NodeChange)[]

function extractFigmaRawGeometry(
  nc: NodeChange,
  blobs: Uint8Array[]
): Pick<SceneNode['source']['fig'], 'rawSize' | 'rawTransform' | 'rawNodeFields'> {
  const rawNodeFields: Record<string, unknown> = {}
  for (const key of FIGMA_RAW_NODE_FIELD_KEYS) {
    const value = nc[key]
    if (value !== undefined) rawNodeFields[key] = preserveFigmaPayloadBlobs(value, blobs)
  }
  return {
    rawSize: nc.size ? { ...nc.size } : null,
    rawTransform: nc.transform ? { ...nc.transform } : null,
    rawNodeFields
  }
}

function extractFigmaSymbolMetadata(
  nc: NodeChange,
  blobs: Uint8Array[]
): Pick<
  SceneNode['source']['fig'],
  | 'symbolOverrides'
  | 'componentPropAssignments'
  | 'derivedSymbolData'
  | 'derivedSymbolDataLayoutVersion'
  | 'uniformScaleFactor'
> {
  const sd = nc.symbolData as RawSymbolData | undefined
  return {
    symbolOverrides: preserveFigmaPayloadBlobs(sd?.symbolOverrides ?? [], blobs) as unknown[],
    componentPropAssignments: preserveFigmaPayloadBlobs(
      nc.componentPropAssignments ?? [],
      blobs
    ) as unknown[],
    derivedSymbolData: preserveFigmaPayloadBlobs(nc.derivedSymbolData ?? [], blobs) as unknown[],
    derivedSymbolDataLayoutVersion:
      typeof nc.derivedSymbolDataLayoutVersion === 'number'
        ? nc.derivedSymbolDataLayoutVersion
        : null,
    uniformScaleFactor: typeof sd?.uniformScaleFactor === 'number' ? sd.uniformScaleFactor : null
  }
}

function extractSymbolId(nc: NodeChange): string | null {
  const sd = nc.symbolData as { symbolID?: GUID } | undefined
  if (!sd?.symbolID) return null
  return guidToString(sd.symbolID)
}
