import { expect, test } from 'bun:test'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { expectDefined } from '@open-pencil/test-support/assert'

import { MAX_IDLE_SURFACES, TileSurfacePool } from '#core/canvas/renderer/tiles/surface-pool'

import { idleRenderer } from './helpers'

const ck = await getCanvasKit()

test('a surface lent before the document changed profile is not lent again', () => {
  const { renderer } = idleRenderer(ck, 'page')
  const pool = new TileSurfacePool()
  try {
    const late = expectDefined(pool.acquire(renderer), 'surface lent under sRGB')
    renderer.documentColorSpace = 'display-p3'
    const current = expectDefined(pool.acquire(renderer), 'surface lent under Display P3')
    pool.release(late)
    expect(pool.size()).toBe(0)
    pool.release(current)
    const again = expectDefined(pool.acquire(renderer), 'surface lent again')
    pool.release(again)
    expect(again).toBe(current)
  } finally {
    pool.clear()
    renderer.destroy()
  }
})

test('keeps few surfaces once many come back', () => {
  const { renderer } = idleRenderer(ck, 'page')
  const pool = new TileSurfacePool()
  try {
    const lent = Array.from({ length: MAX_IDLE_SURFACES + 4 }, () =>
      expectDefined(pool.acquire(renderer), 'surface')
    )
    for (const surface of lent) pool.release(surface)
    expect(pool.size()).toBe(MAX_IDLE_SURFACES)
  } finally {
    pool.clear()
    renderer.destroy()
  }
})
