import type {
  Scene3d,
  Transform3d,
  Transform3dFunction,
  TransformOrigin,
  TransformOriginAxis
} from './types'

const scaledAxis = (axis: TransformOriginAxis, scale: number): TransformOriginAxis =>
  axis.unit === 'PIXELS' ? { ...axis, value: axis.value * scale } : axis

/** An origin at `scale`: only pixels scale, since a percent follows the layer's size. */
export function scaledTransformOrigin(
  origin: TransformOrigin | null,
  scale: number
): TransformOrigin | null {
  return origin && { x: scaledAxis(origin.x, scale), y: scaledAxis(origin.y, scale) }
}

/** A matrix's moves scale, its perspective shrinks by as much, and its turns stay. */
export function scaledMatrix(matrix: readonly number[], scale: number): number[] {
  return matrix.map((value, index) => {
    const row = Math.floor(index / 4)
    const column = index % 4
    if (row < 3 && column === 3) return value * scale
    return row === 3 && column < 3 ? value / scale : value
  })
}

function scaledFunction(fn: Transform3dFunction, scale: number): Transform3dFunction {
  switch (fn.type) {
    case 'MATRIX_3D':
      return { ...fn, matrix: scaledMatrix(fn.matrix, scale) }
    case 'PERSPECTIVE':
      return { ...fn, distance: fn.distance * scale }
    case 'TRANSLATE_Z':
      return { ...fn, offset: fn.offset * scale }
    default:
      return fn
  }
}

export function scaledTransform3d(
  transform: Transform3d | null,
  scale: number
): Transform3d | null {
  if (transform?.type === 'FREEFORM')
    return { ...transform, functions: transform.functions.map((fn) => scaledFunction(fn, scale)) }
  return transform && { ...transform, translateZ: transform.translateZ * scale }
}

/** A scene at `scale`; no perspective stays none. */
export function scaledScene3d(scene: Scene3d | null, scale: number): Scene3d | null {
  return (
    scene && {
      ...scene,
      perspective: scene.perspective < 0 ? scene.perspective : scene.perspective * scale,
      perspectiveOrigin: scaledTransformOrigin(scene.perspectiveOrigin, scale)
    }
  )
}
