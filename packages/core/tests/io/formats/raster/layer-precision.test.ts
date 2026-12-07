import { expect, test } from 'bun:test'

import { mean } from 'es-toolkit'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { headlessRenderer, renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

const ck = await getCanvasKit()
const renderer = await headlessRenderer()

const SIZE = 128
const BACKDROP = 64
const SHADE = 13

interface StripOpacities {
  outer: number
  inner: number
  shade: number
}

function grey(level: number): Fill {
  const value = level / 255
  return {
    type: 'SOLID',
    color: { r: value, g: value, b: value, a: 1 },
    opacity: 1,
    visible: true,
    blendMode: 'NORMAL'
  }
}

function transparentToOpaqueDownwards(level: number): Fill {
  const value = level / 255
  return {
    type: 'GRADIENT_LINEAR',
    color: { r: value, g: value, b: value, a: 1 },
    opacity: 1,
    visible: true,
    blendMode: 'NORMAL',
    gradientTransform: { m00: 0, m01: 1, m02: 0, m10: 1, m11: 0, m12: 0 },
    gradientStops: [
      { position: 0, color: { r: value, g: value, b: value, a: 0 } },
      { position: 1, color: { r: value, g: value, b: value, a: 1 } }
    ]
  }
}

const BOX = { x: 0, y: 0, width: SIZE, height: SIZE }

interface Strip {
  opacities: StripOpacities
  shadeLevel: number
  build: (graph: SceneGraph, parentId: string) => void
}

function nestedFadedFrames({ opacities, build }: Strip) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const root = graph.createNode('FRAME', page.id, { ...BOX, fills: [grey(BACKDROP)] })
  const outer = graph.createNode('FRAME', root.id, { ...BOX, fills: [], opacity: opacities.outer })
  const inner = graph.createNode('FRAME', outer.id, { ...BOX, fills: [], opacity: opacities.inner })
  build(graph, inner.id)
  return { graph, pageId: page.id, rootId: root.id }
}

function maskedShade(opacities: StripOpacities): Strip {
  return {
    opacities,
    shadeLevel: SHADE,
    build: (graph, parentId) => {
      graph.createNode('RECTANGLE', parentId, {
        ...BOX,
        fills: [transparentToOpaqueDownwards(0)],
        isMask: true,
        maskType: 'ALPHA'
      })
      graph.createNode('RECTANGLE', parentId, {
        ...BOX,
        fills: [grey(SHADE)],
        opacity: opacities.shade
      })
    }
  }
}

function multipliedRamp(opacities: StripOpacities): Strip {
  return {
    opacities,
    shadeLevel: (BACKDROP * SHADE) / 255,
    build: (graph, parentId) => {
      graph.createNode('RECTANGLE', parentId, {
        ...BOX,
        fills: [transparentToOpaqueDownwards(SHADE)],
        opacity: opacities.shade,
        blendMode: 'MULTIPLY'
      })
    }
  }
}

function middleColumn(png: Uint8Array, size: number): number[] {
  const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
  const pixels = expectDefined(
    image.readPixels(0, 0, {
      alphaType: ck.AlphaType.Unpremul,
      colorType: ck.ColorType.RGBA_8888,
      colorSpace: ck.ColorSpace.SRGB,
      width: size,
      height: size
    }),
    'pixels'
  )
  image.delete()
  return Array.from({ length: size }, (_, row) => pixels[(row * size + size / 2) * 4])
}

function exactLevel(strip: Strip, row: number, size: number): number {
  const { opacities } = strip
  const rampAlpha = (row + 0.5) / size
  const shadeAlpha = opacities.outer * opacities.inner * opacities.shade * rampAlpha
  return BACKDROP - shadeAlpha * (BACKDROP - strip.shadeLevel)
}

function exportErrors(strip: Strip, scale = 1): number[] {
  const { graph, pageId, rootId } = nestedFadedFrames(strip)
  const png = expectDefined(
    renderNodesToImage(ck, renderer, graph, pageId, [rootId], { scale, format: 'PNG' }),
    'png'
  )
  const size = SIZE * scale
  return middleColumn(png, size).map((level, row) => level - exactLevel(strip, row, size))
}

function worst(errors: number[]): number {
  return errors.reduce((largest, error) => Math.max(largest, Math.abs(error)), 0)
}

test('a shade masked by a ramp inside nested faded groups exports as dark as exact blending', () => {
  const errors = exportErrors(maskedShade({ outer: 0.7, inner: 0.85, shade: 0.7 }))

  expect(Math.abs(mean(errors))).toBeLessThan(0.15)
  expect(worst(errors)).toBeLessThanOrEqual(0.6)
})

test('an opaque shade masked by a ramp exports at 2x as dark as exact blending', () => {
  const errors = exportErrors(maskedShade({ outer: 1, inner: 1, shade: 1 }), 2)

  expect(Math.abs(mean(errors))).toBeLessThan(0.1)
  expect(worst(errors)).toBeLessThanOrEqual(0.6)
})

test('a multiplied ramp inside nested faded pass-through groups exports as dark as exact blending', () => {
  const errors = exportErrors(multipliedRamp({ outer: 0.7, inner: 0.85, shade: 0.7 }))

  expect(Math.abs(mean(errors))).toBeLessThan(0.15)
  expect(worst(errors)).toBeLessThanOrEqual(0.75)
})
