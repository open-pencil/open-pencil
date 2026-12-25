import { expect } from 'bun:test'

import { boxNetwork } from '#core-tests/helpers/vector-boolean'

import type { CanvasKit } from '@open-pencil/canvaskit'
import type { SkiaRenderer } from '@open-pencil/core/canvas'
import { SceneGraph, type BlendMode, type Fill, type VectorNetwork } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

// 40px gives clean integer sample coordinates (center 20, insets 8..32) and five 8px periods of 4px
// stripes wide enough for 4px/6px background-blur kernels to smooth without aliasing to a flat color.
export const SIZE = 40
const STRIPE = 4
export const BOX = { width: SIZE, height: SIZE }

export type Scene = (graph: SceneGraph, pageId: string) => void

export const nothing: Scene = () => undefined

export function solid(
  r: number,
  g: number,
  b: number,
  opacity = 1,
  blendMode: BlendMode = 'NORMAL'
): Fill {
  return { type: 'SOLID', color: { r, g, b, a: 1 }, opacity, visible: true, blendMode }
}

export function grey(value: number, opacity = 1, blendMode: BlendMode = 'NORMAL'): Fill {
  return solid(value, value, value, opacity, blendMode)
}

export function greyBackdrop(opacity = 1, value = 0.5): Scene {
  return (graph, pageId) => {
    graph.createNode('RECTANGLE', pageId, { ...BOX, fills: [grey(value, opacity)] })
  }
}

export function stripes(a: Fill, b: Fill): Scene {
  return (graph, pageId) => {
    graph.createNode('RECTANGLE', pageId, { ...BOX, fills: [a] })
    for (let x = 0; x < SIZE; x += STRIPE * 2) {
      graph.createNode('RECTANGLE', pageId, { x, width: STRIPE, height: SIZE, fills: [b] })
    }
  }
}

export function squareNetwork(regionFills: Fill[]): VectorNetwork {
  const network = boxNetwork(SIZE, SIZE)
  return {
    ...network,
    regions: network.regions.map((region) => ({ ...region, fills: regionFills }))
  }
}

export function expectNear(actual: number, expected: number): void {
  expect(Math.abs(actual - expected)).toBeLessThan(2)
}

export function expectChannelsNear(actual: number[], expected: number[]): void {
  expected.forEach((channel, index) => expectNear(actual[index], channel))
}

export function premultiplied(pixel: number[]): number[] {
  return [...pixel.slice(0, 3).map((channel) => (channel * pixel[3]) / 255), pixel[3]]
}

export function createBlendCanvas(ck: CanvasKit, renderer: SkiaRenderer) {
  function renderScene(build: Scene, under: Scene): void {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    under(graph, page.id)
    build(graph, page.id)
    renderer.pageId = page.id
    const canvas = renderer.surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    renderer.renderSceneToCanvas(canvas, graph, page.id)
  }

  function readPixels(x: number, y: number, width: number): number[] {
    renderer.surface.flush()
    const image = renderer.surface.makeImageSnapshot()
    try {
      const pixels = expectDefined(
        image.readPixels(x, y, {
          width,
          height: 1,
          colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul,
          colorSpace: ck.ColorSpace.SRGB
        }),
        'pixels'
      )
      return Array.from(pixels)
    } finally {
      image.delete()
    }
  }

  function readCenter(): number[] {
    return readPixels(SIZE / 2, SIZE / 2, 1)
  }

  function renderPixel(x: number, y: number, build: Scene, under = greyBackdrop()): number[] {
    renderScene(build, under)
    return readPixels(x, y, 1)
  }

  function renderCenter(build: Scene, under = greyBackdrop()): number[] {
    return renderPixel(SIZE / 2, SIZE / 2, build, under)
  }

  function renderMiddleRowRed(build: Scene, under: Scene): number[] {
    renderScene(build, under)
    return readPixels(0, SIZE / 2, SIZE).filter((_, index) => index % 4 === 0)
  }

  return {
    renderScene,
    readPixels,
    readCenter,
    renderPixel,
    renderCenter,
    renderMiddleRowRed
  }
}
