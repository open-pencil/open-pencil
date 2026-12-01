import type { Color, Vector } from '../primitives'
import type { MeshGradient, MeshPoint, MeshSide } from './schema'

/**
 * How a mesh gradient is drawn, as pen.dev draws its `mesh_gradient` (measured against its
 * exports): each cell is a Coons patch of its four cubic Bézier edges, and its corner colours
 * blend in smoothstep steps along both axes, so a colour changes slowest at the points. Colours
 * blend as stored, in the document's colour space.
 */

export const MESH_SIDES = ['left', 'right', 'top', 'bottom'] as const satisfies readonly MeshSide[]

const SIDE_STEP: Record<MeshSide, Vector> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 }
}

const OPPOSITE: Record<MeshSide, MeshSide> = {
  left: 'right',
  right: 'left',
  top: 'bottom',
  bottom: 'top'
}

/** The handle on the other side of the point along the same axis. */
export function oppositeMeshSide(side: MeshSide): MeshSide {
  return OPPOSITE[side]
}

/** Where the point at `column`, `row` is in `points`. */
export function meshIndex(mesh: Pick<MeshGradient, 'columns'>, column: number, row: number) {
  return row * mesh.columns + column
}

/** The column and row of the point at `index`. */
export function meshCell(mesh: Pick<MeshGradient, 'columns'>, index: number) {
  return { column: index % mesh.columns, row: Math.floor(index / mesh.columns) }
}

/**
 * The handle a point has towards a side when none is set: a quarter of the default spacing of
 * the grid, whatever the point's position, as pen.dev chooses.
 */
export function meshAutoHandle(mesh: Pick<MeshGradient, 'columns' | 'rows'>, side: MeshSide) {
  const step = SIDE_STEP[side]
  return { x: step.x / (4 * (mesh.columns - 1)), y: step.y / (4 * (mesh.rows - 1)) }
}

/** The handle of the point at `index` towards `side`, as an offset from the point. */
export function meshHandle(mesh: MeshGradient, index: number, side: MeshSide): Vector {
  return mesh.points[index][side] ?? meshAutoHandle(mesh, side)
}

/** The sides of the point at `index` that have a neighbour, and so a handle. */
export function meshPointSides(mesh: Pick<MeshGradient, 'columns' | 'rows'>, index: number) {
  const { column, row } = meshCell(mesh, index)
  return MESH_SIDES.filter((side) => {
    if (side === 'left') return column > 0
    if (side === 'right') return column < mesh.columns - 1
    if (side === 'top') return row > 0
    return row < mesh.rows - 1
  })
}

function cubic(p0: Vector, p1: Vector, p2: Vector, p3: Vector, t: number): Vector {
  const s = 1 - t
  const a = s * s * s
  const b = 3 * t * s * s
  const c = 3 * t * t * s
  const d = t * t * t
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y
  }
}

function plus(a: Vector, b: Vector): Vector {
  return { x: a.x + b.x, y: a.y + b.y }
}

/** The edge from point `from` to point `to`, leaving `from` towards `side`, at `t`. */
function edgeAt(mesh: MeshGradient, from: number, to: number, side: MeshSide, t: number) {
  const a = mesh.points[from].position
  const b = mesh.points[to].position
  return cubic(
    a,
    plus(a, meshHandle(mesh, from, side)),
    plus(b, meshHandle(mesh, to, OPPOSITE[side])),
    b,
    t
  )
}

/** The four corner points of the cell whose top left point is at `column`, `row`. */
function corners(mesh: MeshGradient, column: number, row: number) {
  const topLeft = meshIndex(mesh, column, row)
  return {
    topLeft,
    topRight: topLeft + 1,
    bottomLeft: topLeft + mesh.columns,
    bottomRight: topLeft + mesh.columns + 1
  }
}

