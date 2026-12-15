import { afterAll, expect, test } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { expectDefined } from '@open-pencil/test-support/assert'

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))

afterAll(() => renderer.destroy())

test('filters are shared by their parameters and bounded, freeing the ones that fall out', () => {
  const first = expectDefined(renderer.getCachedBlur(1), 'blur')
  expect(renderer.getCachedBlur(1)).toBe(first)
  const black = { r: 0, g: 0, b: 0, a: 1 }
  const shadow = renderer.getCachedDropShadow({ x: 2, y: 3 }, 1.5, black)
  expect(renderer.getCachedDropShadow({ x: 2, y: 3 }, 1.5, black)).toBe(shadow)
  expect(renderer.imageFilterCache.size).toBe(2)

  // A slider dragged through hundreds of radii keeps only the latest filters.
  for (let step = 0; step < 300; step++) renderer.getCachedBlur(2 + step * 0.01)
  expect(renderer.imageFilterCache.size).toBeLessThanOrEqual(256)
  expect(first.isDeleted()).toBe(true)
  expect(renderer.getCachedBlur(1)).not.toBe(first)

  const mask = expectDefined(renderer.getCachedMaskBlur(1), 'mask blur')
  for (let step = 0; step < 300; step++) renderer.getCachedMaskBlur(2 + step * 0.01)
  expect(renderer.maskFilterCache.size).toBeLessThanOrEqual(256)
  expect(mask.isDeleted()).toBe(true)
})
