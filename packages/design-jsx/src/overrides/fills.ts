import * as v from 'valibot'

import type { ColorProfile, Fill, GradientTransform, SceneNode } from '@open-pencil/scene-graph'
import { colorToFill, normalizeColor, parseColor } from '@open-pencil/scene-graph/color'
import { withMeshPaints, type MeshGradient, type MeshPaint } from '@open-pencil/scene-graph/mesh'
import { paintTransformSchema } from '@open-pencil/scene-graph/paints'
import type { Color } from '@open-pencil/scene-graph/primitives'
import type { ShaderPaint, ShaderPreset } from '@open-pencil/scene-graph/shaders'

import { withLayerShaders } from './shaders'

type RGB = Omit<Color, 'a'>

function isRGB(value: unknown): value is RGB {
  return value !== null && typeof value === 'object' && 'r' in value && 'g' in value && 'b' in value
}

export function isColor(value: unknown): value is Color {
  return isRGB(value) && 'a' in value
}

/**
 * A colour as a paint written as an object gives its own and its gradient stops': a string, or
 * channels whose alpha is 1 unless given, as Figma writes a solid paint's.
 */
type ColorValue = string | RGB | Color

function isColorValue(value: unknown): value is ColorValue {
  return typeof value === 'string' || isRGB(value)
}

/** A paint written as an object, as a helper returns it or with its colours as strings. */
export interface PaintValue extends Omit<Fill, 'color' | 'opacity' | 'gradientStops'> {
  color: ColorValue
  /** Defaults to the colour's alpha. */
  opacity?: number
  gradientStops?: { position: number; color: ColorValue }[]
}

function isStop(value: unknown): boolean {
  return (
    value !== null && typeof value === 'object' && 'color' in value && isColorValue(value.color)
  )
}

function isPaint(value: unknown): value is PaintValue {
  if (value === null || typeof value !== 'object') return false
  if (!('type' in value && 'color' in value && 'visible' in value)) return false
  if (!isColorValue(value.color)) return false
  const stops = 'gradientStops' in value ? value.gradientStops : undefined
  return stops === undefined || (Array.isArray(stops) && stops.every(isStop))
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
  const fill: Fill = { ...paint, color, opacity: paint.opacity ?? color.a }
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
