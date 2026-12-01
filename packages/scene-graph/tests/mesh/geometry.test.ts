import { describe, expect, test } from 'bun:test'

import {
  constrainMeshPoint,
  meshAutoHandle,
  meshCellColor,
  meshCellPoint,
  resampleMesh,
  tessellateMesh,
  uniformMesh,
  withMeshCurveReset,
  withMeshHandle,
  withMeshPointAt,
  withMeshPositionReset,
  type MeshGradient,
  type MeshPoint
} from '@open-pencil/scene-graph/mesh'
import type { Color } from '@open-pencil/scene-graph/primitives'

const BLACK: Color = { r: 0, g: 0, b: 0, a: 1 }
const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 }
const GREY: Color = { r: 128 / 255, g: 128 / 255, b: 128 / 255, a: 1 }

/** A mesh two points tall whose columns are coloured `colors`, left to right. */
function strip(colors: Color[], points?: MeshPoint[]): MeshGradient {
  const mesh = uniformMesh(colors.length, 2, (column) => colors[column])
  if (points)
    mesh.points = [...points, ...points.map((p) => ({ ...p, position: { ...p.position, y: 1 } }))]
  return mesh
}

/**
 * The red channel, 0–255, drawn at `x` across the middle of a strip: the place in the cell that
 * lands on `x`, found by bisection, as the strip's edges only run left to right.
 */
function redAt(mesh: MeshGradient, x: number): number {
  for (let column = 0; column < mesh.columns - 1; column++) {
    const right = meshCellPoint(mesh, column, 0, 1, 0.5).x
    if (x > right && column < mesh.columns - 2) continue
    let lo = 0
    let hi = 1
    for (let step = 0; step < 50; step++) {
      const mid = (lo + hi) / 2
      if (meshCellPoint(mesh, column, 0, mid, 0.5).x < x) lo = mid
      else hi = mid
    }
    return meshCellColor(mesh, column, 0, lo, 0.5).r * 255
  }
  throw new Error('outside the mesh')
}

/** Red at the centres of 200 pixels across, every `every` pixels, as pen.dev exported them. */
function profile(mesh: MeshGradient, every: number): number[] {
  const values: number[] = []
  for (let px = 0; px < 200; px += every) values.push(redAt(mesh, (px + 0.5) / 200))
  return values
}

function expectClose(actual: number[], expected: number[]) {
  expect(actual).toHaveLength(expected.length)
  for (const [index, value] of actual.entries()) {
    expect(Math.abs(value - expected[index])).toBeLessThanOrEqual(2)
  }
}

// Expected values are pen.dev 2.21 exports of 200 × 200 rectangles at scale 1 (#2492).
describe('mesh gradients draw as pen.dev does', () => {
  test('one cell blends in smoothstep steps, not linearly', () => {
    const mesh = strip([BLACK, WHITE])
    expectClose(
      [25, 50, 75, 100, 125, 150, 175].map((px) => redAt(mesh, (px + 0.5) / 200)),
      [15, 47, 86, 128, 170, 209, 240]
    )
  })

  test('a colour changes slowest at the points between cells', () => {
    expectClose(
      profile(strip([BLACK, GREY, WHITE]), 10),
      [0, 5, 17, 31, 48, 65, 81, 98, 112, 123, 128, 133, 144, 159, 175, 192, 209, 225, 239, 250]
    )
  })

  test('automatic handles keep the default spacing when a point moves', () => {
    const mesh = strip(
      [BLACK, WHITE, BLACK],
      [{ position: { x: 0, y: 0 } }, { position: { x: 0.25, y: 0 } }, { position: { x: 1, y: 0 } }]
    )
    expectClose(
      profile(mesh, 10),
      [0, 18, 83, 180, 240, 255, 246, 232, 215, 196, 177, 156, 136, 116, 96, 75, 56, 37, 21, 7]
    )
  })

  test('longer handles hold a point’s colour further', () => {
    const mesh = strip(
      [BLACK, GREY, WHITE],
      [
        { position: { x: 0, y: 0 } },
        { position: { x: 0.5, y: 0 }, left: { x: -0.25, y: 0 }, right: { x: 0.25, y: 0 } },
        { position: { x: 1, y: 0 } }
      ]
    )
    expectClose(
      profile(mesh, 10),
      [0, 6, 22, 42, 64, 82, 99, 112, 121, 126, 128, 130, 135, 144, 157, 174, 193, 214, 234, 249]
    )
  })

  test('colours blend as stored, so red to blue is purple halfway', () => {
    const mesh = uniformMesh(2, 2, (column) =>
      column === 0 ? { r: 1, g: 0, b: 0, a: 1 } : { r: 0, g: 0, b: 1, a: 1 }
    )
    const half = meshCellColor(mesh, 0, 0, 0.5, 0.5)
    expect(half.r).toBeCloseTo(0.5)
    expect(half.b).toBeCloseTo(0.5)
  })
})

