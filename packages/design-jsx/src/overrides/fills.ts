import * as v from 'valibot'

import type { ColorProfile, Fill, GradientTransform, SceneNode } from '@open-pencil/scene-graph'
import {
  colorSchema,
  colorToFill,
  normalizeColor,
  parseColor,
  tryParseColor
} from '@open-pencil/scene-graph/color'
import { withMeshPaints, type MeshGradient, type MeshPaint } from '@open-pencil/scene-graph/mesh'
import {
  fillSchema,
  gradientStopSchema,
  paintTransformSchema,
  solidPaintColor
} from '@open-pencil/scene-graph/paints'
import type { Color } from '@open-pencil/scene-graph/primitives'
import type { ShaderPaint, ShaderPreset } from '@open-pencil/scene-graph/shaders'

import { withLayerShaders } from './shaders'

export function isColor(value: unknown): value is Color {
  return v.is(colorSchema, value)
}

/**
 * A colour as a paint written as an object gives its own and its gradient stops': a string, or
 * channels whose alpha is 1 unless given, as Figma writes a solid paint's.
 */
const colorValueSchema = v.union([
  v.pipe(
    v.string(),
    v.check((value) => tryParseColor(value) !== null)
  ),
  v.object({ ...colorSchema.entries, a: v.optional(colorSchema.entries.a) })
])

type ColorValue = v.InferOutput<typeof colorValueSchema>

/** What a paint written as an object must hold; its transforms are checked as they are read. */
const paintValueSchema = v.looseObject({
  type: fillSchema.entries.type,
  color: colorValueSchema,
  visible: v.boolean(),
  opacity: v.optional(fillSchema.entries.opacity),
  patternSpacing: fillSchema.entries.patternSpacing,
  noiseSize: fillSchema.entries.noiseSize,
  gradientStops: v.optional(
    v.array(v.object({ ...gradientStopSchema.entries, color: colorValueSchema }))
  )
})

/** A paint written as an object, as a helper returns it or with its colours as strings. */
export interface PaintValue extends Omit<Fill, 'color' | 'opacity' | 'gradientStops'> {
  color: ColorValue
  /** Defaults to a solid paint's alpha; other paints do not draw their colour, and default to 1. */
  opacity?: number
  gradientStops?: { position: number; color: ColorValue }[]
}

function isPaint(value: unknown): value is PaintValue {
  return v.is(paintValueSchema, value)
}

/** A fill as props write it: a colour string, a colour, or a paint. */
export type FillValue = string | Color | PaintValue

export function isFillValue(value: unknown): value is FillValue {
  return typeof value === 'string' || isColor(value) || isPaint(value)
}

const TRANSFORM_FIELDS = ['gradientTransform', 'imageTransform'] as const

/** Worded as `parseScriptInput` words it; that lives in `schema.ts`, which imports this module. */
function parseTransform(
  field: (typeof TRANSFORM_FIELDS)[number],
  value: unknown
): GradientTransform {
  const result = v.safeParse(paintTransformSchema, value)
  if (result.success) return result.output
  throw new Error(
    `A paint's ${field} expects Figma's [[a, b, c], [d, e, f]] or { m00, m01, m02, m10, m11, m12 }:\n${v.summarize(result.issues)}`
  )
}

export function fillFromValue(value: FillValue, profile: ColorProfile): Fill {
  if (!isPaint(value)) return colorToFill(value, profile)
  const { gradientStops, ...paint } = structuredClone(value)
  const read = (color: ColorValue) =>
    typeof color === 'string' ? parseColor(color, profile) : normalizeColor(color)
  const color = read(paint.color)
  const { opacity } = paint
  const fill: Fill =
    opacity === undefined && paint.type === 'SOLID'
      ? { ...paint, ...solidPaintColor(color) }
      : { ...paint, color, opacity: opacity ?? 1 }
  if (gradientStops)
    fill.gradientStops = gradientStops.map((stop) => ({ ...stop, color: read(stop.color) }))
  // A paint written as an object, as export writes an image, gives its transforms as Figma's rows.
  for (const field of TRANSFORM_FIELDS) {
    if (fill[field] !== undefined) fill[field] = parseTransform(field, fill[field])
  }
  return fill
}

/** A paint that draws a shader, carrying its preset until the layer it fills stores it. */
export interface ShaderFill extends Fill {
  shader: ShaderPreset
}

/** Whether a paint value came from {@link shader}. */
export function isShaderFill(value: Fill): value is ShaderFill {
  return 'shader' in value
}

/** A paint that draws a mesh gradient, carrying its mesh until the layer it fills stores it. */
export interface MeshFill extends Fill {
  mesh: MeshGradient
}

/** Whether a paint value came from {@link mesh}. */
export function isMeshFill(value: Fill): value is MeshFill {
  return 'mesh' in value
}

/**
 * Sets the layer's fills, moving each shader paint's preset and mesh paint's mesh into the
 * layer's plugin data, where those paints keep them.
 */
export function setFills(values: FillValue[], o: Partial<SceneNode>, profile: ColorProfile): void {
  const shaders: ShaderPaint[] = []
  const meshes: MeshPaint[] = []
  const fills = values.map((value) => {
    const fill = fillFromValue(value, profile)
    if (isMeshFill(fill)) {
      const { mesh, ...paint } = fill
      if (paint.imageHash) meshes.push({ image: paint.imageHash, mesh })
      return paint
    }
    if (!isShaderFill(fill)) return fill
    const { shader, ...paint } = fill
    if (paint.imageHash) shaders.push({ image: paint.imageHash, preset: shader })
    return paint
  })
  if (fills.length === 0) return
  o.fills = fills
  if (shaders.length > 0) o.pluginData = withLayerShaders(o, shaders)
  if (meshes.length > 0)
    o.pluginData = withMeshPaints({ pluginData: o.pluginData ?? [] }, fills, meshes)
}
