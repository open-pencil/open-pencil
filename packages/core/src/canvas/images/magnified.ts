import type { Shader } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'

import { compiledProgram } from '#core/canvas/renderer/shaders'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { defineShader, type Float2, type Float3 } from '#core/canvas/sksl'

import magnifiedSource from './magnified.sksl?raw'
import { devicePixelsPerUnit } from './sampling'

interface MagnifiedUniforms {
  imageFromLocalX: Float3
  imageFromLocalY: Float3
  localFromImageX: Float3
  localFromImageY: Float3
  imagePixelsPerDevicePixel: Float2
}

const MAGNIFIED = defineShader<MagnifiedUniforms>('magnified image', magnifiedSource)

function affineRows(matrix: Mat3): [Float3, Float3] {
  return [
    [matrix[0], matrix[1], matrix[2]],
    [matrix[3], matrix[4], matrix[5]]
  ]
}

/**
 * `image`, a linear sample of an image magnified on the device, drawn as Figma draws one: each
 * image pixel a sharp square, and each device pixel the average of the image pixels it covers
 * (live-measured: a red and blue column at 1.5× meet in one pixel of 50% each, on the canvas and
 * in an export). Null when the image's placement cannot be inverted.
 */
export function magnifiedImageShader(
  r: SkiaRenderer,
  node: SceneNode,
  graph: SceneGraph,
  localMatrix: Mat3,
  image: Shader
): Shader | null {
  const pixelsPerUnit = devicePixelsPerUnit(r)
  const deviceFromImage = Matrix.multiply(
    Matrix.scaled(pixelsPerUnit, pixelsPerUnit),
    getWorldMatrix(node, graph),
    localMatrix
  )
  const imageFromDevice = Matrix.invert(deviceFromImage)
  const imageFromLocal = Matrix.invert(localMatrix)
  if (!imageFromDevice || !imageFromLocal) {
    return null
  }
  const [imageFromLocalX, imageFromLocalY] = affineRows(imageFromLocal)
  const [localFromImageX, localFromImageY] = affineRows(localMatrix)
  const program = compiledProgram(r.ck, r.shaders, MAGNIFIED)
  return program.effect.makeShaderWithChildren(
    program.uniforms({
      imageFromLocalX,
      imageFromLocalY,
      localFromImageX,
      localFromImageY,
      imagePixelsPerDevicePixel: [
        Math.hypot(imageFromDevice[0], imageFromDevice[1]),
        Math.hypot(imageFromDevice[3], imageFromDevice[4])
      ]
    }),
    [image]
  )
}
