import { beforeAll, describe, expect, test } from 'bun:test'

import { exportedPixels } from '#core-tests/helpers/pixels'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

let ck: Awaited<ReturnType<typeof getCanvasKit>>

beforeAll(async () => {
  ck = await getCanvasKit()
})

describe('line rendering', () => {
  test('rotates lines around their transform origin', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = graph.createNode('FRAME', page.id, {
      width: 40,
      height: 40
    })
    graph.createNode('LINE', frame.id, {
      x: 10,
      y: 8,
      width: 24,
      height: 0,
      rotation: 90,
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          weight: 1,
          opacity: 1,
          visible: true,
          align: 'CENTER'
        }
      ]
    })

    const surface = expectDefined(ck.MakeSurface(1, 1), 'surface')
    const renderer = new SkiaRenderer(ck, surface)

    try {
      const image = exportedPixels(ck, renderer, graph, page.id, [frame.id])
      const alphaAt = (x: number, y: number) => image.at(x, y)[3]

      // The image starts at the frame's corner: the line turns about its start, down x = 10.
      expect(alphaAt(10, 20)).toBeGreaterThan(0)
      expect(alphaAt(22, 20)).toBe(0)
    } finally {
      surface.delete()
    }
  })
})
