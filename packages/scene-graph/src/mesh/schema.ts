import * as v from 'valibot'

import { colorSchema } from '../color/schema'
import { finiteNumberSchema, vectorSchema } from '../primitives/schema'

/** The fewest points a mesh has across or down. */
export const MESH_GRID_MIN = 2
/** The most points across or down the grid control offers. */
export const MESH_GRID_MAX = 8
/**
 * The most points across or down a mesh read from a file may have: imported meshes keep their
 * size past `MESH_GRID_MAX`, up to this bound on what a file can make the renderer draw.
 */
export const MESH_GRID_LIMIT = 32

/**
 * A point of a mesh gradient: where it sits in the layer, from (0, 0) at the top left to (1, 1)
 * at the bottom right, and its Bézier handles as offsets from it in the same units. A missing
 * handle is automatic (`meshHandle`).
 */
export const meshPointSchema = v.object({
  position: vectorSchema,
  left: v.optional(vectorSchema),
  right: v.optional(vectorSchema),
  top: v.optional(vectorSchema),
  bottom: v.optional(vectorSchema)
})

export type MeshPoint = v.InferOutput<typeof meshPointSchema>

/** A side of a mesh point, which names the handle towards the neighbour on that side. */
export type MeshSide = 'left' | 'right' | 'top' | 'bottom'

const gridSizeSchema = v.pipe(
  finiteNumberSchema,
  v.integer(),
  v.minValue(MESH_GRID_MIN),
  v.maxValue(MESH_GRID_LIMIT)
)

/**
 * A grid of `columns` × `rows` points, row by row from the top left, each with a colour. Cells
 * are Coons patches of their Bézier edges, and colours blend across a cell in smoothstep steps,
 * as pen.dev draws its `mesh_gradient`.
 */
export const meshGradientSchema = v.pipe(
  v.object({
    columns: gridSizeSchema,
    rows: gridSizeSchema,
    points: v.array(meshPointSchema),
    colors: v.array(colorSchema)
  }),
  v.check(
    (mesh) =>
      mesh.points.length === mesh.columns * mesh.rows &&
      mesh.colors.length === mesh.columns * mesh.rows,
    'A mesh has one point and one colour for each of its columns × rows'
  )
)

export type MeshGradient = v.InferOutput<typeof meshGradientSchema>

/**
 * A paint that draws a mesh gradient. The paint itself is an image fill of the mesh's still
 * frame (`paints/stills`), which `.fig` files and Figma show; this entry says which image it is,
 * the mesh, and the layer size and mesh the frame was drawn for, missing until it is drawn.
 */
export const meshPaintSchema = v.object({
  image: v.pipe(v.string(), v.nonEmpty()),
  mesh: meshGradientSchema,
  frame: v.optional(
    v.object({
      width: v.pipe(finiteNumberSchema, v.minValue(0)),
      height: v.pipe(finiteNumberSchema, v.minValue(0)),
      /** The mesh's key (`stillContentKey`) when the frame was drawn. */
      key: v.pipe(v.string(), v.nonEmpty())
    })
  )
})

export type MeshPaint = v.InferOutput<typeof meshPaintSchema>
