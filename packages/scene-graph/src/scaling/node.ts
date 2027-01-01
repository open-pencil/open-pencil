import { mapValues, omitBy, pick } from 'es-toolkit/object'

import { cloneVectorNetwork, copyDerivedGlyphs, scaleGeometryPaths } from '../copy'
import { scaledShapeTracks } from '../motion/shape'
import type { Vector } from '../primitives'
import { pixelLength, scaledTextLength } from '../text/lengths'
import { followsPath } from '../text/path'
import { scaledScene3d, scaledTransform3d, scaledTransformOrigin } from '../transform3d'
import {
  type ConnectorEndpoint,
  type Effect,
  type Fill,
  type GridTrack,
  type LayoutGrid,
  type SceneNode,
  type Stroke,
  type StyleRun,
  type TextLength,
  type TextParagraphStyle
} from '../types'
import { transformVectorNetwork } from '../vector-network'
import { scaledAtFloat32 } from './precision'

function scaledOptional(value: number | null, scale: number): number | null {
  return value == null ? null : value * scale
}

/**
 * A decoration length at `scale`, at double precision as `.fig` claims scale theirs: only pixels
 * scale, since a percent follows the font size, and null is Auto.
 */
function scaledDecorationLength(length: TextLength | null, scale: number): TextLength | null {
  return length?.unit === 'PIXELS' ? pixelLength(length.value * scale) : length
}

function scaledEffects(effects: readonly Effect[], scale: number): Effect[] {
  return effects.map((effect) => ({
    ...structuredClone(effect),
    offset: { x: effect.offset.x * scale, y: effect.offset.y * scale },
    radius: effect.radius * scale,
    spread: effect.spread * scale,
    ...(effect.progressive
      ? {
          progressive: {
            ...structuredClone(effect.progressive),
            startRadius: effect.progressive.startRadius * scale
          }
        }
      : {})
  }))
}

function scaledPaints<Paint extends Fill>(paints: readonly Paint[], scale: number): Paint[] {
  return paints.map((fill) => ({
    ...structuredClone(fill),
    scale: fill.scale == null ? undefined : fill.scale * scale,
    spacing: fill.spacing == null ? undefined : fill.spacing * scale,
    patternSpacing: fill.patternSpacing
      ? { x: fill.patternSpacing.x * scale, y: fill.patternSpacing.y * scale }
      : undefined,
    noiseSize: fill.noiseSize
      ? { x: fill.noiseSize.x * scale, y: fill.noiseSize.y * scale }
      : undefined
  }))
}

/** A stroke is a paint plus its geometry, so its paint scales as a fill does. */
function scaledStrokes(strokes: readonly Stroke[], scale: number): Stroke[] {
  return scaledPaints(strokes, scale).map((stroke) => ({
    ...stroke,
    weight: stroke.weight * scale,
    dashPattern: stroke.dashPattern?.map((value) => value * scale)
  }))
}

const TEXT_STYLE_LENGTH_FIELDS = [
  'fontSize',
  'lineHeight',
  'letterSpacing',
  'paragraphSpacing',
  'paragraphIndent',
  'listSpacing'
] as const satisfies readonly (keyof SceneNode)[]

/** The lengths a range of characters sets for itself, which scale as the text's own do. */
const RUN_LENGTH_FIELDS = [
  'fontSize',
  'lineHeight',
  'letterSpacing'
] as const satisfies readonly (keyof StyleRun['style'])[]

/** Decoration lengths a range sets for itself: null is Auto, and undefined follows the text. */
const RUN_DECORATION_FIELDS = [
  'textDecorationThickness',
  'textUnderlineOffset'
] as const satisfies readonly (keyof StyleRun['style'])[]

const TEXT_STYLE_LENGTHS: ReadonlySet<string> = new Set(TEXT_STYLE_LENGTH_FIELDS)

export function isTextStyleLength(field: string): boolean {
  return TEXT_STYLE_LENGTHS.has(field)
}

function isTextLength(value: unknown): value is TextLength {
  return typeof value === 'object' && value !== null && 'unit' in value && 'value' in value
}

function lengthAtScale(value: unknown, scale: number): unknown {
  if (typeof value === 'number') {
    return scaledAtFloat32(value, scale)
  }
  return isTextLength(value) ? scaledTextLength(value, scale) : value
}

