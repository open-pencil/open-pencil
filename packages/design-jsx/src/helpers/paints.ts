import * as v from 'valibot'

import type {
  BlendMode,
  Fill,
  FillType,
  GradientStop,
  GradientTransform
} from '@open-pencil/scene-graph'
import { colorToFill, parseColor } from '@open-pencil/scene-graph/color'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import {
  IDENTITY_GRADIENT_TRANSFORM,
  type GradientTransformRows
} from '@open-pencil/scene-graph/gradient'
import {
  createMeshPaint,
  meshGradientSchema,
  MESH_GRID_LIMIT,
  MESH_GRID_MIN,
  uniformMesh,
  type MeshPoint
} from '@open-pencil/scene-graph/mesh'
import { paintTransformSchema } from '@open-pencil/scene-graph/paints'
import type { Color } from '@open-pencil/scene-graph/primitives'
import {
  createShaderPaint,
  shaderPresetSchema,
  type ShaderComponent,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'

import { type MeshFill, type ShaderFill } from '../overrides/fills'
import { parseScriptInput } from '../schema'

export type PaintColor = string | Color
export type PaintStop = readonly [PaintColor, number] | { color: PaintColor; position: number }

export interface SolidPaintOptions {
  opacity?: number
  visible?: boolean
  blendMode?: BlendMode
}

export interface GradientPaintOptions extends SolidPaintOptions {
  /** Figma's `gradientTransform`, as its plugin API's rows or as the matrix fields. */
  transform?: GradientTransformRows | GradientTransform
}

const colorSchema = v.union([
  v.string(),
  v.object({ r: v.number(), g: v.number(), b: v.number(), a: v.number() })
])
const stopsSchema = v.array(
  v.union(
    [v.tuple([colorSchema, v.number()]), v.object({ color: colorSchema, position: v.number() })],
    (issue) => `Expected [color, position] or { color, position } but received ${issue.received}`
  )
)

const GRADIENT_HELPERS = {
  GRADIENT_LINEAR: 'linearGradient',
  GRADIENT_RADIAL: 'radialGradient',
  GRADIENT_ANGULAR: 'angularGradient',
  GRADIENT_DIAMOND: 'diamondGradient'
} as const

type GradientType = keyof typeof GRADIENT_HELPERS

/**
 * Scripts call the helpers with whatever they guess, so a wrong call says what it expects
 * and what was wrong, as Valibot describes it.
 */
function parseStops(type: GradientType, stops: unknown): PaintStop[] {
  return parseScriptInput(
    `${GRADIENT_HELPERS[type]}() expects an array of stops, such as [['#3b82f6', 0], ['#8b5cf6', 1]]`,
    stopsSchema,
    stops
  )
}

function parseTransform(type: GradientType, transform: unknown): GradientTransform {
  return parseScriptInput(
    `${GRADIENT_HELPERS[type]}() expects a transform as Figma's [[a, b, c], [d, e, f]], such as [[0, 1, 0], [-1, 0, 1]], or { m00, m01, m02, m10, m11, m12 }`,
    paintTransformSchema,
    transform
  )
}

function toColor(color: PaintColor): Color {
  return typeof color === 'string' ? parseColor(color) : color
}

function toStop(stop: PaintStop): GradientStop {
  if ('color' in stop) {
    return { color: toColor(stop.color), position: stop.position }
  }
  return { color: toColor(stop[0]), position: stop[1] }
}

export function solid(color: PaintColor, options: SolidPaintOptions = {}): Fill {
  const fill = colorToFill(color)
  return {
    ...fill,
    opacity: options.opacity ?? fill.opacity,
    visible: options.visible ?? true,
    blendMode: options.blendMode
  }
}

export function gradient(
  type: Extract<FillType, GradientType>,
  stops: PaintStop[],
  options: GradientPaintOptions = {}
): Fill {
  return {
    type,
    color: { ...TRANSPARENT },
    opacity: options.opacity ?? 1,
    visible: options.visible ?? true,
    blendMode: options.blendMode,
    gradientStops: parseStops(type, stops).map(toStop),
    gradientTransform:
      options.transform === undefined
        ? { ...IDENTITY_GRADIENT_TRANSFORM }
        : parseTransform(type, options.transform)
  }
}

const shaderInputSchema = v.union(
  [
    shaderPresetSchema,
    v.pipe(
      v.array(v.unknown()),
      v.transform((components) => ({ components })),
      shaderPresetSchema
    )
  ],
  (issue) =>
    `Expected a preset { components: [...] } or an array of effects but received ${issue.received}`
)

/** A shader's preset as `helper` takes it: a preset, or just its effects. */
export function shaderPresetInput(
  helper: string,
  preset: ShaderPreset | ShaderComponent[]
): ShaderPreset {
  return parseScriptInput(
    `${helper}() expects a preset such as { components: [{ type: 'Aurora' }] } or an array of effects`,
    shaderInputSchema,
    preset
  )
}

/**
 * A paint that draws a shader from the `shaders` library: a preset as shaders.com exports it, or
 * just its effects, such as `shader([{ type: 'Aurora' }])`.
 */
export function shader(
  preset: ShaderPreset | ShaderComponent[],
  options: SolidPaintOptions = {}
): ShaderFill {
  const parsed = shaderPresetInput('shader', preset)
  const { paint } = createShaderPaint(parsed)
  return {
    ...paint,
    opacity: options.opacity ?? 1,
    visible: options.visible ?? true,
    blendMode: options.blendMode,
    shader: parsed
  }
}

/** A point of a mesh in the layer's unit square, or an offset of a handle from its point. */
export type MeshVector = readonly [number, number]

export interface MeshInput {
  columns: number
  rows: number
  /** A colour per point, row by row from the top left. */
  colors: PaintColor[]
  /**
   * Where each point sits, row by row; a uniform grid when left out. A point is its position, or
   * its position with handles towards its neighbours; a missing handle is automatic.
   */
  points?: (
    | MeshVector
    | {
        position: MeshVector
        left?: MeshVector
        right?: MeshVector
        top?: MeshVector
        bottom?: MeshVector
      }
  )[]
}

const meshVectorSchema = v.pipe(
  v.tuple([v.number(), v.number()]),
  v.transform(([x, y]) => ({ x, y }))
)

const meshPointInputSchema = v.union([
  v.pipe(
    meshVectorSchema,
    v.transform((position): MeshPoint => ({ position }))
  ),
  v.object({
    position: meshVectorSchema,
    left: v.optional(meshVectorSchema),
    right: v.optional(meshVectorSchema),
    top: v.optional(meshVectorSchema),
    bottom: v.optional(meshVectorSchema)
  })
])

const meshSizeSchema = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(MESH_GRID_MIN),
  v.maxValue(MESH_GRID_LIMIT)
)

