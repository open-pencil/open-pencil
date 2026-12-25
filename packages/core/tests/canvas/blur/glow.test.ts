import { afterAll, describe, expect, test } from 'bun:test'

import { effect } from '#core-tests/canvas/blur/helpers'
import { exportedPixels } from '#core-tests/helpers/pixels'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph, type Effect } from '@open-pencil/scene-graph'
import { drawnBlurRadius } from '@open-pencil/scene-graph/blur'
import { minOf } from '@open-pencil/std/arrays'
import { expectDefined } from '@open-pencil/test-support/assert'
import { solid } from '@open-pencil/test-support/paints'

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1)))
afterAll(() => renderer.destroy())

describe('a layer blur on a glowing dot', () => {
  const glow: Effect = {
    ...effect('DROP_SHADOW', 8),
    spread: 8,
    color: { r: 1, g: 0.1, b: 0, a: 1 },
    showShadowBehindNode: true
  }
  const dotRight = 53
  const oldLayerRight = dotRight + 2 * drawnBlurRadius(1)
  const margin = 3
  const rowStart = 50

  /** Alpha from `rowStart` rightward, on the row through the centre of a 6px dot in an instance. */
  function glowRow(effects: Effect[]): number[] {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const component = graph.createNode('COMPONENT', page, {
      x: 300,
      width: 16,
      height: 16,
      fills: [],
      clipsContent: false
    })
    graph.createNode('ELLIPSE', component.id, {
      x: 5,
      y: 5,
      width: 6,
      height: 6,
      fills: [solid(1, 0.8, 0.6)],
      effects
    })
    const frame = graph.createNode('FRAME', page, {
      width: 100,
      height: 100,
      fills: [],
      clipsContent: false
    })
    expectDefined(graph.createInstance(component.id, frame.id, { x: 42, y: 42 }))
    const image = exportedPixels(ck, renderer, graph, page, [frame.id], { trimTransparent: false })
    const offset = (image.width - 100) / 2
    const row: number[] = []
    for (let x = rowStart; x <= 76; x++) {
      row.push(image.at(x + offset, 50 + offset)[3])
    }
    return row
  }

  test('blurs its halo beyond the dot instead of cutting it at the dot box', () => {
    const halo = glowRow([glow])
    const blurred = glowRow([glow, effect('FOREGROUND_BLUR', 1)])
    const firstPastOldLayer = oldLayerRight + margin - rowStart
    const pastOldLayer = blurred.slice(firstPastOldLayer, firstPastOldLayer + 4)
    expect(minOf(pastOldLayer)).toBeGreaterThan(90)
    for (const [i, alpha] of blurred.entries()) {
      expect(Math.abs(alpha - halo[i])).toBeLessThanOrEqual(4)
    }
  })
})