describe('mesh geometry', () => {
  test('automatic handles are a quarter of the default spacing', () => {
    expect(meshAutoHandle({ columns: 3, rows: 5 }, 'right')).toEqual({ x: 0.125, y: 0 })
    expect(meshAutoHandle({ columns: 3, rows: 5 }, 'top')).toEqual({ x: 0, y: -0.0625 })
  })

  test('tessellation covers every cell with two triangles per step', () => {
    const mesh = uniformMesh(3, 3, () => WHITE)
    const { positions, colors, indices } = tessellateMesh(mesh, 4)
    expect(positions.length / 2).toBe(4 * 25)
    expect(colors.length / 4).toBe(4 * 25)
    expect(indices.length).toBe(4 * 16 * 6)
  })

  test('tessellation takes fewer steps when indices would overflow 16 bits', () => {
    const mesh = uniformMesh(32, 32, () => WHITE)
    expect(tessellateMesh(mesh, 64).positions.length / 2).toBeLessThanOrEqual(65_535)
  })

  test('edge points stay on their edge, and their handles along it', () => {
    const constrained = constrainMeshPoint({ columns: 3, rows: 3 }, 1, {
      position: { x: 0.4, y: 0.3 },
      left: { x: -0.1, y: 0.2 },
      bottom: { x: 0.1, y: 0.2 }
    })
    expect(constrained).toEqual({
      position: { x: 0.4, y: 0 },
      left: { x: -0.1, y: 0 },
      bottom: { x: 0.1, y: 0.2 }
    })
    expect(
      constrainMeshPoint({ columns: 3, rows: 3 }, 0, { position: { x: 0.2, y: 0.2 } })
    ).toEqual({ position: { x: 0, y: 0 } })
  })
})

describe('resampling a mesh', () => {
  test('a uniform mesh stays uniform, coloured as it drew', () => {
    const mesh = strip([BLACK, WHITE])
    const resampled = resampleMesh(mesh, 3, 2)
    expect(resampled.points.every((point) => point.left === undefined)).toBe(true)
    expect(resampled.colors[1].r).toBeCloseTo(0.5)
  })

  test('a moved point keeps drawing where it was', () => {
    const mesh = uniformMesh(3, 3, (column, row) => (column === 1 && row === 1 ? WHITE : BLACK))
    mesh.points[4] = { position: { x: 0.3, y: 0.3 } }
    const resampled = resampleMesh(mesh, 5, 5)
    // Each new cell is a quarter of an old one: halfway across new cell (1, 1) is three quarters
    // across old cell (0, 0).
    for (const [u, v] of [
      [0.2, 0.7],
      [0.5, 0.5],
      [0.9, 0.1]
    ]) {
      const before = meshCellPoint(mesh, 0, 0, 0.5 + u / 2, 0.5 + v / 2)
      const after = meshCellPoint(resampled, 1, 1, u, v)
      expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(0.01)
    }
    const centre = resampled.points[12].position
    expect(centre.x).toBeCloseTo(0.3, 5)
    expect(centre.y).toBeCloseTo(0.3, 5)
    expect(resampled.colors[12].r).toBeCloseTo(1, 5)
  })
})

describe('editing a mesh', () => {
  const mesh = uniformMesh(3, 3, () => BLACK)

  test('a mirrored handle turns its opposite and keeps that one’s length', () => {
    const edited = withMeshHandle(mesh, 4, 'right', { x: 0, y: 0.5 }, true)
    expect(edited.points[4].right).toEqual({ x: 0, y: 0.5 })
    expect(edited.points[4].left?.x).toBeCloseTo(0)
    expect(edited.points[4].left?.y).toBeCloseTo(-0.125)
    expect(withMeshHandle(mesh, 4, 'right', { x: 0, y: 0.5 }, false).points[4].left).toBeUndefined()
  })

  test('an edge point’s handles stay along its edge', () => {
    const edited = withMeshHandle(mesh, 1, 'right', { x: 0.2, y: 0.3 }, true)
    expect(edited.points[1].right).toEqual({ x: 0.2, y: 0 })
    expect(edited.points[1].left?.y).toBe(0)
  })

  test('resetting puts a point and its curve back', () => {
    const moved = withMeshHandle(
      withMeshPointAt(mesh, 4, { x: 0.2, y: 0.7 }),
      4,
      'top',
      { x: 0.1, y: -0.2 },
      false
    )
    expect(withMeshPositionReset(moved, 4).points[4]).toEqual({
      position: { x: 0.5, y: 0.5 },
      top: { x: 0.1, y: -0.2 }
    })
    expect(withMeshCurveReset(moved, 4).points[4]).toEqual({ position: { x: 0.2, y: 0.7 } })
  })
})