// The grid's size and counts are checked before an even grid is built for missing points, so a
// huge or mismatched grid is refused rather than allocated.
const meshInputSchema = v.pipe(
  v.object({
    columns: meshSizeSchema,
    rows: meshSizeSchema,
    colors: v.array(colorSchema),
    points: v.optional(v.array(meshPointInputSchema))
  }),
  v.check(
    ({ columns, rows, colors, points }) =>
      colors.length === columns * rows && (points === undefined || points.length === colors.length),
    'Expected a colour, and a point if points are given, for each of columns × rows'
  ),
  v.transform(({ columns, rows, colors, points }) => {
    const parsed = colors.map(toColor)
    if (points) return { columns, rows, colors: parsed, points }
    return uniformMesh(columns, rows, (column, row) => parsed[row * columns + column])
  }),
  meshGradientSchema
)

/**
 * A paint that draws a mesh gradient: a grid of points, each with a colour, such as
 * `mesh({ columns: 2, rows: 2, colors: ['#f97316', '#8b5cf6', '#facc15', '#06b6d4'] })`.
 */
export function mesh(input: MeshInput, options: SolidPaintOptions = {}): MeshFill {
  const parsed = parseScriptInput(
    "mesh() expects { columns, rows, colors } with a colour per point, such as { columns: 2, rows: 2, colors: ['#f97316', '#8b5cf6', '#facc15', '#06b6d4'] }",
    meshInputSchema,
    input
  )
  const { paint } = createMeshPaint(parsed)
  return {
    ...paint,
    opacity: options.opacity ?? 1,
    visible: options.visible ?? true,
    blendMode: options.blendMode,
    mesh: parsed
  }
}

export function linearGradient(stops: PaintStop[], options?: GradientPaintOptions): Fill {
  return gradient('GRADIENT_LINEAR', stops, options)
}

export function radialGradient(stops: PaintStop[], options?: GradientPaintOptions): Fill {
  return gradient('GRADIENT_RADIAL', stops, options)
}

export function angularGradient(stops: PaintStop[], options?: GradientPaintOptions): Fill {
  return gradient('GRADIENT_ANGULAR', stops, options)
}

export function diamondGradient(stops: PaintStop[], options?: GradientPaintOptions): Fill {
  return gradient('GRADIENT_DIAMOND', stops, options)
}

export type { MeshFill, ShaderFill }