/** Where (`u`, `v`) of the cell at `column`, `row` lands in the layer, from 0 to 1 across it. */
export function meshCellPoint(
  mesh: MeshGradient,
  column: number,
  row: number,
  u: number,
  v: number
): Vector {
  const c = corners(mesh, column, row)
  const top = edgeAt(mesh, c.topLeft, c.topRight, 'right', u)
  const bottom = edgeAt(mesh, c.bottomLeft, c.bottomRight, 'right', u)
  const left = edgeAt(mesh, c.topLeft, c.bottomLeft, 'bottom', v)
  const right = edgeAt(mesh, c.topRight, c.bottomRight, 'bottom', v)
  const p00 = mesh.points[c.topLeft].position
  const p10 = mesh.points[c.topRight].position
  const p01 = mesh.points[c.bottomLeft].position
  const p11 = mesh.points[c.bottomRight].position
  const bilinear = (key: 'x' | 'y') =>
    (1 - u) * (1 - v) * p00[key] +
    u * (1 - v) * p10[key] +
    (1 - u) * v * p01[key] +
    u * v * p11[key]
  const coons = (key: 'x' | 'y') =>
    (1 - v) * top[key] + v * bottom[key] + (1 - u) * left[key] + u * right[key] - bilinear(key)
  return { x: coons('x'), y: coons('y') }
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t)
}

/** The colour at (`u`, `v`) of the cell at `column`, `row`. */
export function meshCellColor(
  mesh: MeshGradient,
  column: number,
  row: number,
  u: number,
  v: number
): Color {
  const c = corners(mesh, column, row)
  const su = smoothstep(u)
  const sv = smoothstep(v)
  const mix = (key: keyof Color) => {
    const top = mesh.colors[c.topLeft][key] * (1 - su) + mesh.colors[c.topRight][key] * su
    const bottom = mesh.colors[c.bottomLeft][key] * (1 - su) + mesh.colors[c.bottomRight][key] * su
    return top * (1 - sv) + bottom * sv
  }
  return { r: mix('r'), g: mix('g'), b: mix('b'), a: mix('a') }
}

/** Triangles that draw a mesh, in the layer's unit square, with a colour per vertex. */
export interface MeshTessellation {
  /** x, y per vertex. */
  positions: Float32Array
  /** r, g, b, a per vertex. */
  colors: Float32Array
  /** Three vertices per triangle. */
  indices: number[]
}

/** The most vertices a tessellation holds, so indices fit 16 bits. */
const MAX_VERTICES = 65_535

/**
 * The mesh as triangles, each cell split into `steps` × `steps` quads; fewer when the mesh is too
 * large to fit 16-bit indices.
 */
export function tessellateMesh(mesh: MeshGradient, steps: number): MeshTessellation {
  const cells = (mesh.columns - 1) * (mesh.rows - 1)
  const n = Math.max(
    1,
    Math.min(Math.round(steps), Math.floor(Math.sqrt(MAX_VERTICES / cells)) - 1)
  )
  const side = n + 1
  const positions = new Float32Array(cells * side * side * 2)
  const colors = new Float32Array(cells * side * side * 4)
  const indices: number[] = []
  let vertex = 0
  for (let row = 0; row < mesh.rows - 1; row++) {
    for (let column = 0; column < mesh.columns - 1; column++) {
      const first = vertex
      for (let j = 0; j <= n; j++) {
        for (let i = 0; i <= n; i++) {
          const point = meshCellPoint(mesh, column, row, i / n, j / n)
          const color = meshCellColor(mesh, column, row, i / n, j / n)
          positions.set([point.x, point.y], vertex * 2)
          colors.set([color.r, color.g, color.b, color.a], vertex * 4)
          vertex++
        }
      }
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const a = first + j * side + i
          indices.push(a, a + 1, a + side, a + 1, a + side + 1, a + side)
        }
      }
    }
  }
  return { positions, colors, indices }
}

/** A mesh of straight, evenly spaced points with automatic handles, coloured by `colorAt`. */
export function uniformMesh(
  columns: number,
  rows: number,
  colorAt: (column: number, row: number) => Color
): MeshGradient {
  const points: MeshPoint[] = []
  const colors: Color[] = []
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      points.push({ position: { x: column / (columns - 1), y: row / (rows - 1) } })
      colors.push(colorAt(column, row))
    }
  }
  return { columns, rows, points, colors }
}

/** Whether every point sits where a uniform grid puts it, with automatic handles. */
function isUniform(mesh: MeshGradient): boolean {
  return mesh.points.every((point, index) => {
    const { column, row } = meshCell(mesh, index)
    return (
      MESH_SIDES.every((side) => point[side] === undefined) &&
      Math.abs(point.position.x - column / (mesh.columns - 1)) < 1e-9 &&
      Math.abs(point.position.y - row / (mesh.rows - 1)) < 1e-9
    )
  })
}

