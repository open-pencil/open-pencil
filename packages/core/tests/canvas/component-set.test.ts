import { beforeAll, describe, expect, test } from 'bun:test'

import { exportedPixels } from '#core-tests/helpers/pixels'

import { SceneGraph } from '@open-pencil/scene-graph'
import { maxOf } from '@open-pencil/std/arrays'
import { expectDefined } from '@open-pencil/test-support/assert'

import { SkiaRenderer } from '#core/canvas/renderer/skia'
import { getCanvasKit } from '#core/canvaskit'

let ck: Awaited<ReturnType<typeof getCanvasKit>>

beforeAll(async () => {
  ck = await getCanvasKit()
})

describe('component set rendering', () => {
  test('a set without a stroke draws no editing border in the scene', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const set = graph.createNode('COMPONENT_SET', page.id, { width: 40, height: 40, fills: [] })
    const surface = expectDefined(ck.MakeSurface(1, 1), 'surface')
    const renderer = new SkiaRenderer(ck, surface)

    try {
      const image = exportedPixels(ck, renderer, graph, page.id, [set.id])
      const pixels = image.data
      // The border is editor chrome, drawn by the overlay pass at the live zoom.
      expect(maxOf(pixels.filter((_, index) => index % 4 === 3))).toBe(0)
    } finally {
      surface.delete()
    }
  })
})
