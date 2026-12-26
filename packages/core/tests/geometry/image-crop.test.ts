import { describe, expect, test } from 'bun:test'

import { coverImageTransform, imageTransformMetrics } from '@open-pencil/scene-graph/images'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Matrix as FigmaMatrix, Vector } from '@open-pencil/scene-graph/primitives'

import {
  imageCropCorners,
  imageCropHandleLayout,
  hitTestImageCrop,
  updateImageCropTransform
} from '#core/geometry'

const WIDTH = 200
const HEIGHT = 120

function closePoint(actual: Vector, expected: Vector) {
  expect(actual.x).toBeCloseTo(expected.x, 6)
  expect(actual.y).toBeCloseTo(expected.y, 6)
}

function closeMatrix(actual: FigmaMatrix, expected: FigmaMatrix) {
  expect(actual.m00).toBeCloseTo(expected.m00, 6)
  expect(actual.m01).toBeCloseTo(expected.m01, 6)
  expect(actual.m02).toBeCloseTo(expected.m02, 6)
  expect(actual.m10).toBeCloseTo(expected.m10, 6)
  expect(actual.m11).toBeCloseTo(expected.m11, 6)
  expect(actual.m12).toBeCloseTo(expected.m12, 6)
}

function center(points: readonly [Vector, Vector, Vector, Vector]) {
  return { x: (points[0].x + points[2].x) / 2, y: (points[0].y + points[2].y) / 2 }
}

function axes(points: readonly [Vector, Vector, Vector, Vector]) {
  return [
    { x: points[1].x - points[0].x, y: points[1].y - points[0].y },
    { x: points[3].x - points[0].x, y: points[3].y - points[0].y }
  ] as const
}

function ratio(points: readonly [Vector, Vector, Vector, Vector]) {
  const [horizontal, vertical] = axes(points)
  return Math.hypot(horizontal.x, horizontal.y) / Math.hypot(vertical.x, vertical.y)
}

function affine(values: readonly number[]): FigmaMatrix {
  return Matrix.toAffine([...values])
}

function reflectedShearTransform(): FigmaMatrix {
  return affine([-180 / 223, 70 / 223, 73 / 1338, 20 / 223, 240 / 223, -22 / 223])
}