export function scaledTextStyleLengths<Values extends object>(
  values: Values,
  scale: number
): Values {
  return textStyleLengthsThrough(values, [scale])
}

/** `values`' text lengths taken through nested instances' scales, innermost first. */
export function textStyleLengthsThrough<Values extends object>(
  values: Values,
  factors: readonly number[]
): Values {
  const scaled = { ...values }
  for (const [field, value] of Object.entries(values)) {
    if (isTextStyleLength(field)) {
      Object.assign(scaled, { [field]: factors.reduce(lengthAtScale, value) })
    }
  }
  return scaled
}

function scaledStyleRuns(styleRuns: readonly StyleRun[], scale: number): StyleRun[] {
  return styleRuns.map((run) => ({
    ...structuredClone(run),
    style: {
      ...structuredClone(run.style),
      ...scaledTextStyleLengths(pick(run.style, RUN_LENGTH_FIELDS), scale),
      ...mapValues(
        omitBy(pick(run.style, RUN_DECORATION_FIELDS), (length) => length === undefined),
        (length) => scaledDecorationLength(length ?? null, scale)
      )
    }
  }))
}

function scaledParagraphStyles(
  paragraphs: readonly TextParagraphStyle[],
  scale: number
): TextParagraphStyle[] {
  return paragraphs.map((style) => scaledTextStyleLengths(style, scale))
}

function scaledLayoutGrids(grids: readonly LayoutGrid[], scale: number): LayoutGrid[] {
  return grids.map((grid) => ({
    ...structuredClone(grid),
    offset: grid.offset == null ? undefined : grid.offset * scale,
    sectionSize: grid.sectionSize == null ? undefined : grid.sectionSize * scale,
    gutterSize: grid.gutterSize == null ? undefined : grid.gutterSize * scale
  }))
}

function scaledGridTracks(tracks: readonly GridTrack[], scale: number): GridTrack[] {
  return tracks.map((track) => ({
    ...track,
    value: track.sizing === 'FIXED' ? track.value * scale : track.value
  }))
}

function scaledKeyframeTracks(
  tracks: SceneNode['keyframeTracks'],
  scale: number
): SceneNode['keyframeTracks'] {
  const scaled = scaledShapeTracks(tracks, (network) =>
    transformVectorNetwork([scale, 0, 0, 0, scale, 0, 0, 0, 1], network)
  )
  return scaled ?? tracks
}

function scaledVectorNetwork(
  vectorNetwork: SceneNode['vectorNetwork'],
  scale: number
): SceneNode['vectorNetwork'] {
  if (!vectorNetwork) return null
  const network = cloneVectorNetwork(vectorNetwork)
  for (const vertex of network.vertices) {
    vertex.x *= scale
    vertex.y *= scale
  }
  for (const segment of network.segments) {
    segment.tangentStart.x *= scale
    segment.tangentStart.y *= scale
    segment.tangentEnd.x *= scale
    segment.tangentEnd.y *= scale
  }
  // A region's own paints scale as the layer's do.
  for (const region of network.regions) {
    if (region.fills) region.fills = scaledPaints(region.fills, scale)
  }
  return network
}

function scaledPathText(node: SceneNode, scale: number): Partial<SceneNode> {
  if (!node.textPathData && !followsPath(node)) {
    return {}
  }
  const box = node.textPathBox
  return {
    derivedTextGlyphs:
      copyDerivedGlyphs(node.derivedTextGlyphs)?.map((glyph) => ({
        ...glyph,
        x: glyph.x * scale,
        y: glyph.y * scale,
        fontSize: scaledAtFloat32(glyph.fontSize, scale),
        ...(glyph.advance === undefined ? {} : { advance: glyph.advance * scale })
      })) ?? null,
    textPathBox: box && {
      x: box.x * scale,
      y: box.y * scale,
      width: box.width * scale,
      height: box.height * scale
    }
  }
}

const times = (value: number, scale: number): number => value * scale

const scaledPoint = ({ x, y }: Vector, scale: number): Vector => ({ x: x * scale, y: y * scale })

/**
 * A connector's free end, whose point is in its parent's axes. An end on a layer is in that
 * layer's axes, which scale only when it does (`resolvedEnd`, `rescaledEnds`).
 */
