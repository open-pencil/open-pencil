import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Matrix as FigmaMatrix, Rect, Size, Vector } from '@open-pencil/scene-graph/primitives'
import { maxOf, minOf } from '@open-pencil/std/arrays'

import { HANDLE_HIT_RADIUS, ROTATION_HANDLE_DISTANCE } from '#core/constants'

export type ImageCropHandle =
  | 'north'
  | 'east'
  | 'south'
  | 'west'
  | 'north-west'
  | 'north-east'
  | 'south-east'
  | 'south-west'
  | 'rotate'

export type ImageCropHit = { kind: 'move' } | { kind: 'handle'; handle: ImageCropHandle }

export interface ImageCropLayout {
  /** The cropped layer's corners, clockwise from its own top left. */
  viewport: readonly [Vector, Vector, Vector, Vector]
  /** The whole picture's corners, in the same order. */
  image: readonly [Vector, Vector, Vector, Vector]
  rotation: Vector
}

/** The keys held while the picture is dragged. */
export interface ImageCropModifiers {
  altKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
}

type ResizeHandle = Exclude<ImageCropHandle, 'rotate'>
type UnitPoint = Vector

const SNAP_ANGLE = Math.PI / 12
const MIN_SCALE = 1e-6
const MIN_AREA_RATIO = 1e-12

const RESIZE_POINTS: Readonly<Record<ResizeHandle, UnitPoint>> = {
  north: { x: 0.5, y: 0 },
  east: { x: 1, y: 0.5 },
  south: { x: 0.5, y: 1 },
  west: { x: 0, y: 0.5 },
  'north-west': { x: 0, y: 0 },
  'north-east': { x: 1, y: 0 },
  'south-east': { x: 1, y: 1 },
  'south-west': { x: 0, y: 1 }
}

/** The picture's corners and edges, in the order {@link ImageCropLayout} lists its corners. */
const CORNER_HANDLES = ['north-west', 'north-east', 'south-east', 'south-west'] as const
const EDGE_HANDLES = ['north', 'east', 'south', 'west'] as const

const OPPOSITE_POINTS: Readonly<Record<ResizeHandle, UnitPoint>> = {
  east: { x: 0, y: 0.5 },
  west: { x: 1, y: 0.5 },
  north: { x: 0.5, y: 1 },
  south: { x: 0.5, y: 0 },
  'north-west': { x: 1, y: 1 },
  'north-east': { x: 0, y: 1 },
  'south-east': { x: 0, y: 0 },
  'south-west': { x: 1, y: 0 }
}

function finiteMatrix(matrix: FigmaMatrix): boolean {
  return [matrix.m00, matrix.m01, matrix.m02, matrix.m10, matrix.m11, matrix.m12].every(
    Number.isFinite
  )
}

function determinant(matrix: FigmaMatrix): number {
  return matrix.m00 * matrix.m11 - matrix.m01 * matrix.m10
}

/** A finite, numerically stable source-to-node basis for one crop transform. */
export function imageCropSourceMatrix(
  transform: FigmaMatrix,
  width: number,
  height: number
): Mat3 | null {
  if (
    !finiteMatrix(transform) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !(width > 0 && height > 0)
  )
    return null
  const inverse = Matrix.invert(Matrix.fromAffine(transform))
  if (!inverse || !inverse.every(Number.isFinite)) return null
  const source = Matrix.multiply(Matrix.scaled(width, height), inverse)
  if (!source.every(Number.isFinite)) return null
  const det = source[0] * source[4] - source[1] * source[3]
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-12) return null
  return mapUnitCorners(source).every((point) =>
    [point.x, point.y].every((value) => Number.isFinite(value))
  )
    ? source
    : null
}

function mapUnitCorners(matrix: Mat3): readonly [Vector, Vector, Vector, Vector] {
  return [
    Matrix.mapPoint(matrix, { x: 0, y: 0 }),
    Matrix.mapPoint(matrix, { x: 1, y: 0 }),
    Matrix.mapPoint(matrix, { x: 1, y: 1 }),
    Matrix.mapPoint(matrix, { x: 0, y: 1 })
  ]
}

/**
 * The full source image in node-local pixels. `imageTransform` maps node unit coordinates to
 * source units, so its inverse places the source image back in the node.
 */
export function imageCropCorners(
  transform: FigmaMatrix,
  width: number,
  height: number
): readonly [Vector, Vector, Vector, Vector] {
  const source = imageCropSourceMatrix(transform, width, height)
  if (!source) throw new RangeError('Invalid image crop transform')
  return mapUnitCorners(source)
}