/** The cell and the place in it at `s` points along an axis of `count` points. */
function locate(s: number, count: number, leaning: 'before' | 'after') {
  const last = count - 2
  let cell = Math.min(Math.floor(s), last)
  if (leaning === 'before' && cell > 0 && s - cell < 1e-9) cell--
  return { cell, t: s - cell }
}

/** How fast the surface moves along an axis at (`u`, `v`) of a cell, per unit of the axis. */
function surfaceSlope(
  mesh: MeshGradient,
  column: number,
  row: number,
  u: number,
  v: number,
  axis: 'u' | 'v'
): Vector {
  const h = 1e-4
  const at = (d: number) =>
    axis === 'u'
      ? meshCellPoint(mesh, column, row, Math.min(1, Math.max(0, u + d)), v)
      : meshCellPoint(mesh, column, row, u, Math.min(1, Math.max(0, v + d)))
  const lo = Math.max(0, (axis === 'u' ? u : v) - h)
  const hi = Math.min(1, (axis === 'u' ? u : v) + h)
  const base = axis === 'u' ? u : v
  const a = at(lo - base)
  const b = at(hi - base)
  return { x: (b.x - a.x) / (hi - lo), y: (b.y - a.y) / (hi - lo) }
}

/**
 * The mesh with `columns` × `rows` points that draws as `mesh` does: each new point sits on the
 * surface, takes the colour drawn there, and has handles along the surface, so bends survive.
 * Growing a grid keeps its look; shrinking it averages detail away. A uniform mesh stays uniform.
 */
export function resampleMesh(mesh: MeshGradient, columns: number, rows: number): MeshGradient {
  if (columns === mesh.columns && rows === mesh.rows) return structuredClone(mesh)
  const stepU = (mesh.columns - 1) / (columns - 1)
  const stepV = (mesh.rows - 1) / (rows - 1)
  const colorAt = (column: number, row: number) => {
    const u = locate(column * stepU, mesh.columns, 'after')
    const v = locate(row * stepV, mesh.rows, 'after')
    return meshCellColor(mesh, u.cell, v.cell, u.t, v.t)
  }
  if (isUniform(mesh)) return uniformMesh(columns, rows, colorAt)

  const resampled = uniformMesh(columns, rows, colorAt)
  resampled.points = resampled.points.map((_, index) => {
    const { column, row } = meshCell(resampled, index)
    const s = column * stepU
    const t = row * stepV
    const u = locate(s, mesh.columns, 'after')
    const v = locate(t, mesh.rows, 'after')
    const point: MeshPoint = { position: meshCellPoint(mesh, u.cell, v.cell, u.t, v.t) }
    const handle = (side: MeshSide): Vector => {
      const horizontal = side === 'left' || side === 'right'
      const leaning = side === 'left' || side === 'top' ? 'before' : 'after'
      const cu = horizontal ? locate(s, mesh.columns, leaning) : u
      const cv = horizontal ? v : locate(t, mesh.rows, leaning)
      const slope = surfaceSlope(mesh, cu.cell, cv.cell, cu.t, cv.t, horizontal ? 'u' : 'v')
      const length = ((horizontal ? stepU : stepV) / 3) * (leaning === 'before' ? -1 : 1)
      return { x: slope.x * length, y: slope.y * length }
    }
    for (const side of meshPointSides(resampled, index)) {
      const value = handle(side)
      const auto = meshAutoHandle(resampled, side)
      if (Math.abs(value.x - auto.x) > 1e-6 || Math.abs(value.y - auto.y) > 1e-6) {
        point[side] = value
      }
    }
    return constrainMeshPoint(resampled, index, point)
  })
  return resampled
}

/**
 * `point` as the point at `index` may be: one on an edge of the layer stays on it, and its handles
 * along that edge stay on it too, so the mesh always covers the whole layer. Corners stay put.
 */