function scaledEnd(end: ConnectorEndpoint | null, scale: number): ConnectorEndpoint | null {
  return end?.nodeId === null ? { ...end, position: scaledPoint(end.position, scale) } : end
}

/** A text length, in pixels or a percent of the font size, at `scale`. */
function textStyleLength<T extends number | TextLength | null>(value: T, scale: number): T {
  return lengthAtScale(value, scale) as T
}

type FieldScalers = {
  [K in keyof SceneNode]?: (value: SceneNode[K], scale: number) => SceneNode[K]
}

/**
 * How each field that holds a length scales, so one value moves between a layer's space and its
 * component's on its own. Fields absent here are dimensionless. Text on a path also scales its
 * glyphs and box, which depend on the whole layer (`scaledPathText`).
 */
const FIELD_SCALERS: FieldScalers = {
  width: times,
  height: times,
  minWidth: scaledOptional,
  maxWidth: scaledOptional,
  minHeight: scaledOptional,
  maxHeight: scaledOptional,
  cornerRadius: times,
  topLeftRadius: times,
  topRightRadius: times,
  bottomRightRadius: times,
  bottomLeftRadius: times,
  fontSize: textStyleLength,
  lineHeight: textStyleLength,
  letterSpacing: textStyleLength,
  paragraphSpacing: textStyleLength,
  paragraphIndent: textStyleLength,
  listSpacing: textStyleLength,
  textDecorationThickness: scaledDecorationLength,
  textUnderlineOffset: scaledDecorationLength,
  styleRuns: scaledStyleRuns,
  textParagraphs: scaledParagraphStyles,
  derivedTextHeight: scaledOptional,
  itemSpacing: times,
  counterAxisSpacing: scaledOptional,
  paddingTop: times,
  paddingRight: times,
  paddingBottom: times,
  paddingLeft: times,
  gridColumnGap: times,
  gridRowGap: times,
  gridTemplateColumns: scaledGridTracks,
  gridTemplateRows: scaledGridTracks,
  strokes: scaledStrokes,
  strokeWeight: times,
  dashPattern: (pattern, scale) => pattern.map((value) => value * scale),
  borderTopWeight: times,
  borderRightWeight: times,
  borderBottomWeight: times,
  borderLeftWeight: times,
  effects: scaledEffects,
  fills: scaledPaints,
  layoutGrids: scaledLayoutGrids,
  vectorNetwork: scaledVectorNetwork,
  // A path that changes shape keeps fitting the path it scales with.
  keyframeTracks: scaledKeyframeTracks,
  fillGeometry: (paths, scale) => scaleGeometryPaths(paths, scale, scale),
  strokeGeometry: (paths, scale) => scaleGeometryPaths(paths, scale, scale),
  shapeUserHeight: times,
  transform3d: scaledTransform3d,
  transformOrigin: scaledTransformOrigin,
  scene3d: scaledScene3d,
  connectorStart: scaledEnd,
  connectorEnd: scaledEnd,
  connectorControlPoints: (points, scale) =>
    points.map((point) => ({ ...point, position: scaledPoint(point.position, scale) })),
  connectorCurveHandles: (handles, scale) =>
    handles && [scaledPoint(handles[0], scale), scaledPoint(handles[1], scale)]
}

const SCALED_FIELDS = Object.keys(FIELD_SCALERS) as (keyof SceneNode)[]

function fieldScaler<K extends keyof SceneNode>(
  field: K
): ((value: SceneNode[K], scale: number) => SceneNode[K]) | undefined {
  return FIELD_SCALERS[field]
}

/** One field's value at `scale`; a dimensionless field, or a scale of 1, gives it back as it is. */
export function scaleFieldValue<K extends keyof SceneNode>(
  field: K,
  value: SceneNode[K],
  scale: number
): SceneNode[K] {
  const scaler = fieldScaler(field)
  return scaler && scale !== 1 ? scaler(value, scale) : value
}

export function scaleNodeChanges(
  node: SceneNode,
  scale: number,
  scalePosition: boolean
): Partial<SceneNode> {
  const changes: Partial<SceneNode> = {
    x: scalePosition ? node.x * scale : node.x,
    y: scalePosition ? node.y * scale : node.y
  }
  for (const field of SCALED_FIELDS)
    Reflect.set(changes, field, fieldScaler(field)?.(node[field], scale))
  return Object.assign(changes, scaledPathText(node, scale))
}