/** The upright box around the whole picture, in the layer's own space. */
export function imageCropBounds(transform: FigmaMatrix, width: number, height: number): Rect {
  const xs: number[] = []
  const ys: number[] = []
  for (const { x, y } of imageCropCorners(transform, width, height)) {
    xs.push(x)
    ys.push(y)
  }
  const [x, y] = [minOf(xs), minOf(ys)]
  return { x, y, width: maxOf(xs) - x, height: maxOf(ys) - y }
}

/** The largest box of a ratio inside the picture's, centred on it, as Figma's presets crop. */
export function largestCropFrame(picture: Rect, ratio: number): Rect {
  const width = Math.min(picture.width, picture.height * ratio)
  const height = width / ratio
  return {
    x: picture.x + (picture.width - width) / 2,
    y: picture.y + (picture.height - height) / 2,
    width,
    height
  }
}

/**
 * The crop that leaves the picture where it is on the canvas when its layer takes another box.
 * `toOriginal` maps the resized layer's own space back into the one it had.
 */
export function reframeImageCrop(
  transform: FigmaMatrix,
  from: Size,
  to: Size,
  toOriginal: Mat3
): FigmaMatrix {
  return Matrix.toAffine(
    Matrix.multiply(
      Matrix.fromAffine(transform),
      Matrix.scaled(1 / from.width, 1 / from.height),
      toOriginal,
      Matrix.scaled(to.width, to.height)
    )
  )
}

function unit(point: Vector): Vector {
  const length = Math.hypot(point.x, point.y)
  return length > 0 ? { x: point.x / length, y: point.y / length } : { x: 0, y: -1 }
}

/**
 * Projects the cropped layer, its whole picture, and the picture's rotation handle through the
 * same node-to-screen mapper used by the canvas.
 */
export function imageCropHandleLayout(
  transform: FigmaMatrix,
  width: number,
  height: number,
  toScreen: (local: Vector) => Vector
): ImageCropLayout {
  const localImage = imageCropCorners(transform, width, height)
  const viewport = [
    toScreen({ x: 0, y: 0 }),
    toScreen({ x: width, y: 0 }),
    toScreen({ x: width, y: height }),
    toScreen({ x: 0, y: height })
  ] as const
  const image = localImage.map(toScreen) as [Vector, Vector, Vector, Vector]
  const outward = unit({ x: image[0].x - image[3].x, y: image[0].y - image[3].y })
  const rotation = {
    x: image[1].x + outward.x * ROTATION_HANDLE_DISTANCE,
    y: image[1].y + outward.y * ROTATION_HANDLE_DISTANCE
  }
  return { viewport, image, rotation }
}

function distance(a: Vector, b: Vector): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function distanceToSegment(point: Vector, from: Vector, to: Vector): number {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = dx * dx + dy * dy
  if (length === 0) return distance(point, from)
  const position = Math.max(
    0,
    Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / length)
  )
  return distance(point, { x: from.x + dx * position, y: from.y + dy * position })
}

function insidePolygon(point: Vector, polygon: readonly Vector[]): boolean {
  for (let index = 0; index < polygon.length; index++) {
    if (distanceToSegment(point, polygon[index], polygon[(index + 1) % polygon.length]) <= 1e-6)
      return true
  }
  let inside = false
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[index]
    const b = polygon[previous]
    const crosses =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    if (crosses) inside = !inside
  }
  return inside
}

/** The nearest of the picture's four corners or edges within reach of a point. */
function nearestHandle(
  handles: readonly ResizeHandle[],
  distanceTo: (index: number) => number
): ImageCropHit | null {
  let nearest: { handle: ResizeHandle; distance: number } | null = null
  for (const [index, handle] of handles.entries()) {
    const reach = distanceTo(index)
    if (reach <= HANDLE_HIT_RADIUS && (!nearest || reach < nearest.distance))
      nearest = { handle, distance: reach }
  }
  return nearest && { kind: 'handle', handle: nearest.handle }
}

/**
 * What a press on the picture takes: its rotation handle, a corner, anywhere along an edge, or the
 * picture itself, inside its layer or in the dimmed part around it, as in Figma.
 */
export function hitTestImageCrop(layout: ImageCropLayout, screen: Vector): ImageCropHit | null {
  const { image, viewport } = layout
  if (distance(screen, layout.rotation) <= HANDLE_HIT_RADIUS)
    return { kind: 'handle', handle: 'rotate' }
  return (
    nearestHandle(CORNER_HANDLES, (index) => distance(screen, image[index])) ??
    nearestHandle(EDGE_HANDLES, (index) =>
      distanceToSegment(screen, image[index], image[(index + 1) % image.length])
    ) ??
    (insidePolygon(screen, image) || insidePolygon(screen, viewport) ? { kind: 'move' } : null)
  )
}