export function constrainMeshPoint(
  mesh: Pick<MeshGradient, 'columns' | 'rows'>,
  index: number,
  point: MeshPoint
): MeshPoint {
  const { column, row } = meshCell(mesh, index)
  const onLeft = column === 0
  const onRight = column === mesh.columns - 1
  const onTop = row === 0
  const onBottom = row === mesh.rows - 1
  /** A coordinate inside the layer, pinned to the edge the point lies on, if any. */
  const pin = (value: number, start: boolean, end: boolean) => {
    if (start) return 0
    if (end) return 1
    return Math.min(1, Math.max(0, value))
  }
  const position = {
    x: pin(point.position.x, onLeft, onRight),
    y: pin(point.position.y, onTop, onBottom)
  }
  const constrained: MeshPoint = { position }
  for (const side of MESH_SIDES) {
    const handle = point[side]
    if (!handle) continue
    const alongVerticalEdge = (onLeft || onRight) && (side === 'top' || side === 'bottom')
    const alongHorizontalEdge = (onTop || onBottom) && (side === 'left' || side === 'right')
    constrained[side] = {
      x: alongVerticalEdge ? 0 : handle.x,
      y: alongHorizontalEdge ? 0 : handle.y
    }
  }
  return constrained
}

function withPoint(mesh: MeshGradient, index: number, point: MeshPoint): MeshGradient {
  return {
    ...mesh,
    points: mesh.points.map((existing, at) =>
      at === index ? constrainMeshPoint(mesh, index, point) : existing
    )
  }
}

/** `mesh` with point `index` at `position`, kept on its edge as `constrainMeshPoint` keeps it. */
export function withMeshPointAt(mesh: MeshGradient, index: number, position: Vector): MeshGradient {
  return withPoint(mesh, index, { ...mesh.points[index], position })
}

/**
 * `mesh` with the handle of point `index` towards `side` at `offset`. With `mirror`, the handle on
 * the other side turns to point the opposite way and keeps its own length, as a smooth point's
 * handles do in vector editing.
 */
export function withMeshHandle(
  mesh: MeshGradient,
  index: number,
  side: MeshSide,
  offset: Vector,
  mirror: boolean
): MeshGradient {
  const point: MeshPoint = { ...mesh.points[index], [side]: offset }
  const opposite = OPPOSITE[side]
  const length = Math.hypot(offset.x, offset.y)
  if (mirror && length > 1e-9 && meshPointSides(mesh, index).includes(opposite)) {
    const current = meshHandle(mesh, index, opposite)
    const keep = Math.hypot(current.x, current.y) / length
    point[opposite] = { x: -offset.x * keep, y: -offset.y * keep }
  }
  return withPoint(mesh, index, point)
}

/** `mesh` with point `index` coloured `color`. */
export function withMeshColor(mesh: MeshGradient, index: number, color: Color): MeshGradient {
  return { ...mesh, colors: mesh.colors.map((existing, at) => (at === index ? color : existing)) }
}

/** `mesh` with point `index` back where a uniform grid puts it, keeping its handles. */
export function withMeshPositionReset(mesh: MeshGradient, index: number): MeshGradient {
  const { column, row } = meshCell(mesh, index)
  return withMeshPointAt(mesh, index, {
    x: column / (mesh.columns - 1),
    y: row / (mesh.rows - 1)
  })
}

/** `mesh` with point `index`'s handles back to automatic. */
export function withMeshCurveReset(mesh: MeshGradient, index: number): MeshGradient {
  return withPoint(mesh, index, { position: mesh.points[index].position })
}

/** Where the handle of point `index` towards `side` ends, in the layer's unit square. */
export function meshHandleEnd(mesh: MeshGradient, index: number, side: MeshSide): Vector {
  return plus(mesh.points[index].position, meshHandle(mesh, index, side))
}

/** Colours a new mesh starts with, corner to corner: warm at the bottom left, cool at the top right. */
const DEFAULT_MESH_COLORS: Color[][] = [
  [
    { r: 0.98, g: 0.56, b: 0.45, a: 1 },
    { r: 0.61, g: 0.36, b: 0.9, a: 1 },
    { r: 0.3, g: 0.79, b: 0.94, a: 1 }
  ],
  [
    { r: 0.98, g: 0.56, b: 0.45, a: 1 },
    { r: 0.98, g: 0.56, b: 0.45, a: 1 },
    { r: 0.61, g: 0.36, b: 0.9, a: 1 }
  ],
  [
    { r: 0.98, g: 0.88, b: 0.5, a: 1 },
    { r: 0.98, g: 0.56, b: 0.45, a: 1 },
    { r: 0.61, g: 0.36, b: 0.9, a: 1 }
  ]
]

/** The mesh a paint becomes when switched to a mesh gradient: 3 × 3, uniform. */
export function defaultMeshGradient(): MeshGradient {
  return uniformMesh(3, 3, (column, row) => DEFAULT_MESH_COLORS[row][column])
}
