import * as v from 'valibot'

import type { ColorProfile, Fill, GradientTransform, SceneNode } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import { withMeshPaints, type MeshGradient, type MeshPaint } from '@open-pencil/scene-graph/mesh'
import { paintTransformSchema } from '@open-pencil/scene-graph/paints'
import type { Color } from '@open-pencil/scene-graph/primitives'
import {
  withShaderPaints,
  type ShaderPaint,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'

export function isColor(value: unknown): value is Color {
  return (
    value !== null &&
    typeof value === 'object' &&
    'r' in value &&
    'g' in value &&
    'b' in value &&
    'a' in value
  )
}

function isFill(value: unknown): value is Fill {
  return (
    value !== null &&
    typeof value === 'object' &&
    'type' in value &&
    'color' in value &&
    'visible' in value
  )
}

/** A paint as props write it: a colour string, a colour, or a paint from a helper. */
export function isFillValue(value: unknown): value is string | Color | Fill {
  return typeof value === 'string' || isColor(value) || isFill(value)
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

export function fillFromValue(value: string | Color | Fill, profile: ColorProfile): Fill {
  if (!isFill(value)) return colorToFill(value, profile)
  const fill = structuredClone(value)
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
export function setFills(
  values: (string | Color | Fill)[],
  o: Partial<SceneNode>,
  profile: ColorProfile
): void {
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
  if (shaders.length > 0)
    o.pluginData = withShaderPaints({ pluginData: o.pluginData ?? [] }, fills, shaders)
  if (meshes.length > 0)
    o.pluginData = withMeshPaints({ pluginData: o.pluginData ?? [] }, fills, meshes)
}