function sameMatrix(a: FigmaMatrix, b: FigmaMatrix): boolean {
  return (
    Math.abs(a.m00 - b.m00) <= 1e-12 &&
    Math.abs(a.m01 - b.m01) <= 1e-12 &&
    Math.abs(a.m02 - b.m02) <= 1e-12 &&
    Math.abs(a.m10 - b.m10) <= 1e-12 &&
    Math.abs(a.m11 - b.m11) <= 1e-12 &&
    Math.abs(a.m12 - b.m12) <= 1e-12
  )
}

function accepted(
  original: FigmaMatrix,
  candidate: FigmaMatrix,
  width: number,
  height: number
): FigmaMatrix {
  if (!finiteMatrix(candidate)) return original
  const oldTransformDet = determinant(original)
  const newTransformDet = determinant(candidate)
  if (
    !Number.isFinite(oldTransformDet) ||
    !Number.isFinite(newTransformDet) ||
    Math.abs(oldTransformDet) <= 1e-12 ||
    Math.abs(newTransformDet) <= 1e-12 ||
    Math.sign(oldTransformDet) !== Math.sign(newTransformDet)
  )
    return original
  const oldSource = imageCropSourceMatrix(original, width, height)
  const newSource = imageCropSourceMatrix(candidate, width, height)
  if (!oldSource || !newSource) return original
  const oldArea = Math.abs(oldSource[0] * oldSource[4] - oldSource[1] * oldSource[3])
  const newArea = Math.abs(newSource[0] * newSource[4] - newSource[1] * newSource[3])
  if (
    !Number.isFinite(newArea) ||
    newArea / oldArea <= MIN_AREA_RATIO ||
    Math.sign(newSource[0] * newSource[4] - newSource[1] * newSource[3]) !==
      Math.sign(oldSource[0] * oldSource[4] - oldSource[1] * oldSource[3])
  )
    return original
  return sameMatrix(original, candidate) ? original : candidate
}

function cropMatrix(sourceToNode: Mat3, width: number, height: number): FigmaMatrix | null {
  const inverse = Matrix.invert(Matrix.multiply(Matrix.scaled(1 / width, 1 / height), sourceToNode))
  return inverse?.every(Number.isFinite) ? Matrix.toAffine(inverse) : null
}

function mapped(source: Mat3, point: UnitPoint): Vector {
  return Matrix.mapPoint(source, point)
}

function basis(source: Mat3) {
  return {
    x: { x: source[0], y: source[3] },
    y: { x: source[1], y: source[4] }
  }
}

function solveFactors(source: Mat3, vector: Vector): Vector | null {
  const axes = basis(source)
  const det = axes.x.x * axes.y.y - axes.x.y * axes.y.x
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-12) return null
  return {
    x: (vector.x * axes.y.y - vector.y * axes.y.x) / det,
    y: (axes.x.x * vector.y - axes.x.y * vector.x) / det
  }
}

function freeScales(
  source: Mat3,
  handle: ResizeHandle,
  handleDelta: UnitPoint,
  raw: Vector,
  vector: Vector
): Vector | null {
  if (handle !== 'north' && handle !== 'east' && handle !== 'south' && handle !== 'west') return raw
  const scale = projectedScale(source, handleDelta, vector)
  if (scale === null) return null
  switch (handle) {
    case 'east':
    case 'west':
      return { x: scale, y: 1 }
    case 'north':
    case 'south':
      return { x: 1, y: scale }
  }
  return raw
}

/** How far along the line from the anchor through the handle the pointer has taken it. */
function projectedScale(source: Mat3, handlePoint: UnitPoint, vector: Vector) {
  const axes = basis(source)
  const direction = {
    x: handlePoint.x * axes.x.x + handlePoint.y * axes.y.x,
    y: handlePoint.x * axes.x.y + handlePoint.y * axes.y.y
  }
  const length = direction.x * direction.x + direction.y * direction.y
  return length > 0 ? (vector.x * direction.x + vector.y * direction.y) / length : null
}

/** The picture keeps its proportions, and Control stretches it, as in Figma. */
function resizeScales(
  source: Mat3,
  handle: ResizeHandle,
  handleDelta: UnitPoint,
  raw: Vector,
  vector: Vector,
  stretches: boolean
): Vector | null {
  if (stretches) return freeScales(source, handle, handleDelta, raw, vector)
  const scale = projectedScale(source, handleDelta, vector)
  return scale === null ? null : { x: scale, y: scale }
}