describe('image crop layout', () => {
  test('projects the fixed viewport and inverse-transformed image into screen space', () => {
    const transform = coverImageTransform(WIDTH, HEIGHT, 100, 100)
    const corners = imageCropCorners(transform, WIDTH, HEIGHT)
    const screen = (point: Vector) => ({ x: point.x + 10, y: point.y + 25 })
    const layout = imageCropHandleLayout(transform, WIDTH, HEIGHT, screen)

    expect(layout.viewport[0]).toEqual({ x: 10, y: 25 })
    expect(layout.viewport[2]).toEqual({ x: 210, y: 145 })
    expect(layout.image[0]).toEqual(screen(corners[0]))
    expect(layout.image[3]).toEqual(screen(corners[3]))
    const northWest = layout.handles.find((handle) => handle.handle === 'north-west')
    expect(northWest?.point).toEqual(screen(corners[0]))
    expect(layout.rotation.y).toBeLessThan(layout.image[1].y)
  })

  test('rejects numerically unstable source matrices instead of using the viewport', () => {
    const invalid = [
      { m00: 1e12, m01: 0, m02: 0, m10: 0, m11: 1e12, m12: 0 },
      { m00: 1e-308, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
    ]

    for (const transform of invalid)
      expect(() => imageCropCorners(transform, WIDTH, HEIGHT)).toThrow(
        'Invalid image crop transform'
      )
  })
})

describe('image crop affine updates', () => {
  const original = coverImageTransform(WIDTH, HEIGHT, 100, 100)
  const defaults = {
    altKey: false,
    ctrlKey: false,
    shiftKey: false,
    aspectRatio: 'original' as const
  }

  test('moving translates every source corner by exactly the local pointer delta', () => {
    const moved = updateImageCropTransform(
      original,
      WIDTH,
      HEIGHT,
      { kind: 'move' },
      { x: 80, y: 50 },
      { x: 100, y: 60 },
      defaults
    )
    const before = imageCropCorners(original, WIDTH, HEIGHT)
    const after = imageCropCorners(moved, WIDTH, HEIGHT)

    for (let index = 0; index < before.length; index++) {
      closePoint(after[index], { x: before[index].x + 20, y: before[index].y + 10 })
    }
    expect([moved.m00, moved.m01, moved.m10, moved.m11]).toEqual([
      original.m00,
      original.m01,
      original.m10,
      original.m11
    ])
  })

  test('an east drag anchors the west handle and preserves the source ratio', () => {
    const before = imageCropCorners(original, WIDTH, HEIGHT)
    const east = {
      x: (before[1].x + before[2].x) / 2,
      y: (before[1].y + before[2].y) / 2
    }
    const resized = updateImageCropTransform(
      original,
      WIDTH,
      HEIGHT,
      { kind: 'handle', handle: 'east' },
      east,
      { x: east.x + 20, y: east.y },
      defaults
    )
    const after = imageCropCorners(resized, WIDTH, HEIGHT)

    closePoint(
      { x: (after[0].x + after[3].x) / 2, y: (after[0].y + after[3].y) / 2 },
      { x: (before[0].x + before[3].x) / 2, y: (before[0].y + before[3].y) / 2 }
    )
    expect(ratio(after)).toBeCloseTo(ratio(before), 8)

    for (const modifier of [
      { ...defaults, ctrlKey: true },
      { ...defaults, aspectRatio: 'free' as const }
    ]) {
      const unlocked = imageCropCorners(
        updateImageCropTransform(
          original,
          WIDTH,
          HEIGHT,
          { kind: 'handle', handle: 'east' },
          east,
          { x: east.x + 20, y: east.y },
          modifier
        ),
        WIDTH,
        HEIGHT
      )
      closePoint(axes(unlocked)[1], axes(before)[1])
      expect(ratio(unlocked)).not.toBeCloseTo(ratio(before), 6)
    }
  })

  test('a corner drag projects to a square for a numeric ratio', () => {
    const wide = coverImageTransform(WIDTH, HEIGHT, 200, 100)
    const before = imageCropCorners(wide, WIDTH, HEIGHT)
    const start = before[2]
    const resized = updateImageCropTransform(
      wide,
      WIDTH,
      HEIGHT,
      { kind: 'handle', handle: 'south-east' },
      start,
      { x: start.x + 25, y: start.y + 70 },
      { ...defaults, aspectRatio: 1 }
    )

    expect(ratio(imageCropCorners(resized, WIDTH, HEIGHT))).toBeCloseTo(1, 8)
  })

  test('Original preserves the start source ratio during a corner drag', () => {
    const wide = coverImageTransform(WIDTH, HEIGHT, 200, 100)
    const before = imageCropCorners(wide, WIDTH, HEIGHT)
    const start = before[2]
    const resized = updateImageCropTransform(
      wide,
      WIDTH,
      HEIGHT,
      { kind: 'handle', handle: 'south-east' },
      start,
      { x: start.x + 25, y: start.y + 70 },
      defaults
    )

    expect(ratio(imageCropCorners(resized, WIDTH, HEIGHT))).toBeCloseTo(ratio(before), 8)
  })

  test.each([
    { ctrlKey: true, aspectRatio: 'free' as const },
    { ctrlKey: true, aspectRatio: 1 },
    { ctrlKey: false, aspectRatio: 'free' as const }
  ])('Shift preserves the original ratio on transformed shear for %o', (mode) => {
    const transform = reflectedShearTransform()
    const before = imageCropCorners(transform, WIDTH, HEIGHT)
    const start = before[2]
    const shifted = updateImageCropTransform(
      transform,
      WIDTH,
      HEIGHT,
      { kind: 'handle', handle: 'south-east' },
      start,
      { x: start.x + 25, y: start.y + 70 },
      { ...defaults, ...mode, shiftKey: true }
    )

    expect(ratio(imageCropCorners(shifted, WIDTH, HEIGHT))).toBeCloseTo(ratio(before), 8)
  })

  test('Alt scales opposite corners around the source image center', () => {
    const before = imageCropCorners(original, WIDTH, HEIGHT)
    const imageCenter = center(before)
    const resized = updateImageCropTransform(
      original,
      WIDTH,
      HEIGHT,
      { kind: 'handle', handle: 'north-west' },
      before[0],
      { x: before[0].x - 20, y: before[0].y - 10 },
      { ...defaults, altKey: true }
    )
    const after = imageCropCorners(resized, WIDTH, HEIGHT)

    closePoint(center(after), imageCenter)
    closePoint(
      {
        x: after[0].x - imageCenter.x,
        y: after[0].y - imageCenter.y
      },
      {
        x: -(after[2].x - imageCenter.x),
        y: -(after[2].y - imageCenter.y)
      }
    )
  })

  test('Shift on a rotation snaps the composed angle to 15 degrees', () => {
    const before = imageCropCorners(original, WIDTH, HEIGHT)
    const imageCenter = center(before)
    const radius = 100
    const radians = (18 * Math.PI) / 180
    const rotated = updateImageCropTransform(
      original,
      WIDTH,
      HEIGHT,
      { kind: 'handle', handle: 'rotate' },
      { x: imageCenter.x + radius, y: imageCenter.y },
      {
        x: imageCenter.x + Math.cos(radians) * radius,
        y: imageCenter.y + Math.sin(radians) * radius
      },
      { ...defaults, shiftKey: true }
    )
    const [horizontal] = axes(imageCropCorners(rotated, WIDTH, HEIGHT))

    expect((Math.atan2(horizontal.y, horizontal.x) * 180) / Math.PI).toBeCloseTo(15, 7)
  })

  test('rotation metrics use the physical source axis produced by the gesture', () => {
    const transform = coverImageTransform(WIDTH, HEIGHT, 300, 200)
    const corners = imageCropCorners(transform, WIDTH, HEIGHT)
    const imageCenter = center(corners)
    const angle = (30 * Math.PI) / 180
    const rotated = updateImageCropTransform(
      transform,
      WIDTH,
      HEIGHT,
      { kind: 'handle', handle: 'rotate' },
      { x: imageCenter.x + 100, y: imageCenter.y },
      {
        x: imageCenter.x + Math.cos(angle) * 100,
        y: imageCenter.y + Math.sin(angle) * 100
      },
      defaults
    )
    const [sourceAxis] = axes(imageCropCorners(rotated, WIDTH, HEIGHT))
    const gestureAngle = (Math.atan2(sourceAxis.y, sourceAxis.x) * 180) / Math.PI

    expect(imageTransformMetrics(rotated, WIDTH, HEIGHT, 300, 200)?.rotation).toBeCloseTo(
      gestureAngle,
      6
    )
  })

  test('move and rotation preserve reflected shear and determinant sign', () => {
    const inverse = [-1.2, 0.35, 0.2, 0.1, 0.9, 0.1, 0, 0, 1]
    const transform = affine(Matrix.invert(inverse) ?? [])
    const moved = updateImageCropTransform(
      transform,
      WIDTH,
      HEIGHT,
      { kind: 'move' },
      { x: 50, y: 50 },
      { x: 65, y: 57 },
      defaults
    )
    const movedCorners = imageCropCorners(moved, WIDTH, HEIGHT)
    closePoint(axes(movedCorners)[0], axes(imageCropCorners(transform, WIDTH, HEIGHT))[0])
    closePoint(axes(movedCorners)[1], axes(imageCropCorners(transform, WIDTH, HEIGHT))[1])

    const imageCenter = center(movedCorners)
    const rotated = updateImageCropTransform(
      moved,
      WIDTH,
      HEIGHT,
      { kind: 'handle', handle: 'rotate' },
      { x: imageCenter.x + 100, y: imageCenter.y },
      { x: imageCenter.x, y: imageCenter.y + 100 },
      defaults
    )
    const beforeAxes = axes(movedCorners)
    const afterAxes = axes(imageCropCorners(rotated, WIDTH, HEIGHT))
    const originalDet = beforeAxes[0].x * beforeAxes[1].y - beforeAxes[0].y * beforeAxes[1].x
    const rotatedDet = afterAxes[0].x * afterAxes[1].y - afterAxes[0].y * afterAxes[1].x
    const beforeDot = beforeAxes[0].x * beforeAxes[1].x + beforeAxes[0].y * beforeAxes[1].y
    const afterDot = afterAxes[0].x * afterAxes[1].x + afterAxes[0].y * afterAxes[1].y

    expect(Math.sign(rotatedDet)).toBe(Math.sign(originalDet))
    expect(afterDot).toBeCloseTo(beforeDot, 6)
  })

  test('a perpendicular edge drag is an exact no-op for reflected shear', () => {
    const transform = reflectedShearTransform()
    const east = { x: -185, y: 76 }

    const unchanged = updateImageCropTransform(
      transform,
      WIDTH,
      HEIGHT,
      { kind: 'handle', handle: 'east' },
      east,
      { x: east.x - 12, y: east.y - 240 },
      { ...defaults, ctrlKey: true }
    )
    expect(unchanged).toBe(transform)
  })

  test('an edge resize composes on a reflected shear basis', () => {
    const transform = reflectedShearTransform()
    const east = { x: -185, y: 76 }
    const resized = updateImageCropTransform(
      transform,
      WIDTH,
      HEIGHT,
      { kind: 'handle', handle: 'east' },
      east,
      { x: east.x - 60, y: east.y + 3 },
      { ...defaults, ctrlKey: true }
    )
    closeMatrix(resized, affine([-144 / 223, 56 / 223, 146 / 3345, 20 / 223, 240 / 223, -22 / 223]))
  })

  test('a near-zero dragged area returns the exact original matrix', () => {
    const before = imageCropCorners(original, WIDTH, HEIGHT)
    expect(
      updateImageCropTransform(
        original,
        WIDTH,
        HEIGHT,
        { kind: 'handle', handle: 'north-west' },
        before[0],
        before[2],
        defaults
      )
    ).toBe(original)
  })
})

describe('image crop hit testing', () => {
  test('corner handles win over overlapping edge handles', () => {
    const layout = imageCropHandleLayout(
      coverImageTransform(WIDTH, HEIGHT, 100, 100),
      WIDTH,
      HEIGHT,
      (point) => point
    )
    const corner = layout.handles.find((handle) => handle.handle === 'north-west')
    if (!corner) throw new Error('Expected north-west handle')
    const overlapping = {
      ...layout,
      handles: layout.handles.map((handle) =>
        handle.handle === 'west' ? { ...handle, point: corner.point } : handle
      )
    }

    expect(hitTestImageCrop(overlapping, corner.point)).toEqual({
      kind: 'handle',
      handle: 'north-west'
    })
  })

  test('the rotation handle wins over a viewport hit', () => {
    const layout = imageCropHandleLayout(
      coverImageTransform(WIDTH, HEIGHT, 100, 100),
      WIDTH,
      HEIGHT,
      (point) => point
    )
    const overlapping = { ...layout, rotation: { x: 100, y: 60 } }

    expect(hitTestImageCrop(overlapping, overlapping.rotation)).toEqual({
      kind: 'handle',
      handle: 'rotate'
    })
  })
})
