import { expect } from 'bun:test'

import { exportedPixels } from '#core-tests/helpers/pixels'

import type { CanvasKit } from '@open-pencil/canvaskit'
import type { SkiaRenderer } from '@open-pencil/core/canvas'
import { SceneGraph } from '@open-pencil/scene-graph'
import { maxOf } from '@open-pencil/std/arrays'

/** Builds a scene into the frame `hostId`. */
export type FigmaRowScene = (graph: SceneGraph, hostId: string) => void

/**
 * Renders `build` into a 400 × 300 frame without a fill, the size of the Figma 126 exports the
 * rows are read from, and reads every 2px from `x0` to `x1` at `y`: alpha unless `channel` says.
 */
export function renderRow(
  ck: CanvasKit,
  renderer: SkiaRenderer,
  build: FigmaRowScene,
  y: number,
  x0: number,
  x1: number,
  channel = 3
): number[] {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const host = graph.createNode('FRAME', page, {
    width: 400,
    height: 300,
    fills: [],
    clipsContent: true
  })
  build(graph, host.id)
  const image = exportedPixels(ck, renderer, graph, page, [host.id], { trimTransparent: false })
  const offset = (image.width - 400) / 2
  const values: number[] = []
  for (let x = x0; x <= x1; x += 2) values.push(image.at(x + offset, y + offset)[channel])
  return values
}

/** Our blur kernel is fitted to Figma's within a few levels; outlines must match exactly. */
export function expectFigmaRow(values: number[], figma: number[]): void {
  expect(values).toHaveLength(figma.length)
  const differences = values.map((value, index) => Math.abs(value - figma[index]))
  const rms = Math.sqrt(differences.reduce((sum, d) => sum + d * d, 0) / differences.length)
  expect(maxOf(differences)).toBeLessThanOrEqual(10)
  expect(rms).toBeLessThanOrEqual(3)
}