function resizeImage(
  original: FigmaMatrix,
  width: number,
  height: number,
  handle: ResizeHandle,
  from: Vector,
  to: Vector,
  modifiers: ImageCropModifiers
): FigmaMatrix {
  const source = imageCropSourceMatrix(original, width, height)
  if (!source || distance(from, to) <= 1e-12) return original

  const handlePoint = RESIZE_POINTS[handle]
  const anchorPoint = modifiers.altKey ? { x: 0.5, y: 0.5 } : OPPOSITE_POINTS[handle]
  const handleLocal = mapped(source, handlePoint)
  const anchorLocal = mapped(source, anchorPoint)
  const delta = { x: to.x - from.x, y: to.y - from.y }
  const target = { x: handleLocal.x + delta.x, y: handleLocal.y + delta.y }
  const vector = { x: target.x - anchorLocal.x, y: target.y - anchorLocal.y }
  const solved = solveFactors(source, vector)
  if (!solved) return original

  const handleDelta = {
    x: handlePoint.x - anchorPoint.x,
    y: handlePoint.y - anchorPoint.y
  }
  const raw = {
    x: handleDelta.x === 0 ? 1 : solved.x / handleDelta.x,
    y: handleDelta.y === 0 ? 1 : solved.y / handleDelta.y
  }
  const scales = resizeScales(source, handle, handleDelta, raw, vector, modifiers.ctrlKey)
  if (!scales) return original
  const scaleX = scales.x
  const scaleY = scales.y

  if (
    !Number.isFinite(scaleX) ||
    !Number.isFinite(scaleY) ||
    scaleX <= MIN_SCALE ||
    scaleY <= MIN_SCALE
  )
    return original

  const axes = basis(source)
  const resized: Mat3 = [
    axes.x.x * scaleX,
    axes.y.x * scaleY,
    anchorLocal.x - axes.x.x * scaleX * anchorPoint.x - axes.y.x * scaleY * anchorPoint.y,
    axes.x.y * scaleX,
    axes.y.y * scaleY,
    anchorLocal.y - axes.x.y * scaleX * anchorPoint.x - axes.y.y * scaleY * anchorPoint.y,
    0,
    0,
    1
  ]
  const candidate = cropMatrix(resized, width, height)
  return candidate ? accepted(original, candidate, width, height) : original
}

function normalizeAngle(radians: number): number {
  return Math.atan2(Math.sin(radians), Math.cos(radians))
}

function rotateImage(
  original: FigmaMatrix,
  width: number,
  height: number,
  from: Vector,
  to: Vector,
  snap: boolean
): FigmaMatrix {
  const source = imageCropSourceMatrix(original, width, height)
  if (!source) return original
  const center = mapped(source, { x: 0.5, y: 0.5 })
  const start = { x: from.x - center.x, y: from.y - center.y }
  const end = { x: to.x - center.x, y: to.y - center.y }
  if (Math.hypot(start.x, start.y) <= 1e-12 || Math.hypot(end.x, end.y) <= 1e-12) return original
  let angle = normalizeAngle(Math.atan2(end.y, end.x) - Math.atan2(start.y, start.x))
  if (snap) angle = Math.round(angle / SNAP_ANGLE) * SNAP_ANGLE
  const rotated = Matrix.multiply(Matrix.rotated(angle, center.x, center.y), source)
  const candidate = cropMatrix(rotated, width, height)
  return candidate ? accepted(original, candidate, width, height) : original
}

/**
 * Updates a Figma crop matrix from one immutable node-local pointer gesture. Resizes compose in
 * source space and rotation premultiplies the source-to-node basis, preserving imported affine
 * shear and handedness.
 */
export function updateImageCropTransform(
  original: FigmaMatrix,
  width: number,
  height: number,
  hit: ImageCropHit,
  from: Vector,
  to: Vector,
  modifiers: ImageCropModifiers
): FigmaMatrix {
  if (
    !imageCropSourceMatrix(original, width, height) ||
    ![from.x, from.y, to.x, to.y].every(Number.isFinite)
  )
    return original
  if (hit.kind === 'move') {
    const dx = to.x - from.x
    const dy = to.y - from.y
    const moved: FigmaMatrix = {
      ...original,
      m02: original.m02 - original.m00 * (dx / width) - original.m01 * (dy / height),
      m12: original.m12 - original.m10 * (dx / width) - original.m11 * (dy / height)
    }
    return accepted(original, moved, width, height)
  }
  if (hit.handle === 'rotate')
    return rotateImage(original, width, height, from, to, modifiers.shiftKey)
  return resizeImage(original, width, height, hit.handle, from, to, modifiers)
}
