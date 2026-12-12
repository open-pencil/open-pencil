import { describe, expect, test } from 'bun:test'

import {
  boundsOnMinimap,
  fitMinimap,
  MINIMAP_INSET,
  MINIMAP_MAX_HEIGHT,
  MINIMAP_MAX_WIDTH,
  MINIMAP_MIN_SIDE,
  minimapSize,
  minimapToWorld,
  minimapWorld,
  panToCenter,
  thumbnailSize,
  viewportBounds
} from '@/app/editor/canvas/minimap/geometry'

describe('minimap geometry', () => {
  test('the viewport covers the canvas at its pan and zoom', () => {
    expect(viewportBounds({ panX: -200, panY: 100, zoom: 2 }, 800, 600)).toEqual({
      minX: 100,
      minY: -50,
      maxX: 500,
      maxY: 250
    })
  })

  test('the world stays on the content while the view is inside it', () => {
    const content = { minX: 0, minY: 0, maxX: 1000, maxY: 500 }
    const inside = { minX: 100, minY: 100, maxX: 500, maxY: 400 }

    expect(minimapWorld(content, inside, null, true)).toEqual(content)
  })

  test('the world widens with a view past the content’s edge, and settling there keeps it', () => {
    const content = { minX: 0, minY: 0, maxX: 1000, maxY: 500 }
    const overEdge = { minX: 100, minY: -100, maxX: 500, maxY: 200 }
    const further = { minX: 100, minY: -300, maxX: 500, maxY: 0 }
    const widened = { minX: 0, minY: -300, maxX: 1000, maxY: 500 }

    expect(minimapWorld(content, overEdge, null, true)).toEqual({ ...content, minY: -100 })
    // Scrolling up off the content and pausing on the way never zooms the map back in.
    const moving = minimapWorld(content, further, content, false)
    expect(moving).toEqual(widened)
    expect(minimapWorld(content, further, moving, true)).toEqual(widened)
  })

  test('the world takes in a view off the content, and grows only while the view moves', () => {
    const content = { minX: 0, minY: 0, maxX: 1000, maxY: 500 }
    const far = { minX: 3000, minY: 0, maxX: 3400, maxY: 300 }
    const moving = minimapWorld(content, far, null, false)
    expect(moving).toEqual({ minX: 0, minY: 0, maxX: 3400, maxY: 500 })

    const back = { minX: 100, minY: 100, maxX: 500, maxY: 400 }
    expect(minimapWorld(content, back, moving, false)).toEqual(moving)
    expect(minimapWorld(content, back, moving, true)).toEqual(content)
  })

  test('the world is fitted inside the inset and centred', () => {
    const world = { minX: -100, minY: 0, maxX: 900, maxY: 100 }
    const size = { width: 160, height: 120 }
    const transform = fitMinimap(world, size)
    const placed = boundsOnMinimap(transform, world)

    expect(placed.width).toBeCloseTo(size.width - MINIMAP_INSET * 2)
    expect(placed.x).toBeCloseTo(MINIMAP_INSET)
    expect(placed.y + placed.height / 2).toBeCloseTo(size.height / 2)
    expect(minimapToWorld(transform, placed.x, placed.y)).toEqual({ x: -100, y: 0 })
  })

  test('the map takes the content’s shape within its room, never thinner than its shortest side', () => {
    const wide = minimapSize({ minX: 0, minY: 0, maxX: 2000, maxY: 1000 })
    expect(wide).toEqual({ width: MINIMAP_MAX_WIDTH, height: 88 })

    const square = minimapSize({ minX: 0, minY: 0, maxX: 500, maxY: 500 })
    expect(square).toEqual({ width: MINIMAP_MAX_HEIGHT, height: MINIMAP_MAX_HEIGHT })

    const column = minimapSize({ minX: 0, minY: 0, maxX: 400, maxY: 8000 })
    expect(column).toEqual({ width: MINIMAP_MIN_SIDE, height: MINIMAP_MAX_HEIGHT })
  })

  test('a point is centred on the canvas at the current zoom', () => {
    const view = { panX: 0, panY: 0, zoom: 0.5 }
    const pan = panToCenter(view, 1000, 400, 800, 600)
    const shown = viewportBounds({ ...view, ...pan }, 800, 600)

    expect((shown.minX + shown.maxX) / 2).toBe(1000)
    expect((shown.minY + shown.maxY) / 2).toBe(400)
  })

  test('thumbnails are drawn at powers of two, and not at all when too small to see', () => {
    expect(thumbnailSize(1000, 0.1, 2)).toBe(256)
    expect(thumbnailSize(1000, 0.11, 2)).toBe(256)
    expect(thumbnailSize(100, 0.01, 1)).toBe(8)
    expect(thumbnailSize(10, 0.01, 1)).toBeNull()
    expect(thumbnailSize(100_000, 1, 2)).toBe(1024)
  })
})
